import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import {
    resolveDeliveryLinks,
    type AuthorizedConversation,
    type DeliveryLinkRow,
} from "./deliveryLinks.js";
import { z } from "zod";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import {
    and,
    asc,
    count,
    eq,
    exists,
    gt,
    gte,
    inArray,
    isNotNull,
    isNull,
    lte,
    ne,
    notExists,
    or,
    sql,
    type SQL,
    type SQLWrapper,
} from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import {
    alias,
    QueryBuilder,
    type PgUpdateSetSource,
} from "drizzle-orm/pg-core";
import { buildConversationEmailParticipationQuery } from "@/shared-backend/conversationEmailUpdateParticipation.js";
import { emailSubscribers } from "@/shared-backend/emailSubscribers.js";
import { recentActivityVisits } from "@/shared-backend/participantVisits.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { knownActivityIds } from "@/shared-backend/activityParticipation.js";
import {
    buildConversationEmailGlobalPreferenceCondition,
    buildConversationEmailPreferenceCondition,
} from "@/shared-backend/conversationEmailUpdatePreference.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    conversationEmailUpdateActionTokenTable,
    conversationEmailUpdateConversationTable,
    conversationEmailUpdateDeliveryAttemptConversationTable,
    conversationEmailUpdateDeliveryAttemptTable,
    conversationEmailUpdateDeliveryTable,
    conversationEmailUpdateEmailSuppressionTable,
    conversationEmailUpdateRecipientConversationTable,
    conversationEmailUpdateRecipientTable,
    conversationEmailUpdateScopeSafetyBlockTable,
    conversationEmailUpdateTable,
    conversationEmailUpdateTestAttemptTable,
    conversationEmailUpdateUserComplaintSuppressionTable,
    conversationEmailUpdateUserConversationPreferenceTable,
    conversationEmailUpdateUserGlobalSettingTable,
    conversationEmailUpdateUserProjectPreferenceTable,
    conversationTable,
    conversationContentTable,
    emailTable,
    organizationMembershipTable,
    organizationTable,
    projectOrganizationOwnershipTable,
    projectPublicSlugTable,
    projectTable,
    projectContactTable,
    userDisplayLanguageTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    zodEmailBranding,
    type EmailBranding,
} from "@/shared/branding/emailBranding.js";
import { EMAIL_TEMPLATE_VERSION } from "@/generated/email/render.js";
import { storedFailureCode } from "./observability.js";
import type { ProviderResult } from "./provider.js";
import {
    createRecipientActions,
    type RecipientActionDetails,
} from "./actionLinks.js";
import { decideMaterializationFailure } from "./materializationTransition.js";
import {
    decideOwnerGate,
    decideSendFinalization,
    decideTerminalDeliveryStatus,
} from "./sendTransition.js";
import { decideTestProviderFinalization } from "./testAttemptTransition.js";

const ENGLISH_DISPLAY_LANGUAGE: SupportedDisplayLanguageCodes = "en";
const DAY_IN_MS = 24 * 60 * 60 * 1_000;
const MATERIALIZATION_MAX_FAILURE_COUNT = 5;
const HISTORY_BUDGET_MS = 500;
const scopedUpdateConversationTable = alias(
    conversationEmailUpdateConversationTable,
    "scoped_update_conversation",
);
const scopedDeliveryTable = alias(
    conversationEmailUpdateDeliveryTable,
    "scoped_delivery",
);

const messageSnapshotFields = {
    subject: conversationEmailUpdateTable.subject,
    bodyHtml: conversationEmailUpdateTable.bodyHtml,
    bodyPlainText: conversationEmailUpdateTable.bodyPlainText,
    projectTitle: conversationEmailUpdateTable.projectTitleSnapshot,
    brandingSnapshot: conversationEmailUpdateTable.brandingSnapshot,
    templateVersion: conversationEmailUpdateTable.templateVersion,
    replyToName: conversationEmailUpdateTable.replyToNameSnapshot,
    replyToEmail: conversationEmailUpdateTable.replyToEmailSnapshot,
};

const conversationLinkFields = {
    title: conversationEmailUpdateConversationTable.conversationTitleSnapshot,
    conversationUrlSnapshot:
        conversationEmailUpdateConversationTable.conversationUrlSnapshot,
    slugId: conversationTable.slugId,
    publicSlug: projectPublicSlugTable.slug,
    projectSlugId: projectTable.slugId,
    listed: projectTable.directoryVisibility,
    isLegacyVueNoProject: exists(
        new QueryBuilder()
            .select({ id: projectOrganizationOwnershipTable.id })
            .from(projectOrganizationOwnershipTable)
            .innerJoin(
                organizationTable,
                eq(
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
            )
            .where(
                and(
                    eq(
                        projectOrganizationOwnershipTable.projectId,
                        projectTable.id,
                    ),
                    eq(
                        organizationTable.id,
                        projectTable.autoProvisionedForOrganizationId,
                    ),
                    isNull(projectOrganizationOwnershipTable.deletedAt),
                    isNull(organizationTable.deletedAt),
                ),
            ),
    ).mapWith(Boolean),
};

const currentProjectAddress = and(
    eq(projectPublicSlugTable.projectId, projectTable.id),
    eq(projectPublicSlugTable.isCurrent, true),
    eq(projectPublicSlugTable.slug, projectTable.slug),
);

export interface ClaimedTestWork {
    id: number;
    publicId: string;
    leaseToken: string;
    updateId: number;
    destinationEmail: string;
    destinationEmailCredentialId: number;
    requestedByUserId: string;
    subject: string;
    bodyHtml: string;
    bodyPlainText: string;
    projectTitle: string;
    branding: EmailBranding | undefined;
    templateVersion: string | null;
    replyToName: string;
    replyToEmail: string;
    language: SupportedDisplayLanguageCodes;
}

export function parseConversationEmailBranding({
    brandingSnapshot,
    templateVersion,
    projectTitle,
}: {
    brandingSnapshot: unknown;
    templateVersion: string | null;
    projectTitle: string;
}): EmailBranding | undefined {
    const parsed = zodEmailBranding.safeParse(
        brandingSnapshot === null && templateVersion === null
            ? { name: projectTitle, palette: "blue" }
            : brandingSnapshot,
    );
    return parsed.success ? parsed.data : undefined;
}

function leaseExpiryExpression(seconds: number) {
    return sql<Date>`now() + ${seconds} * interval '1 second'`;
}

function currentTimestamp() {
    return sql<Date>`now()`;
}

export function updateIsExclusiveToConversation({
    db,
    updateId,
    conversationId,
}: {
    db: PostgresDatabase;
    updateId: SQLWrapper;
    conversationId: number | undefined;
}) {
    if (conversationId === undefined) return undefined;
    const updateLink = (differentConversation: boolean) =>
        db
            .select({
                conversationId: scopedUpdateConversationTable.conversationId,
            })
            .from(scopedUpdateConversationTable)
            .where(
                and(
                    sql`${scopedUpdateConversationTable.updateId} = ${updateId}`,
                    differentConversation
                        ? ne(
                              scopedUpdateConversationTable.conversationId,
                              conversationId,
                          )
                        : eq(
                              scopedUpdateConversationTable.conversationId,
                              conversationId,
                          ),
                ),
            );
    return and(exists(updateLink(false)), notExists(updateLink(true)));
}

export function deliveryUpdateIsExclusiveToConversation({
    db,
    deliveryId,
    conversationId,
}: {
    db: PostgresDatabase;
    deliveryId: SQLWrapper;
    conversationId: number | undefined;
}) {
    if (conversationId === undefined) return undefined;
    const deliveryUpdateLink = (differentConversation: boolean) =>
        db
            .select({ id: scopedDeliveryTable.id })
            .from(scopedDeliveryTable)
            .innerJoin(
                scopedUpdateConversationTable,
                eq(
                    scopedUpdateConversationTable.updateId,
                    scopedDeliveryTable.updateId,
                ),
            )
            .where(
                and(
                    sql`${scopedDeliveryTable.id} = ${deliveryId}`,
                    differentConversation
                        ? ne(
                              scopedUpdateConversationTable.conversationId,
                              conversationId,
                          )
                        : eq(
                              scopedUpdateConversationTable.conversationId,
                              conversationId,
                          ),
                ),
            );
    return and(
        exists(deliveryUpdateLink(false)),
        notExists(deliveryUpdateLink(true)),
    );
}

export function testAttemptHasNoActiveSuppressions({
    db,
}: {
    db: PostgresDatabase;
}) {
    const activeUserComplaint = db
        .select({ id: conversationEmailUpdateUserComplaintSuppressionTable.id })
        .from(conversationEmailUpdateUserComplaintSuppressionTable)
        .where(
            and(
                eq(
                    conversationEmailUpdateUserComplaintSuppressionTable.userId,
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ),
                isNull(
                    conversationEmailUpdateUserComplaintSuppressionTable.liftedAt,
                ),
            ),
        );
    const activeEmailSuppression = db
        .select({ id: conversationEmailUpdateEmailSuppressionTable.id })
        .from(conversationEmailUpdateEmailSuppressionTable)
        .where(
            and(
                eq(
                    conversationEmailUpdateEmailSuppressionTable.canonicalEmail,
                    conversationEmailUpdateTestAttemptTable.destinationEmailSnapshot,
                ),
                isNull(conversationEmailUpdateEmailSuppressionTable.liftedAt),
            ),
        );
    return and(
        notExists(activeUserComplaint),
        notExists(activeEmailSuppression),
    );
}

export function activeOwnerAuthorizationQuery({
    db,
    userId,
    projectId,
}: {
    db: PostgresDatabase;
    userId: string;
    projectId: number;
}) {
    return db
        .select({ id: organizationMembershipTable.id })
        .from(organizationMembershipTable)
        .innerJoin(
            organizationTable,
            and(
                eq(
                    organizationTable.id,
                    organizationMembershipTable.organizationId,
                ),
                isNull(organizationTable.deletedAt),
            ),
        )
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationTable.id,
                ),
                eq(projectOrganizationOwnershipTable.projectId, projectId),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(organizationMembershipTable.userId, userId),
                isNull(organizationMembershipTable.deletedAt),
                inArray(
                    organizationMembershipTable.role,
                    organizationRolesWithCapability(
                        "conversation_email_update",
                    ),
                ),
            ),
        )
        .limit(1);
}

export async function claimTestAttempts({
    db,
    workerId,
    batchSize,
    leaseSeconds,
    conversationId,
}: {
    db: PostgresDatabase;
    workerId: string;
    batchSize: number;
    leaseSeconds: number;
    conversationId?: number;
}): Promise<ClaimedTestWork[]> {
    return await db.transaction(async (tx) => {
        const claimable = await tx
            .select({ id: conversationEmailUpdateTestAttemptTable.id })
            .from(conversationEmailUpdateTestAttemptTable)
            .where(
                and(
                    or(
                        eq(
                            conversationEmailUpdateTestAttemptTable.status,
                            "pending",
                        ),
                        and(
                            eq(
                                conversationEmailUpdateTestAttemptTable.status,
                                "claimed",
                            ),
                            lte(
                                conversationEmailUpdateTestAttemptTable.leaseExpiresAt,
                                currentTimestamp(),
                            ),
                        ),
                    ),
                    updateIsExclusiveToConversation({
                        db: tx,
                        updateId:
                            conversationEmailUpdateTestAttemptTable.updateId,
                        conversationId,
                    }),
                ),
            )
            .orderBy(
                asc(conversationEmailUpdateTestAttemptTable.createdAt),
                asc(conversationEmailUpdateTestAttemptTable.id),
            )
            .limit(batchSize)
            .for("update", { skipLocked: true });
        const claimableIds = claimable.map((row) => row.id);
        if (claimableIds.length === 0) return [];

        const leaseToken = randomUUID();
        const claimed = await tx
            .update(conversationEmailUpdateTestAttemptTable)
            .set({
                status: "claimed",
                leaseOwner: workerId,
                leaseToken,
                leaseExpiresAt: leaseExpiryExpression(leaseSeconds),
            })
            .where(
                inArray(
                    conversationEmailUpdateTestAttemptTable.id,
                    claimableIds,
                ),
            )
            .returning({ id: conversationEmailUpdateTestAttemptTable.id });
        const claimedIds = claimed.map((row) => row.id);
        if (claimedIds.length === 0) return [];

        const workRows = await tx
            .select({
                id: conversationEmailUpdateTestAttemptTable.id,
                publicId: conversationEmailUpdateTestAttemptTable.publicId,
                updateId: conversationEmailUpdateTestAttemptTable.updateId,
                destinationEmail:
                    conversationEmailUpdateTestAttemptTable.destinationEmailSnapshot,
                destinationEmailCredentialId:
                    conversationEmailUpdateTestAttemptTable.destinationEmailCredentialId,
                requestedByUserId:
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ...messageSnapshotFields,
                userLanguage: userDisplayLanguageTable.languageCode,
            })
            .from(conversationEmailUpdateTestAttemptTable)
            .innerJoin(
                conversationEmailUpdateTable,
                eq(
                    conversationEmailUpdateTable.id,
                    conversationEmailUpdateTestAttemptTable.updateId,
                ),
            )
            .leftJoin(
                userDisplayLanguageTable,
                eq(
                    userDisplayLanguageTable.userId,
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ),
            )
            .where(
                and(
                    inArray(
                        conversationEmailUpdateTestAttemptTable.id,
                        claimedIds,
                    ),
                    eq(
                        conversationEmailUpdateTestAttemptTable.leaseToken,
                        leaseToken,
                    ),
                ),
            )
            .orderBy(
                asc(conversationEmailUpdateTestAttemptTable.createdAt),
                asc(conversationEmailUpdateTestAttemptTable.id),
            );
        const senderSchema = z.object({
            requestedByUserId: z.uuid(),
            destinationEmail: z.string().min(1),
            destinationEmailCredentialId: z.number().int(),
        });
        return workRows.map(({ userLanguage, ...row }) => ({
            ...row,
            ...senderSchema.parse(row),
            language: userLanguage ?? ENGLISH_DISPLAY_LANGUAGE,
            branding: parseConversationEmailBranding(row),
            leaseToken,
        }));
    });
}

export async function releaseClaimedTestAttempt({
    db,
    work,
}: {
    db: PostgresDatabase;
    work: ClaimedTestWork;
}): Promise<void> {
    await db
        .update(conversationEmailUpdateTestAttemptTable)
        .set({
            status: "pending",
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
        })
        .where(
            and(
                eq(conversationEmailUpdateTestAttemptTable.id, work.id),
                eq(conversationEmailUpdateTestAttemptTable.status, "claimed"),
                eq(
                    conversationEmailUpdateTestAttemptTable.leaseToken,
                    work.leaseToken,
                ),
            ),
        );
}

export async function recoverExpiredTestAttemptLeases({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId?: number;
}): Promise<{ sendLeaseCount: number; claimLeaseCount: number }> {
    return await db.transaction(async (tx) => {
        const expiredSends = await tx
            .update(conversationEmailUpdateTestAttemptTable)
            .set({
                status: "unknown",
                errorCategory: "ambiguous",
                errorCode: "LeaseExpired",
                errorDetails: "Worker lease expired after send authorization",
                finishedAt: currentTimestamp(),
                leaseOwner: null,
                leaseToken: null,
                leaseExpiresAt: null,
            })
            .where(
                and(
                    eq(
                        conversationEmailUpdateTestAttemptTable.status,
                        "attempting",
                    ),
                    lte(
                        conversationEmailUpdateTestAttemptTable.leaseExpiresAt,
                        currentTimestamp(),
                    ),
                    updateIsExclusiveToConversation({
                        db: tx,
                        updateId:
                            conversationEmailUpdateTestAttemptTable.updateId,
                        conversationId,
                    }),
                ),
            );
        const expiredClaims = await tx
            .update(conversationEmailUpdateTestAttemptTable)
            .set({
                status: "pending",
                leaseOwner: null,
                leaseToken: null,
                leaseExpiresAt: null,
            })
            .where(
                and(
                    eq(
                        conversationEmailUpdateTestAttemptTable.status,
                        "claimed",
                    ),
                    lte(
                        conversationEmailUpdateTestAttemptTable.leaseExpiresAt,
                        currentTimestamp(),
                    ),
                    updateIsExclusiveToConversation({
                        db: tx,
                        updateId:
                            conversationEmailUpdateTestAttemptTable.updateId,
                        conversationId,
                    }),
                ),
            );
        return {
            sendLeaseCount: expiredSends.count,
            claimLeaseCount: expiredClaims.count,
        };
    });
}

function testReviewIsCurrent({ db }: { db: PostgresDatabase }) {
    const titleMatches = eq(
        projectTable.title,
        conversationEmailUpdateTable.projectTitleSnapshot,
    );
    const contactName = sql<
        string | null
    >`nullif(btrim(coalesce(${projectContactTable.firstName}, '') || ' ' || coalesce(${projectContactTable.lastName}, '')), '')`;
    const contactBasis = db
        .select({ id: projectContactTable.id })
        .from(projectContactTable)
        .where(
            and(
                eq(
                    projectContactTable.projectId,
                    conversationEmailUpdateTable.projectId,
                ),
                isNull(projectContactTable.deletedAt),
                eq(
                    sql<string>`lower(btrim(${projectContactTable.email}))`,
                    conversationEmailUpdateTable.replyToEmailSnapshot,
                ),
                or(
                    eq(
                        contactName,
                        conversationEmailUpdateTable.replyToNameSnapshot,
                    ),
                    and(
                        isNull(contactName),
                        eq(
                            conversationEmailUpdateTable.projectTitleSnapshot,
                            conversationEmailUpdateTable.replyToNameSnapshot,
                        ),
                    ),
                ),
                titleMatches,
            ),
        );
    const invalidConversation = db
        .select({ id: conversationEmailUpdateConversationTable.conversationId })
        .from(conversationEmailUpdateConversationTable)
        .leftJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationEmailUpdateConversationTable.conversationId,
            ),
        )
        .leftJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .where(
            and(
                eq(
                    conversationEmailUpdateConversationTable.updateId,
                    conversationEmailUpdateTable.id,
                ),
                or(
                    isNull(conversationContentTable.id),
                    ne(
                        conversationTable.projectId,
                        conversationEmailUpdateTable.projectId,
                    ),
                    ne(
                        conversationContentTable.title,
                        conversationEmailUpdateConversationTable.conversationTitleSnapshot,
                    ),
                    isNull(
                        conversationEmailUpdateConversationTable.conversationUrlSnapshot,
                    ),
                    eq(
                        conversationTable.conversationEmailUpdateEnabledOverride,
                        false,
                    ),
                    and(
                        isNull(
                            conversationTable.conversationEmailUpdateEnabledOverride,
                        ),
                        eq(
                            projectTable.conversationEmailUpdateDefaultEnabled,
                            false,
                        ),
                    ),
                    ne(
                        conversationEmailUpdateTable.participantPreferenceScopeSnapshot,
                        "project",
                    ),
                    isNull(
                        conversationEmailUpdateTable.participantPreferenceScopeSnapshot,
                    ),
                ),
            ),
        );
    return or(
        and(
            isNull(conversationEmailUpdateTable.reviewExpiresAt),
            isNull(conversationEmailUpdateTable.reviewTestEmailCredentialId),
            isNull(conversationEmailUpdateTable.reviewTestEmailSnapshot),
            isNull(conversationEmailUpdateTable.templateVersion),
            isNull(conversationEmailUpdateTable.brandingSnapshot),
            isNull(
                conversationEmailUpdateTable.participantPreferenceScopeSnapshot,
            ),
            isNull(conversationEmailUpdateTable.cancelledAt),
        ),
        and(
            isNull(conversationEmailUpdateTable.cancelledAt),
            isNotNull(conversationEmailUpdateTable.reviewTestEmailCredentialId),
            isNotNull(conversationEmailUpdateTable.reviewTestEmailSnapshot),
            eq(
                conversationEmailUpdateTestAttemptTable.destinationEmailCredentialId,
                conversationEmailUpdateTable.reviewTestEmailCredentialId,
            ),
            eq(
                conversationEmailUpdateTestAttemptTable.destinationEmailSnapshot,
                conversationEmailUpdateTable.reviewTestEmailSnapshot,
            ),
            gt(
                conversationEmailUpdateTable.reviewExpiresAt,
                sql<Date>`clock_timestamp()`,
            ),
            isNotNull(conversationEmailUpdateTable.brandingSnapshot),
            isNotNull(
                conversationEmailUpdateTable.participantPreferenceScopeSnapshot,
            ),
            eq(
                conversationEmailUpdateTable.templateVersion,
                EMAIL_TEMPLATE_VERSION,
            ),
            eq(conversationEmailUpdateTable.scopeKind, "listed_project"),
            exists(contactBasis),
            exists(
                db
                    .select({
                        id: conversationEmailUpdateConversationTable.conversationId,
                    })
                    .from(conversationEmailUpdateConversationTable)
                    .where(
                        eq(
                            conversationEmailUpdateConversationTable.updateId,
                            conversationEmailUpdateTable.id,
                        ),
                    ),
            ),
            notExists(invalidConversation),
        ),
    );
}

export async function authorizeTestAttempt({
    db,
    work,
    linkedProjectSlug,
    requiresListing = true,
}: {
    db: PostgresDatabase;
    work: ClaimedTestWork;
    linkedProjectSlug?: string;
    requiresListing?: boolean;
}): Promise<boolean> {
    const membershipCapability = db
        .select({ id: organizationMembershipTable.id })
        .from(organizationMembershipTable)
        .where(
            and(
                eq(
                    organizationMembershipTable.organizationId,
                    conversationEmailUpdateTable.authorizingOrganizationId,
                ),
                eq(
                    organizationMembershipTable.userId,
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ),
                isNull(organizationMembershipTable.deletedAt),
                inArray(
                    organizationMembershipTable.role,
                    organizationRolesWithCapability(
                        "conversation_email_update",
                    ),
                ),
            ),
        );
    const scopedConversation = db
        .select({
            conversationId:
                conversationEmailUpdateConversationTable.conversationId,
        })
        .from(conversationEmailUpdateConversationTable)
        .where(
            and(
                eq(
                    conversationEmailUpdateConversationTable.updateId,
                    conversationEmailUpdateTable.id,
                ),
                eq(
                    conversationEmailUpdateConversationTable.conversationId,
                    conversationEmailUpdateScopeSafetyBlockTable.conversationId,
                ),
            ),
        );
    const activeSafetyBlock = db
        .select({ id: conversationEmailUpdateScopeSafetyBlockTable.id })
        .from(conversationEmailUpdateScopeSafetyBlockTable)
        .where(
            and(
                isNull(conversationEmailUpdateScopeSafetyBlockTable.liftedAt),
                or(
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "project",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.projectId,
                            conversationEmailUpdateTable.projectId,
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "organization",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.organizationId,
                            conversationEmailUpdateTable.authorizingOrganizationId,
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "facilitator",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.facilitatorUserId,
                            conversationEmailUpdateTestAttemptTable.requestedByUserId,
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "conversation",
                        ),
                        exists(scopedConversation),
                    ),
                ),
            ),
        );
    const authorization = db
        .select({ id: conversationEmailUpdateTable.id })
        .from(conversationEmailUpdateTable)
        .innerJoin(
            projectTable,
            and(
                eq(projectTable.id, conversationEmailUpdateTable.projectId),
                isNull(projectTable.deletedAt),
            ),
        )
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    conversationEmailUpdateTable.projectId,
                ),
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    conversationEmailUpdateTable.authorizingOrganizationId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .innerJoin(
            organizationTable,
            and(
                eq(
                    organizationTable.id,
                    conversationEmailUpdateTable.authorizingOrganizationId,
                ),
                isNull(organizationTable.deletedAt),
            ),
        )
        .innerJoin(
            emailTable,
            and(
                eq(
                    emailTable.id,
                    conversationEmailUpdateTestAttemptTable.destinationEmailCredentialId,
                ),
                eq(
                    emailTable.userId,
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ),
                eq(
                    emailTable.email,
                    conversationEmailUpdateTestAttemptTable.destinationEmailSnapshot,
                ),
                eq(emailTable.type, "primary"),
                eq(emailTable.isDeleted, false),
            ),
        )
        .innerJoin(
            userTable,
            and(
                eq(
                    userTable.id,
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ),
                eq(userTable.isDeleted, false),
            ),
        )
        .where(
            and(
                eq(
                    conversationEmailUpdateTable.id,
                    conversationEmailUpdateTestAttemptTable.updateId,
                ),
                eq(
                    conversationEmailUpdateTable.createdByUserId,
                    conversationEmailUpdateTestAttemptTable.requestedByUserId,
                ),
                exists(membershipCapability),
                notExists(activeSafetyBlock),
                linkedProjectSlug && requiresListing
                    ? eq(projectTable.directoryVisibility, "listed")
                    : undefined,
                linkedProjectSlug === undefined
                    ? undefined
                    : linkedProjectSlug.startsWith("p_")
                      ? eq(projectTable.slugId, linkedProjectSlug.slice(2))
                      : and(
                            eq(projectTable.slug, linkedProjectSlug),
                            exists(
                                db
                                    .select({
                                        slug: projectPublicSlugTable.slug,
                                    })
                                    .from(projectPublicSlugTable)
                                    .where(currentProjectAddress),
                            ),
                        ),
                testAttemptHasNoActiveSuppressions({ db }),
                testReviewIsCurrent({ db }),
            ),
        );
    const authorized = await db
        .update(conversationEmailUpdateTestAttemptTable)
        .set({ status: "claimed" })
        .where(
            and(
                eq(conversationEmailUpdateTestAttemptTable.id, work.id),
                eq(
                    conversationEmailUpdateTestAttemptTable.leaseToken,
                    work.leaseToken,
                ),
                eq(conversationEmailUpdateTestAttemptTable.status, "claimed"),
                gt(
                    conversationEmailUpdateTestAttemptTable.leaseExpiresAt,
                    sql<Date>`clock_timestamp()`,
                ),
                exists(authorization),
            ),
        )
        .returning({ id: conversationEmailUpdateTestAttemptTable.id });
    if (authorized.length > 0) return true;

    await db
        .update(conversationEmailUpdateTestAttemptTable)
        .set({
            status: "permanent_rejected",
            authorizedAt: sql<Date>`clock_timestamp()`,
            errorCategory: "permanent",
            errorCode: "authorization_failed",
            errorDetails:
                "The requester, scope, or frozen credential is no longer authorized",
            finishedAt: sql<Date>`clock_timestamp()`,
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
        })
        .where(
            and(
                eq(conversationEmailUpdateTestAttemptTable.id, work.id),
                eq(conversationEmailUpdateTestAttemptTable.status, "claimed"),
                eq(
                    conversationEmailUpdateTestAttemptTable.leaseToken,
                    work.leaseToken,
                ),
            ),
        );
    return false;
}

export async function markTestAttempting({
    db,
    work,
    leaseSeconds,
    linkedProjectSlug,
    requiresListing,
}: {
    db: PostgresDatabase;
    work: ClaimedTestWork;
    leaseSeconds: number;
    linkedProjectSlug?: string;
    requiresListing?: boolean;
}): Promise<boolean> {
    return await db.transaction(async (tx) => {
        // Cancellation takes this same lock. Once attempting commits, a send cannot be recalled.
        // Post-lock checks and renewal must use the live clock, not transaction-start now().
        const update = await tx
            .select({ id: conversationEmailUpdateTable.id })
            .from(conversationEmailUpdateTable)
            .where(eq(conversationEmailUpdateTable.id, work.updateId))
            .for("update");
        if (
            update.length === 0 ||
            !(await authorizeTestAttempt({
                db: tx,
                work,
                linkedProjectSlug,
                requiresListing,
            }))
        )
            return false;
        const started = await tx
            .update(conversationEmailUpdateTestAttemptTable)
            .set({
                status: "attempting",
                authorizedAt: sql<Date>`clock_timestamp()`,
                leaseExpiresAt: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'`,
            })
            .where(
                and(
                    eq(conversationEmailUpdateTestAttemptTable.id, work.id),
                    eq(
                        conversationEmailUpdateTestAttemptTable.leaseToken,
                        work.leaseToken,
                    ),
                    eq(
                        conversationEmailUpdateTestAttemptTable.status,
                        "claimed",
                    ),
                    gt(
                        conversationEmailUpdateTestAttemptTable.leaseExpiresAt,
                        sql<Date>`clock_timestamp()`,
                    ),
                ),
            )
            .returning({ id: conversationEmailUpdateTestAttemptTable.id });
        return started.length > 0;
    });
}

export async function finalizeTestAttempt({
    db,
    work,
    result,
}: {
    db: PostgresDatabase;
    work: ClaimedTestWork;
    result: ProviderResult;
}): Promise<void> {
    await db.transaction(async (tx) => {
        const attempt = (
            await tx
                .select({
                    status: conversationEmailUpdateTestAttemptTable.status,
                    leaseToken:
                        conversationEmailUpdateTestAttemptTable.leaseToken,
                    providerMessageId:
                        conversationEmailUpdateTestAttemptTable.providerMessageId,
                })
                .from(conversationEmailUpdateTestAttemptTable)
                .where(eq(conversationEmailUpdateTestAttemptTable.id, work.id))
                .limit(1)
                .for("update")
        ).at(0);
        if (attempt === undefined) return;

        const decision = decideTestProviderFinalization({
            status: attempt.status,
            providerMessageId: attempt.providerMessageId,
            leaseMatches: attempt.leaseToken === work.leaseToken,
            result,
        });
        if (decision.kind === "no_change") return;

        await tx
            .update(conversationEmailUpdateTestAttemptTable)
            .set({
                status:
                    decision.kind === "provider_accepted"
                        ? "provider_accepted"
                        : decision.status,
                providerMessageId:
                    decision.kind === "provider_accepted"
                        ? decision.messageId
                        : attempt.providerMessageId,
                errorCategory:
                    decision.kind === "provider_accepted"
                        ? null
                        : decision.errorCategory,
                errorCode:
                    decision.kind === "provider_accepted"
                        ? null
                        : decision.code,
                errorDetails:
                    decision.kind === "provider_accepted"
                        ? null
                        : decision.details,
                finishedAt: currentTimestamp(),
                leaseOwner: null,
                leaseToken: null,
                leaseExpiresAt: null,
            })
            .where(eq(conversationEmailUpdateTestAttemptTable.id, work.id));
    });
}

type GetUpdateConversationLinksParams = {
    db: PostgresDatabase;
    updateId: number;
} & (
    | { kind: "test" }
    | {
          kind: "owner_copy";
          recipientId: bigint;
      }
);

export async function getUpdateConversationLinks(
    params: GetUpdateConversationLinksParams,
): Promise<DeliveryLinkRow[]> {
    const { db, updateId } = params;
    const recipientId =
        params.kind === "owner_copy" ? params.recipientId : undefined;
    const recipientScope = db
        .select({
            conversationId:
                conversationEmailUpdateRecipientConversationTable.conversationId,
        })
        .from(conversationEmailUpdateRecipientConversationTable)
        .where(
            and(
                recipientId === undefined
                    ? undefined
                    : eq(
                          conversationEmailUpdateRecipientConversationTable.recipientId,
                          recipientId,
                      ),
                eq(
                    conversationEmailUpdateRecipientConversationTable.conversationId,
                    conversationEmailUpdateConversationTable.conversationId,
                ),
            ),
        );
    return await db
        .select({
            conversationId:
                conversationEmailUpdateConversationTable.conversationId,
            ...conversationLinkFields,
        })
        .from(conversationEmailUpdateConversationTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationEmailUpdateConversationTable.conversationId,
            ),
        )
        .innerJoin(
            projectTable,
            eq(
                projectTable.id,
                conversationEmailUpdateConversationTable.projectId,
            ),
        )
        .leftJoin(projectPublicSlugTable, currentProjectAddress)
        .where(
            and(
                eq(conversationEmailUpdateConversationTable.updateId, updateId),
                eq(conversationTable.projectId, projectTable.id),
                isNull(projectTable.deletedAt),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.isImporting, false),
                recipientId === undefined ? undefined : exists(recipientScope),
            ),
        )
        .orderBy(
            asc(
                conversationEmailUpdateConversationTable.conversationTitleSnapshot,
            ),
            asc(conversationEmailUpdateConversationTable.conversationId),
        );
}

export type MaterializationResult =
    | {
          kind: "page";
          deliveryId: number;
          pageCandidateCount: number;
          insertedCount: number;
          materializedParticipantCount: number;
          frequencyCappedCount: number;
          ineligibleCount: number;
          exhausted: boolean;
      }
    | {
          kind: "stopped";
          deliveryId: number;
          reason: "legal_or_abuse_block";
      }
    | {
          kind: "failed";
          deliveryId: number;
          reason: "incomplete_owner_copy_scope";
      }
    | {
          kind: "failed";
          deliveryId: number;
          reason: "materialization_retry_exhausted";
      }
    | {
          kind: "failed";
          deliveryId: number;
          reason: "no_eligible_participants";
          pageCandidateCount: number;
          insertedCount: number;
          materializedParticipantCount: number;
          frequencyCappedCount: number;
          ineligibleCount: number;
      };

async function isScopeBlocked({
    db,
    updateId,
    projectId,
    organizationId,
    facilitatorUserId,
}: {
    db: PostgresDatabase;
    updateId: number;
    projectId: number;
    organizationId: number;
    facilitatorUserId: string | null;
}): Promise<boolean> {
    const scopedConversation = db
        .select({
            conversationId:
                conversationEmailUpdateConversationTable.conversationId,
        })
        .from(conversationEmailUpdateConversationTable)
        .where(
            and(
                eq(conversationEmailUpdateConversationTable.updateId, updateId),
                eq(
                    conversationEmailUpdateConversationTable.conversationId,
                    conversationEmailUpdateScopeSafetyBlockTable.conversationId,
                ),
            ),
        );
    const owningOrganization = db
        .select({ id: projectOrganizationOwnershipTable.id })
        .from(projectOrganizationOwnershipTable)
        .where(
            and(
                eq(projectOrganizationOwnershipTable.projectId, projectId),
                eq(
                    projectOrganizationOwnershipTable.organizationId,
                    conversationEmailUpdateScopeSafetyBlockTable.organizationId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        );
    const rows = await db
        .select({ id: conversationEmailUpdateScopeSafetyBlockTable.id })
        .from(conversationEmailUpdateScopeSafetyBlockTable)
        .where(
            and(
                isNull(conversationEmailUpdateScopeSafetyBlockTable.liftedAt),
                or(
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "project",
                        ),
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.projectId,
                            projectId,
                        ),
                    ),
                    facilitatorUserId === null
                        ? undefined
                        : and(
                              eq(
                                  conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                                  "facilitator",
                              ),
                              eq(
                                  conversationEmailUpdateScopeSafetyBlockTable.facilitatorUserId,
                                  facilitatorUserId,
                              ),
                          ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "organization",
                        ),
                        or(
                            eq(
                                conversationEmailUpdateScopeSafetyBlockTable.organizationId,
                                organizationId,
                            ),
                            exists(owningOrganization),
                        ),
                    ),
                    and(
                        eq(
                            conversationEmailUpdateScopeSafetyBlockTable.targetKind,
                            "conversation",
                        ),
                        exists(scopedConversation),
                    ),
                ),
            ),
        )
        .limit(1);
    return rows.length > 0;
}

async function hasCompletePersistedOwnerCopies({
    tx,
    deliveryId,
    updateId,
    requiredOwnerCopyCount,
}: {
    tx: PostgresDatabase;
    deliveryId: number;
    updateId: number;
    requiredOwnerCopyCount: number;
}): Promise<boolean> {
    const ownerRecipients = await tx
        .select({ id: conversationEmailUpdateRecipientTable.id })
        .from(conversationEmailUpdateRecipientTable)
        .where(
            and(
                eq(
                    conversationEmailUpdateRecipientTable.deliveryId,
                    deliveryId,
                ),
                eq(
                    conversationEmailUpdateRecipientTable.kind,
                    "conversation_owner_copy",
                ),
            ),
        );
    if (ownerRecipients.length !== requiredOwnerCopyCount) return false;
    const scopes = await tx
        .select({
            conversationId:
                conversationEmailUpdateConversationTable.conversationId,
        })
        .from(conversationEmailUpdateConversationTable)
        .where(eq(conversationEmailUpdateConversationTable.updateId, updateId));
    if (scopes.length === 0) return false;
    const ownerScopes = await tx
        .select({
            recipientId:
                conversationEmailUpdateRecipientConversationTable.recipientId,
            conversationId:
                conversationEmailUpdateRecipientConversationTable.conversationId,
        })
        .from(conversationEmailUpdateRecipientConversationTable)
        .innerJoin(
            conversationEmailUpdateRecipientTable,
            and(
                eq(
                    conversationEmailUpdateRecipientTable.id,
                    conversationEmailUpdateRecipientConversationTable.recipientId,
                ),
                eq(
                    conversationEmailUpdateRecipientTable.deliveryId,
                    deliveryId,
                ),
                eq(
                    conversationEmailUpdateRecipientTable.kind,
                    "conversation_owner_copy",
                ),
            ),
        )
        .where(
            eq(
                conversationEmailUpdateRecipientConversationTable.deliveryId,
                deliveryId,
            ),
        );
    const expectedConversationIds = new Set(
        scopes.map((scope) => scope.conversationId),
    );
    const scopeByRecipientId = new Map<bigint, Set<number>>();
    for (const ownerScope of ownerScopes) {
        const recipientScopes =
            scopeByRecipientId.get(ownerScope.recipientId) ?? new Set<number>();
        recipientScopes.add(ownerScope.conversationId);
        scopeByRecipientId.set(ownerScope.recipientId, recipientScopes);
    }
    return ownerRecipients.every((recipient) => {
        const recipientScopes = scopeByRecipientId.get(recipient.id);
        return (
            recipientScopes?.size === expectedConversationIds.size &&
            [...expectedConversationIds].every((conversationId) =>
                recipientScopes.has(conversationId),
            )
        );
    });
}

async function recordMaterializationFailure({
    db,
    deliveryId,
    error,
}: {
    db: PostgresDatabase;
    deliveryId: number;
    error: unknown;
}): Promise<
    | Extract<
          MaterializationResult,
          { kind: "failed"; reason: "materialization_retry_exhausted" }
      >
    | undefined
> {
    return await db.transaction(async (tx) => {
        const delivery = (
            await tx
                .select({
                    failureCount:
                        conversationEmailUpdateDeliveryTable.materializationAttemptCount,
                })
                .from(conversationEmailUpdateDeliveryTable)
                .where(
                    and(
                        eq(conversationEmailUpdateDeliveryTable.id, deliveryId),
                        eq(
                            conversationEmailUpdateDeliveryTable.status,
                            "preparing",
                        ),
                    ),
                )
                .for("update")
        ).at(0);
        if (delivery === undefined) return;
        const decision = decideMaterializationFailure({
            previousFailureCount: delivery.failureCount,
            maximumFailureCount: MATERIALIZATION_MAX_FAILURE_COUNT,
        });
        await tx
            .update(conversationEmailUpdateDeliveryTable)
            .set({
                materializationAttemptCount: decision.failureCount,
                materializationLastError: storedFailureCode(error),
                updatedAt: currentTimestamp(),
                ...(decision.kind === "failed"
                    ? {
                          status: "failed",
                          materializationCursorUserId: null,
                          failureReason: "materialization_failed",
                          failedAt: currentTimestamp(),
                      }
                    : {}),
            })
            .where(
                and(
                    eq(conversationEmailUpdateDeliveryTable.id, deliveryId),
                    eq(
                        conversationEmailUpdateDeliveryTable.status,
                        "preparing",
                    ),
                ),
            );
        return decision.kind === "failed"
            ? {
                  kind: "failed",
                  deliveryId,
                  reason: "materialization_retry_exhausted",
              }
            : undefined;
    });
}

export async function materializeOneDeliveryPage({
    db,
    pageSize,
    conversationId,
}: {
    db: PostgresDatabase;
    pageSize: number;
    conversationId?: number;
}): Promise<MaterializationResult | undefined> {
    let selectedDeliveryId: number | undefined;
    try {
        return await db.transaction(async (tx) => {
            await tx.execute(
                sql`set transaction isolation level repeatable read`,
            );
            const delivery = (
                await tx
                    .select({
                        deliveryId: conversationEmailUpdateDeliveryTable.id,
                        updateId: conversationEmailUpdateDeliveryTable.updateId,
                        projectId:
                            conversationEmailUpdateDeliveryTable.projectId,
                        requiredOwnerCopyCount:
                            conversationEmailUpdateDeliveryTable.requiredOwnerCopyCount,
                        cursorUserId:
                            conversationEmailUpdateDeliveryTable.materializationCursorUserId,
                        audienceCutoffAt:
                            conversationEmailUpdateDeliveryTable.audienceCutoffAt,
                        templateVersion:
                            conversationEmailUpdateTable.templateVersion,
                        participantPreferenceScope:
                            conversationEmailUpdateDeliveryTable.participantPreferenceScope,
                        materializedParticipantCount:
                            conversationEmailUpdateDeliveryTable.materializedParticipantCount,
                        createdByUserId:
                            conversationEmailUpdateTable.createdByUserId,
                        authorizingOrganizationId:
                            conversationEmailUpdateTable.authorizingOrganizationId,
                    })
                    .from(conversationEmailUpdateDeliveryTable)
                    .innerJoin(
                        conversationEmailUpdateTable,
                        eq(
                            conversationEmailUpdateTable.id,
                            conversationEmailUpdateDeliveryTable.updateId,
                        ),
                    )
                    .where(
                        and(
                            eq(
                                conversationEmailUpdateDeliveryTable.status,
                                "preparing",
                            ),
                            or(
                                isNull(
                                    conversationEmailUpdateDeliveryTable.materializationLastError,
                                ),
                                lte(
                                    conversationEmailUpdateDeliveryTable.updatedAt,
                                    sql<Date>`now() - interval '30 seconds'`,
                                ),
                            ),
                            updateIsExclusiveToConversation({
                                db: tx,
                                updateId:
                                    conversationEmailUpdateDeliveryTable.updateId,
                                conversationId,
                            }),
                        ),
                    )
                    .orderBy(
                        asc(conversationEmailUpdateDeliveryTable.updatedAt),
                        asc(conversationEmailUpdateDeliveryTable.id),
                    )
                    .limit(1)
                    .for("update", { skipLocked: true })
            ).at(0);
            if (delivery === undefined) return undefined;
            selectedDeliveryId = delivery.deliveryId;

            const blocked = await isScopeBlocked({
                db: tx,
                updateId: delivery.updateId,
                projectId: delivery.projectId,
                organizationId: delivery.authorizingOrganizationId,
                facilitatorUserId: delivery.createdByUserId,
            });
            if (blocked) {
                await markDeliveryStopping({
                    tx,
                    deliveryId: delivery.deliveryId,
                    reason: "legal_or_abuse_block",
                });
                return {
                    kind: "stopped",
                    deliveryId: delivery.deliveryId,
                    reason: "legal_or_abuse_block",
                };
            }

            if (delivery.cursorUserId === null) {
                const hasCompleteOwners = await hasCompletePersistedOwnerCopies(
                    {
                        tx,
                        deliveryId: delivery.deliveryId,
                        updateId: delivery.updateId,
                        requiredOwnerCopyCount: delivery.requiredOwnerCopyCount,
                    },
                );
                if (!hasCompleteOwners) {
                    await tx
                        .update(conversationEmailUpdateDeliveryTable)
                        .set({
                            status: "failed",
                            failureReason: "materialization_failed",
                            materializationAttemptCount: sql<number>`${conversationEmailUpdateDeliveryTable.materializationAttemptCount} + 1`,
                            materializationLastError:
                                "Persisted mandatory owner-copy scope is incomplete",
                            failedAt: currentTimestamp(),
                            updatedAt: currentTimestamp(),
                        })
                        .where(
                            eq(
                                conversationEmailUpdateDeliveryTable.id,
                                delivery.deliveryId,
                            ),
                        );
                    return {
                        kind: "failed",
                        deliveryId: delivery.deliveryId,
                        reason: "incomplete_owner_copy_scope",
                    };
                }
            }

            // Pre-cutover deliveries must finish materializing their original audience.
            const candidatesForDelivery =
                delivery.templateVersion === EMAIL_TEMPLATE_VERSION
                    ? emailSubscribers
                    : buildConversationEmailParticipationQuery;
            const participation = candidatesForDelivery({
                db: tx,
                cutoffAt: delivery.audienceCutoffAt,
                scope: { kind: "update", updateId: delivery.updateId },
            }).as("participation");
            const participantPreferenceScope =
                delivery.participantPreferenceScope;
            const qualified = tx
                .selectDistinct({
                    userId: participation.userId,
                    conversationId: participation.conversationId,
                })
                .from(participation)
                .leftJoin(
                    conversationEmailUpdateUserGlobalSettingTable,
                    eq(
                        conversationEmailUpdateUserGlobalSettingTable.userId,
                        participation.userId,
                    ),
                )
                .leftJoin(
                    conversationEmailUpdateUserProjectPreferenceTable,
                    and(
                        eq(
                            conversationEmailUpdateUserProjectPreferenceTable.userId,
                            participation.userId,
                        ),
                        eq(
                            conversationEmailUpdateUserProjectPreferenceTable.projectId,
                            delivery.projectId,
                        ),
                    ),
                )
                .leftJoin(
                    conversationEmailUpdateUserConversationPreferenceTable,
                    and(
                        eq(
                            conversationEmailUpdateUserConversationPreferenceTable.userId,
                            participation.userId,
                        ),
                        eq(
                            conversationEmailUpdateUserConversationPreferenceTable.conversationId,
                            participation.conversationId,
                        ),
                    ),
                )
                .where(
                    and(
                        buildConversationEmailGlobalPreferenceCondition({
                            choiceAtOrBefore: delivery.audienceCutoffAt,
                        }),
                        buildConversationEmailPreferenceCondition({
                            preferenceScope: participantPreferenceScope,
                            choiceAtOrBefore: delivery.audienceCutoffAt,
                        }),
                    ),
                )
                .as("qualified");
            const qualifiedUsers = tx
                .selectDistinct({ userId: qualified.userId })
                .from(qualified)
                .where(
                    delivery.cursorUserId === null
                        ? undefined
                        : gt(qualified.userId, delivery.cursorUserId),
                )
                .as("qualified_users");
            const candidates = await tx
                .select({ userId: userTable.id })
                .from(userTable)
                .innerJoin(
                    qualifiedUsers,
                    eq(qualifiedUsers.userId, userTable.id),
                )
                .where(eq(userTable.isDeleted, false))
                .orderBy(asc(userTable.id))
                .limit(pageSize)
                .for("share", { of: userTable });
            const candidateUserIds = candidates.map(
                (candidate) => candidate.userId,
            );

            let insertedCount = 0;
            let materializedParticipantCount = 0;
            let frequencyCappedCount = 0;
            let ineligibleCount = 0;
            if (candidateUserIds.length > 0) {
                const existingRecipientRows = await tx
                    .select({
                        userId: conversationEmailUpdateRecipientTable.userId,
                    })
                    .from(conversationEmailUpdateRecipientTable)
                    .where(
                        and(
                            eq(
                                conversationEmailUpdateRecipientTable.deliveryId,
                                delivery.deliveryId,
                            ),
                            inArray(
                                conversationEmailUpdateRecipientTable.userId,
                                candidateUserIds,
                            ),
                        ),
                    );
                const existingRecipientUserIds = new Set(
                    existingRecipientRows.map((row) => row.userId),
                );
                const accountRows = await tx
                    .select({
                        userId: userTable.id,
                        emailId: emailTable.id,
                        email: emailTable.email,
                        displayLanguage: sql<SupportedDisplayLanguageCodes>`coalesce(${userDisplayLanguageTable.languageCode}, ${ENGLISH_DISPLAY_LANGUAGE})`,
                        pausedAt:
                            conversationEmailUpdateUserGlobalSettingTable.pausedAt,
                    })
                    .from(userTable)
                    .innerJoin(
                        emailTable,
                        and(
                            eq(emailTable.userId, userTable.id),
                            eq(emailTable.type, "primary"),
                            eq(emailTable.isDeleted, false),
                            lte(
                                emailTable.createdAt,
                                delivery.audienceCutoffAt,
                            ),
                        ),
                    )
                    .leftJoin(
                        userDisplayLanguageTable,
                        eq(userDisplayLanguageTable.userId, userTable.id),
                    )
                    .leftJoin(
                        conversationEmailUpdateUserGlobalSettingTable,
                        eq(
                            conversationEmailUpdateUserGlobalSettingTable.userId,
                            userTable.id,
                        ),
                    )
                    .where(
                        and(
                            inArray(userTable.id, candidateUserIds),
                            eq(userTable.isDeleted, false),
                        ),
                    );
                const complaintRows = await tx
                    .select({
                        userId: conversationEmailUpdateUserComplaintSuppressionTable.userId,
                    })
                    .from(conversationEmailUpdateUserComplaintSuppressionTable)
                    .where(
                        and(
                            inArray(
                                conversationEmailUpdateUserComplaintSuppressionTable.userId,
                                candidateUserIds,
                            ),
                            isNull(
                                conversationEmailUpdateUserComplaintSuppressionTable.liftedAt,
                            ),
                        ),
                    );
                const candidateEmails = accountRows.map((row) => row.email);
                const emailSuppressionRows =
                    candidateEmails.length === 0
                        ? []
                        : await tx
                              .select({
                                  email: conversationEmailUpdateEmailSuppressionTable.canonicalEmail,
                              })
                              .from(
                                  conversationEmailUpdateEmailSuppressionTable,
                              )
                              .where(
                                  and(
                                      inArray(
                                          conversationEmailUpdateEmailSuppressionTable.canonicalEmail,
                                          candidateEmails,
                                      ),
                                      isNull(
                                          conversationEmailUpdateEmailSuppressionTable.liftedAt,
                                      ),
                                  ),
                              );
                const frequencyRows = await tx
                    .selectDistinct({
                        userId: conversationEmailUpdateRecipientTable.userId,
                    })
                    .from(conversationEmailUpdateRecipientTable)
                    .innerJoin(
                        conversationEmailUpdateDeliveryTable,
                        eq(
                            conversationEmailUpdateDeliveryTable.id,
                            conversationEmailUpdateRecipientTable.deliveryId,
                        ),
                    )
                    .where(
                        and(
                            inArray(
                                conversationEmailUpdateRecipientTable.userId,
                                candidateUserIds,
                            ),
                            eq(
                                conversationEmailUpdateDeliveryTable.projectId,
                                delivery.projectId,
                            ),
                            ne(
                                conversationEmailUpdateRecipientTable.deliveryId,
                                delivery.deliveryId,
                            ),
                            inArray(
                                conversationEmailUpdateRecipientTable.status,
                                ["provider_accepted", "unknown"],
                            ),
                            gte(
                                sql<Date>`coalesce(${conversationEmailUpdateRecipientTable.providerAcceptedAt}, ${conversationEmailUpdateRecipientTable.unknownAt})`,
                                sql.param(
                                    new Date(
                                        delivery.audienceCutoffAt.getTime() -
                                            DAY_IN_MS,
                                    ),
                                    conversationEmailUpdateRecipientTable.providerAcceptedAt,
                                ),
                            ),
                        ),
                    );
                const accountsByUserId = new Map(
                    accountRows.map((row) => [row.userId, row]),
                );
                const complaintUserIds = new Set(
                    complaintRows.map((row) => row.userId),
                );
                const suppressedEmails = new Set(
                    emailSuppressionRows.map((row) => row.email),
                );
                const frequencyCappedUserIds = new Set(
                    frequencyRows.map((row) => row.userId),
                );
                const materialized: (typeof conversationEmailUpdateRecipientTable.$inferInsert)[] =
                    [];
                for (const userId of candidateUserIds) {
                    if (existingRecipientUserIds.has(userId)) continue;
                    const account = accountsByUserId.get(userId);
                    const eligible =
                        account?.pausedAt === null &&
                        !complaintUserIds.has(userId) &&
                        !suppressedEmails.has(account.email);
                    const frequencyCapped = frequencyCappedUserIds.has(userId);
                    if (frequencyCapped) frequencyCappedCount += 1;
                    if (!eligible) ineligibleCount += 1;
                    if (!eligible || frequencyCapped) continue;
                    materializedParticipantCount += 1;
                    materialized.push({
                        deliveryId: delivery.deliveryId,
                        userId,
                        kind: "participant",
                        status: "pending",
                        materializedEmailCredentialId: account.emailId,
                        materializedEmailSnapshot: account.email,
                        displayLanguage: account.displayLanguage,
                    });
                }
                if (materialized.length > 0) {
                    const inserted = await tx
                        .insert(conversationEmailUpdateRecipientTable)
                        .values(materialized)
                        .onConflictDoNothing()
                        .returning({
                            id: conversationEmailUpdateRecipientTable.id,
                        });
                    insertedCount = inserted.length;
                }

                // Keep the subscriber × activity expansion in PostgreSQL. Even
                // one ordinary page can exceed the protocol's bind limit.
                const recipient = conversationEmailUpdateRecipientTable;
                await tx
                    .insert(conversationEmailUpdateRecipientConversationTable)
                    .select(
                        tx
                            .select({
                                recipientId: recipient.id,
                                deliveryId: recipient.deliveryId,
                                updateId:
                                    sql<number>`${delivery.updateId}::integer`.as(
                                        "update_id",
                                    ),
                                conversationId: qualified.conversationId,
                            })
                            .from(qualified)
                            .innerJoin(
                                recipient,
                                eq(recipient.userId, qualified.userId),
                            )
                            .where(
                                and(
                                    eq(
                                        recipient.deliveryId,
                                        delivery.deliveryId,
                                    ),
                                    eq(recipient.kind, "participant"),
                                    inArray(qualified.userId, candidateUserIds),
                                ),
                            ),
                    )
                    .onConflictDoNothing();
            }

            const exhausted = candidateUserIds.length < pageSize;
            await tx
                .update(conversationEmailUpdateDeliveryTable)
                .set({
                    materializationCursorUserId: exhausted
                        ? null
                        : candidates.at(-1)?.userId,
                    materializedParticipantCount: sql<number>`${conversationEmailUpdateDeliveryTable.materializedParticipantCount} + ${materializedParticipantCount}`,
                    frequencyCappedCount: sql<number>`${conversationEmailUpdateDeliveryTable.frequencyCappedCount} + ${frequencyCappedCount}`,
                    ineligibleCount: sql<number>`${conversationEmailUpdateDeliveryTable.ineligibleCount} + ${ineligibleCount}`,
                    materializationLastError: null,
                    updatedAt: currentTimestamp(),
                })
                .where(
                    eq(
                        conversationEmailUpdateDeliveryTable.id,
                        delivery.deliveryId,
                    ),
                );
            if (exhausted) {
                const totalMaterialized =
                    delivery.materializedParticipantCount +
                    materializedParticipantCount;
                await tx
                    .update(conversationEmailUpdateDeliveryTable)
                    .set(
                        totalMaterialized === 0
                            ? {
                                  status: "failed",
                                  failureReason: "no_eligible_participants",
                                  failedAt: currentTimestamp(),
                                  updatedAt: currentTimestamp(),
                              }
                            : {
                                  status: "queued",
                                  failureReason: null,
                                  materializedAt: currentTimestamp(),
                                  dispatchTurnAt: currentTimestamp(),
                                  updatedAt: currentTimestamp(),
                              },
                    )
                    .where(
                        eq(
                            conversationEmailUpdateDeliveryTable.id,
                            delivery.deliveryId,
                        ),
                    );
                if (totalMaterialized === 0) {
                    return {
                        kind: "failed",
                        deliveryId: delivery.deliveryId,
                        reason: "no_eligible_participants",
                        pageCandidateCount: candidateUserIds.length,
                        insertedCount,
                        materializedParticipantCount,
                        frequencyCappedCount,
                        ineligibleCount,
                    };
                }
            }
            return {
                kind: "page",
                deliveryId: delivery.deliveryId,
                pageCandidateCount: candidateUserIds.length,
                insertedCount,
                materializedParticipantCount,
                frequencyCappedCount,
                ineligibleCount,
                exhausted,
            };
        });
    } catch (error: unknown) {
        if (selectedDeliveryId !== undefined) {
            const terminalFailure = await recordMaterializationFailure({
                db,
                deliveryId: selectedDeliveryId,
                error,
            });
            if (terminalFailure !== undefined) return terminalFailure;
        }
        throw error;
    }
}

async function markDeliveryStopping({
    tx,
    deliveryId,
    reason,
}: {
    tx: PostgresDatabase;
    deliveryId: number;
    reason: "global_kill_switch" | "legal_or_abuse_block";
}): Promise<void> {
    await tx
        .update(conversationEmailUpdateDeliveryTable)
        .set({
            status: "stopping",
            materializationCursorUserId: null,
            stopReason: reason,
            stoppingAt: currentTimestamp(),
            updatedAt: currentTimestamp(),
        })
        .where(
            and(
                eq(conversationEmailUpdateDeliveryTable.id, deliveryId),
                inArray(conversationEmailUpdateDeliveryTable.status, [
                    "preparing",
                    "queued",
                    "sending",
                ]),
            ),
        );
    await tx
        .update(conversationEmailUpdateRecipientTable)
        .set({
            status: "skipped",
            skipReason: "delivery_stopped",
            nextAttemptAt: null,
            failureCode: null,
            failureDetails: null,
            skippedAt: currentTimestamp(),
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            updatedAt: currentTimestamp(),
        })
        .where(
            and(
                eq(
                    conversationEmailUpdateRecipientTable.deliveryId,
                    deliveryId,
                ),
                inArray(conversationEmailUpdateRecipientTable.status, [
                    "pending",
                    "retry_wait",
                    "claimed",
                ]),
            ),
        );
}

export async function stopActiveDeliveriesForKillSwitch({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId?: number;
}): Promise<number> {
    return await db.transaction(async (tx) => {
        const deliveries = await tx
            .select({ id: conversationEmailUpdateDeliveryTable.id })
            .from(conversationEmailUpdateDeliveryTable)
            .where(
                and(
                    inArray(conversationEmailUpdateDeliveryTable.status, [
                        "preparing",
                        "queued",
                        "sending",
                    ]),
                    updateIsExclusiveToConversation({
                        db: tx,
                        updateId: conversationEmailUpdateDeliveryTable.updateId,
                        conversationId,
                    }),
                ),
            )
            .for("update");
        for (const delivery of deliveries) {
            await markDeliveryStopping({
                tx,
                deliveryId: delivery.id,
                reason: "global_kill_switch",
            });
        }
        return deliveries.length;
    });
}

export interface ClaimedRecipient {
    id: bigint;
    deliveryId: number;
    leaseToken: string;
}

export async function releaseClaimedRecipient({
    db,
    claimed,
}: {
    db: PostgresDatabase;
    claimed: ClaimedRecipient;
}): Promise<void> {
    await db
        .update(conversationEmailUpdateRecipientTable)
        .set({
            status: "pending",
            nextAttemptAt: null,
            failureCode: null,
            failureDetails: null,
            claimedAt: null,
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            updatedAt: currentTimestamp(),
        })
        .where(
            and(
                eq(conversationEmailUpdateRecipientTable.id, claimed.id),
                eq(
                    conversationEmailUpdateRecipientTable.deliveryId,
                    claimed.deliveryId,
                ),
                eq(conversationEmailUpdateRecipientTable.status, "claimed"),
                eq(
                    conversationEmailUpdateRecipientTable.leaseToken,
                    claimed.leaseToken,
                ),
            ),
        );
}

export async function recoverExpiredRecipientLeases({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId?: number;
}): Promise<{ sendLeaseCount: number; claimLeaseCount: number }> {
    return await db.transaction(async (tx) => {
        const expiredAttemptingRecipients = tx
            .select({ id: conversationEmailUpdateRecipientTable.id })
            .from(conversationEmailUpdateRecipientTable)
            .where(
                and(
                    eq(
                        conversationEmailUpdateRecipientTable.status,
                        "attempting",
                    ),
                    lte(
                        conversationEmailUpdateRecipientTable.leaseExpiresAt,
                        currentTimestamp(),
                    ),
                    eq(
                        conversationEmailUpdateRecipientTable.id,
                        conversationEmailUpdateDeliveryAttemptTable.recipientId,
                    ),
                    deliveryUpdateIsExclusiveToConversation({
                        db: tx,
                        deliveryId:
                            conversationEmailUpdateRecipientTable.deliveryId,
                        conversationId,
                    }),
                ),
            );
        await tx
            .update(conversationEmailUpdateDeliveryAttemptTable)
            .set({
                outcome: "unknown",
                errorCategory: "ambiguous",
                errorCode: "LeaseExpired",
                errorDetails: "Worker lease expired after send authorization",
                finishedAt: currentTimestamp(),
            })
            .where(
                and(
                    eq(
                        conversationEmailUpdateDeliveryAttemptTable.outcome,
                        "send_authorized",
                    ),
                    exists(expiredAttemptingRecipients),
                ),
            );
        const expiredSends = await tx
            .update(conversationEmailUpdateRecipientTable)
            .set({
                status: "unknown",
                unknownAt: currentTimestamp(),
                failureCode: "LeaseExpired",
                failureDetails: "Worker lease expired after send authorization",
                leaseOwner: null,
                leaseToken: null,
                leaseExpiresAt: null,
                updatedAt: currentTimestamp(),
            })
            .where(
                and(
                    eq(
                        conversationEmailUpdateRecipientTable.status,
                        "attempting",
                    ),
                    lte(
                        conversationEmailUpdateRecipientTable.leaseExpiresAt,
                        currentTimestamp(),
                    ),
                    deliveryUpdateIsExclusiveToConversation({
                        db: tx,
                        deliveryId:
                            conversationEmailUpdateRecipientTable.deliveryId,
                        conversationId,
                    }),
                ),
            );
        const recipient = conversationEmailUpdateRecipientTable;
        const expiredClaim = and(
            eq(recipient.status, "claimed"),
            lte(recipient.leaseExpiresAt, currentTimestamp()),
            deliveryUpdateIsExclusiveToConversation({
                db: tx,
                deliveryId: recipient.deliveryId,
                conversationId,
            }),
        );
        const release = {
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            updatedAt: currentTimestamp(),
        };
        const pending = await tx
            .update(recipient)
            .set({
                ...release,
                status: "pending",
                nextAttemptAt: null,
                failureCode: null,
                failureDetails: null,
            })
            .where(and(expiredClaim, eq(recipient.attemptCount, 0)));
        const retries = await tx
            .update(recipient)
            .set({
                ...release,
                status: "retry_wait",
                nextAttemptAt: currentTimestamp(),
                failureCode: "ClaimLeaseExpired",
                failureDetails:
                    "Worker lease expired before send authorization",
            })
            .where(and(expiredClaim, gt(recipient.attemptCount, 0)));
        return {
            sendLeaseCount: expiredSends.count,
            claimLeaseCount: pending.count + retries.count,
        };
    });
}

async function claimRecipientKind({
    tx,
    kind,
    limit,
    conversationId,
}: {
    tx: PostgresDatabase;
    kind: "conversation_owner_copy" | "participant";
    limit: number;
    conversationId: number | undefined;
}): Promise<{ id: bigint; deliveryId: number }[]> {
    if (limit <= 0) return [];
    const outstandingOwnerCopy = tx
        .select({ id: conversationEmailUpdateRecipientTable.id })
        .from(conversationEmailUpdateRecipientTable)
        .where(
            and(
                eq(
                    conversationEmailUpdateRecipientTable.deliveryId,
                    conversationEmailUpdateDeliveryTable.id,
                ),
                eq(
                    conversationEmailUpdateRecipientTable.kind,
                    "conversation_owner_copy",
                ),
                ne(
                    conversationEmailUpdateRecipientTable.status,
                    "provider_accepted",
                ),
            ),
        );
    return await tx
        .select({
            id: conversationEmailUpdateRecipientTable.id,
            deliveryId: conversationEmailUpdateRecipientTable.deliveryId,
        })
        .from(conversationEmailUpdateRecipientTable)
        .innerJoin(
            conversationEmailUpdateDeliveryTable,
            eq(
                conversationEmailUpdateDeliveryTable.id,
                conversationEmailUpdateRecipientTable.deliveryId,
            ),
        )
        .where(
            and(
                inArray(conversationEmailUpdateDeliveryTable.status, [
                    "queued",
                    "sending",
                ]),
                eq(conversationEmailUpdateRecipientTable.kind, kind),
                or(
                    eq(conversationEmailUpdateRecipientTable.status, "pending"),
                    and(
                        eq(
                            conversationEmailUpdateRecipientTable.status,
                            "retry_wait",
                        ),
                        lte(
                            conversationEmailUpdateRecipientTable.nextAttemptAt,
                            currentTimestamp(),
                        ),
                    ),
                ),
                kind === "participant"
                    ? notExists(outstandingOwnerCopy)
                    : undefined,
                updateIsExclusiveToConversation({
                    db: tx,
                    updateId: conversationEmailUpdateDeliveryTable.updateId,
                    conversationId,
                }),
            ),
        )
        .orderBy(
            asc(conversationEmailUpdateDeliveryTable.dispatchTurnAt),
            asc(conversationEmailUpdateDeliveryTable.id),
            asc(conversationEmailUpdateRecipientTable.id),
        )
        .limit(limit)
        .for("update", {
            of: conversationEmailUpdateRecipientTable,
            skipLocked: true,
        });
}

export async function claimRecipients({
    db,
    workerId,
    batchSize,
    leaseSeconds,
    conversationId,
}: {
    db: PostgresDatabase;
    workerId: string;
    batchSize: number;
    leaseSeconds: number;
    conversationId?: number;
}): Promise<ClaimedRecipient[]> {
    return await db.transaction(async (tx) => {
        const owners = await claimRecipientKind({
            tx,
            kind: "conversation_owner_copy",
            limit: batchSize,
            conversationId,
        });
        const participants = await claimRecipientKind({
            tx,
            kind: "participant",
            limit: batchSize - owners.length,
            conversationId,
        });
        const claimable = [...owners, ...participants];
        if (claimable.length === 0) return [];
        const recipient = conversationEmailUpdateRecipientTable;
        const rows = await tx
            .update(recipient)
            .set({
                status: "claimed",
                claimedAt: currentTimestamp(),
                nextAttemptAt: null,
                failureCode: null,
                failureDetails: null,
                leaseOwner: workerId,
                leaseToken: sql<string>`gen_random_uuid()`,
                leaseExpiresAt: leaseExpiryExpression(leaseSeconds),
                updatedAt: currentTimestamp(),
            })
            .where(
                inArray(
                    recipient.id,
                    claimable.map(({ id }) => id),
                ),
            )
            .returning({ id: recipient.id, leaseToken: recipient.leaseToken });
        const tokens = new Map(
            rows.map(({ id, leaseToken }) => [id, leaseToken]),
        );
        const claimed = claimable.map((row) => {
            const leaseToken = tokens.get(row.id);
            if (!leaseToken) throw new Error("Missing recipient lease");
            return { ...row, leaseToken };
        });
        const deliveryIds = [
            ...new Set(claimed.map((recipient) => recipient.deliveryId)),
        ];
        const delivery = conversationEmailUpdateDeliveryTable;
        await tx
            .update(delivery)
            .set({
                status: "sending",
                materializationCursorUserId: null,
                sendingStartedAt: sql<Date>`coalesce(${delivery.sendingStartedAt}, now())`,
                dispatchTurnAt: currentTimestamp(),
                updatedAt: currentTimestamp(),
            })
            .where(
                and(
                    inArray(delivery.id, deliveryIds),
                    eq(delivery.status, "queued"),
                ),
            );
        return claimed;
    });
}

interface AuthorizedRecipientCommon {
    recipientId: bigint;
    deliveryId: number;
    updateId: number;
    attemptPublicId: string;
    attemptNumber: number;
    emailCredentialId: number;
    to: string;
    subject: string;
    bodyHtml: string;
    bodyPlainText: string;
    projectTitle: string;
    branding: EmailBranding | undefined;
    templateVersion: string | null;
    replyToName: string;
    replyToEmail: string;
    language: SupportedDisplayLanguageCodes;
    projectId: number;
    authorizingOrganizationId: number;
    participantPreferenceScope: "project" | "conversation";
    conversations: [AuthorizedConversation, ...AuthorizedConversation[]];
}

export type AuthorizedRecipient = AuthorizedRecipientCommon &
    RecipientActionDetails;

// History is optional disclosure evidence. Never wait for Valkey while holding
// a delivery, account, or recipient lock. Authorization rechecks the live scope
// and preferences below; a change can only make this lookup less useful.
async function recentRecipientVisits({
    db,
    claimed,
    history,
}: {
    db: PostgresDatabase;
    claimed: ClaimedRecipient;
    history: Valkey | undefined;
}) {
    if (!history) return undefined;
    const recipient = conversationEmailUpdateRecipientTable;
    const scope = conversationEmailUpdateRecipientConversationTable;
    const preference = conversationEmailUpdateUserConversationPreferenceTable;
    const restricted = await db
        .select({ userId: recipient.userId, slugId: conversationTable.slugId })
        .from(recipient)
        .innerJoin(scope, eq(scope.recipientId, recipient.id))
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, scope.conversationId),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            preference,
            and(
                eq(preference.userId, recipient.userId),
                eq(preference.conversationId, scope.conversationId),
            ),
        )
        .where(
            and(
                eq(recipient.id, claimed.id),
                eq(recipient.deliveryId, claimed.deliveryId),
                eq(recipient.leaseToken, claimed.leaseToken),
                eq(recipient.status, "claimed"),
                eq(recipient.kind, "participant"),
                gt(recipient.leaseExpiresAt, currentTimestamp()),
                isNull(projectTable.deletedAt),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.isImporting, false),
                or(
                    eq(projectTable.directoryVisibility, "unlisted"),
                    eq(conversationTable.isIndexed, false),
                ),
                isNull(preference.enabled),
            ),
        );
    const userId = restricted.at(0)?.userId;
    if (!userId) return undefined;
    // A slow optional cache must not consume the whole batch's send leases.
    // Glide bounds the underlying command independently of this wait.
    const visits = await Promise.race([
        recentActivityVisits({
            valkey: history,
            userId,
            slugIds: restricted.map(({ slugId }) => slugId),
        }),
        setTimeout(HISTORY_BUDGET_MS, new Set<string>(), { ref: false }),
    ]);
    return { userId, visits };
}

export async function authorizeRecipientSend({
    history,
    db,
    claimed,
    siteBaseUrl,
    managementSiteBaseUrl,
    previousSiteBaseUrl,
    leaseSeconds,
}: {
    history?: Valkey;
    db: PostgresDatabase;
    claimed: ClaimedRecipient;
    siteBaseUrl: string;
    managementSiteBaseUrl?: string;
    previousSiteBaseUrl?: string;
    leaseSeconds: number;
}): Promise<AuthorizedRecipient | undefined> {
    const evidence = await recentRecipientVisits({ db, claimed, history });
    return await db.transaction(async (tx) => {
        const deliveryLock = await tx
            .select({ id: conversationEmailUpdateDeliveryTable.id })
            .from(conversationEmailUpdateDeliveryTable)
            .innerJoin(
                conversationEmailUpdateTable,
                eq(
                    conversationEmailUpdateTable.id,
                    conversationEmailUpdateDeliveryTable.updateId,
                ),
            )
            .where(
                eq(conversationEmailUpdateDeliveryTable.id, claimed.deliveryId),
            )
            .for("update", { of: conversationEmailUpdateDeliveryTable });
        if (deliveryLock.length === 0) return undefined;

        const recipient = (
            await tx
                .select({
                    recipientId: conversationEmailUpdateRecipientTable.id,
                    deliveryId:
                        conversationEmailUpdateRecipientTable.deliveryId,
                    updateId: conversationEmailUpdateDeliveryTable.updateId,
                    to: conversationEmailUpdateRecipientTable.materializedEmailSnapshot,
                    emailCredentialId:
                        conversationEmailUpdateRecipientTable.materializedEmailCredentialId,
                    userId: conversationEmailUpdateRecipientTable.userId,
                    language:
                        conversationEmailUpdateRecipientTable.displayLanguage,
                    kind: conversationEmailUpdateRecipientTable.kind,
                    attemptCount:
                        conversationEmailUpdateRecipientTable.attemptCount,
                    ...messageSnapshotFields,
                    projectId: conversationEmailUpdateTable.projectId,
                    authorizingOrganizationId:
                        conversationEmailUpdateTable.authorizingOrganizationId,
                    cutoff: conversationEmailUpdateDeliveryTable.audienceCutoffAt,
                    participantPreferenceScope:
                        conversationEmailUpdateDeliveryTable.participantPreferenceScope,
                    createdByUserId:
                        conversationEmailUpdateTable.createdByUserId,
                })
                .from(conversationEmailUpdateRecipientTable)
                .innerJoin(
                    conversationEmailUpdateDeliveryTable,
                    eq(
                        conversationEmailUpdateDeliveryTable.id,
                        conversationEmailUpdateRecipientTable.deliveryId,
                    ),
                )
                .innerJoin(
                    conversationEmailUpdateTable,
                    eq(
                        conversationEmailUpdateTable.id,
                        conversationEmailUpdateDeliveryTable.updateId,
                    ),
                )
                .where(
                    and(
                        eq(
                            conversationEmailUpdateRecipientTable.id,
                            claimed.id,
                        ),
                        eq(
                            conversationEmailUpdateRecipientTable.deliveryId,
                            claimed.deliveryId,
                        ),
                        gt(
                            conversationEmailUpdateRecipientTable.leaseExpiresAt,
                            sql<Date>`clock_timestamp()`,
                        ),
                        eq(
                            conversationEmailUpdateRecipientTable.leaseToken,
                            claimed.leaseToken,
                        ),
                        eq(
                            conversationEmailUpdateRecipientTable.status,
                            "claimed",
                        ),
                        inArray(conversationEmailUpdateDeliveryTable.status, [
                            "queued",
                            "sending",
                        ]),
                    ),
                )
                .for("update", { of: conversationEmailUpdateRecipientTable })
        ).at(0);
        if (recipient === undefined) return undefined;
        // Only terminal rows can lose their destination. Fail closed if a
        // claimed row violates the database invariant.
        if (
            recipient.userId === null ||
            recipient.emailCredentialId === null ||
            recipient.to === null ||
            recipient.language === null
        ) {
            throw new Error("Claimed recipient has no destination");
        }
        const participantPreferenceScope = recipient.participantPreferenceScope;

        if (
            await isScopeBlocked({
                db: tx,
                updateId: recipient.updateId,
                projectId: recipient.projectId,
                organizationId: recipient.authorizingOrganizationId,
                facilitatorUserId: recipient.createdByUserId,
            })
        ) {
            await markDeliveryStopping({
                tx,
                deliveryId: recipient.deliveryId,
                reason: "legal_or_abuse_block",
            });
            return undefined;
        }

        const activeAccount = await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(
                and(
                    eq(userTable.id, recipient.userId),
                    eq(userTable.isDeleted, false),
                ),
            )
            .limit(1)
            .for("update");
        if (activeAccount.length === 0) {
            await skipClaimedRecipient({
                tx,
                claimed,
                reason: "account_ineligible",
            });
            return undefined;
        }
        if (recipient.kind === "conversation_owner_copy") {
            const activeOwnerAuthorization =
                await activeOwnerAuthorizationQuery({
                    db: tx,
                    userId: recipient.userId,
                    projectId: recipient.projectId,
                });
            if (activeOwnerAuthorization.length === 0) {
                await skipClaimedRecipient({
                    tx,
                    claimed,
                    reason: "account_ineligible",
                });
                return undefined;
            }
        }
        const validCredential = await tx
            .select({ id: emailTable.id })
            .from(emailTable)
            .where(
                and(
                    eq(emailTable.id, recipient.emailCredentialId),
                    eq(emailTable.userId, recipient.userId),
                    eq(emailTable.email, recipient.to),
                    eq(emailTable.type, "primary"),
                    eq(emailTable.isDeleted, false),
                ),
            )
            .limit(1);
        if (validCredential.length === 0) {
            await skipClaimedRecipient({
                tx,
                claimed,
                reason: "email_credential_changed",
            });
            return undefined;
        }
        const complaint = await tx
            .select({
                id: conversationEmailUpdateUserComplaintSuppressionTable.id,
            })
            .from(conversationEmailUpdateUserComplaintSuppressionTable)
            .where(
                and(
                    eq(
                        conversationEmailUpdateUserComplaintSuppressionTable.userId,
                        recipient.userId,
                    ),
                    isNull(
                        conversationEmailUpdateUserComplaintSuppressionTable.liftedAt,
                    ),
                ),
            )
            .limit(1);
        if (complaint.length > 0) {
            await skipClaimedRecipient({
                tx,
                claimed,
                reason: "user_complaint_suppressed",
            });
            return undefined;
        }
        const emailSuppression = await tx
            .select({ id: conversationEmailUpdateEmailSuppressionTable.id })
            .from(conversationEmailUpdateEmailSuppressionTable)
            .where(
                and(
                    eq(
                        conversationEmailUpdateEmailSuppressionTable.canonicalEmail,
                        recipient.to,
                    ),
                    isNull(
                        conversationEmailUpdateEmailSuppressionTable.liftedAt,
                    ),
                ),
            )
            .limit(1);
        if (emailSuppression.length > 0) {
            await skipClaimedRecipient({
                tx,
                claimed,
                reason: "email_suppressed",
            });
            return undefined;
        }

        let eligibleConversations: DeliveryLinkRow[];
        if (recipient.kind === "participant") {
            const globalPause = await tx
                .select({
                    userId: conversationEmailUpdateUserGlobalSettingTable.userId,
                })
                .from(conversationEmailUpdateUserGlobalSettingTable)
                .where(
                    and(
                        eq(
                            conversationEmailUpdateUserGlobalSettingTable.userId,
                            recipient.userId,
                        ),
                        isNotNull(
                            conversationEmailUpdateUserGlobalSettingTable.pausedAt,
                        ),
                    ),
                )
                .limit(1);
            if (globalPause.length > 0) {
                await skipClaimedRecipient({
                    tx,
                    claimed,
                    reason: "global_pause",
                });
                return undefined;
            }
            const conversationPreference = await tx
                .select({
                    indexed: conversationTable.isIndexed,
                    direct: conversationEmailUpdateUserConversationPreferenceTable.enabled,
                    conversationId:
                        conversationEmailUpdateRecipientConversationTable.conversationId,
                    ...conversationLinkFields,
                })
                .from(conversationEmailUpdateRecipientConversationTable)
                .innerJoin(
                    conversationEmailUpdateConversationTable,
                    and(
                        eq(
                            conversationEmailUpdateConversationTable.updateId,
                            conversationEmailUpdateRecipientConversationTable.updateId,
                        ),
                        eq(
                            conversationEmailUpdateConversationTable.conversationId,
                            conversationEmailUpdateRecipientConversationTable.conversationId,
                        ),
                    ),
                )
                .innerJoin(
                    conversationTable,
                    eq(
                        conversationTable.id,
                        conversationEmailUpdateRecipientConversationTable.conversationId,
                    ),
                )
                .innerJoin(
                    projectTable,
                    eq(
                        projectTable.id,
                        conversationEmailUpdateConversationTable.projectId,
                    ),
                )
                .leftJoin(projectPublicSlugTable, currentProjectAddress)
                .leftJoin(
                    conversationEmailUpdateUserProjectPreferenceTable,
                    and(
                        eq(
                            conversationEmailUpdateUserProjectPreferenceTable.userId,
                            recipient.userId,
                        ),
                        eq(
                            conversationEmailUpdateUserProjectPreferenceTable.projectId,
                            recipient.projectId,
                        ),
                    ),
                )
                .leftJoin(
                    conversationEmailUpdateUserConversationPreferenceTable,
                    and(
                        eq(
                            conversationEmailUpdateUserConversationPreferenceTable.userId,
                            recipient.userId,
                        ),
                        eq(
                            conversationEmailUpdateUserConversationPreferenceTable.conversationId,
                            conversationEmailUpdateRecipientConversationTable.conversationId,
                        ),
                    ),
                )
                .where(
                    and(
                        eq(
                            conversationEmailUpdateRecipientConversationTable.recipientId,
                            recipient.recipientId,
                        ),
                        eq(conversationTable.projectId, recipient.projectId),
                        isNull(conversationTable.deletedAt),
                        isNotNull(conversationTable.currentContentId),
                        eq(conversationTable.isImporting, false),
                        isNull(projectTable.deletedAt),
                        buildConversationEmailPreferenceCondition({
                            preferenceScope: participantPreferenceScope,
                            choiceAtOrBefore: recipient.cutoff,
                        }),
                    ),
                )
                .orderBy(
                    asc(
                        conversationEmailUpdateConversationTable.conversationTitleSnapshot,
                    ),
                    asc(
                        conversationEmailUpdateRecipientConversationTable.conversationId,
                    ),
                );
            if (conversationPreference.length === 0) {
                await skipClaimedRecipient({
                    tx,
                    claimed,
                    reason: "conversation_preference_disabled",
                });
                return undefined;
            }
            const restricted = conversationPreference.filter(
                (c) => (c.listed !== "listed" || !c.indexed) && !c.direct,
            );
            const visits =
                evidence?.userId === recipient.userId
                    ? evidence.visits
                    : new Set<string>();
            const known = await knownActivityIds({
                db: tx,
                userId: recipient.userId,
                ids: restricted
                    .filter((c) => !visits.has(c.slugId))
                    .map((c) => c.conversationId),
            });
            // Keep the full eligible scope for unsubscribe/report authorization.
            // Only the rendered links depend on disclosure evidence.
            eligibleConversations = conversationPreference.map(
                (conversation) => ({
                    ...conversation,
                    includeLink:
                        (conversation.listed === "listed" &&
                            conversation.indexed) ||
                        conversation.direct === true ||
                        visits.has(conversation.slugId) ||
                        known.has(conversation.conversationId),
                }),
            );
            const frequencyCapped = await tx
                .select({ id: conversationEmailUpdateRecipientTable.id })
                .from(conversationEmailUpdateRecipientTable)
                .innerJoin(
                    conversationEmailUpdateDeliveryTable,
                    eq(
                        conversationEmailUpdateDeliveryTable.id,
                        conversationEmailUpdateRecipientTable.deliveryId,
                    ),
                )
                .where(
                    and(
                        eq(
                            conversationEmailUpdateRecipientTable.userId,
                            recipient.userId,
                        ),
                        ne(
                            conversationEmailUpdateRecipientTable.deliveryId,
                            recipient.deliveryId,
                        ),
                        eq(
                            conversationEmailUpdateDeliveryTable.projectId,
                            recipient.projectId,
                        ),
                        inArray(conversationEmailUpdateRecipientTable.status, [
                            "attempting",
                            "provider_accepted",
                            "unknown",
                        ]),
                        gte(
                            sql<Date>`coalesce(${conversationEmailUpdateRecipientTable.providerAcceptedAt}, ${conversationEmailUpdateRecipientTable.unknownAt}, ${conversationEmailUpdateRecipientTable.attemptingAt})`,
                            sql<Date>`now() - interval '24 hours'`,
                        ),
                    ),
                )
                .limit(1);
            if (frequencyCapped.length > 0) {
                await skipClaimedRecipient({
                    tx,
                    claimed,
                    reason: "frequency_capped",
                });
                return undefined;
            }
        } else {
            eligibleConversations = await getUpdateConversationLinks({
                db: tx,
                updateId: recipient.updateId,
                kind: "owner_copy",
                recipientId: recipient.recipientId,
            });
        }

        const attemptNumber = recipient.attemptCount + 1;
        const attemptPublicId = randomUUID();
        const links = resolveDeliveryLinks({
            sites: { siteBaseUrl, managementSiteBaseUrl, previousSiteBaseUrl },
            rows: eligibleConversations,
            branding: parseConversationEmailBranding(recipient),
            templateVersion: recipient.templateVersion,
        });
        if (!links) {
            await skipClaimedRecipient({
                tx,
                claimed,
                reason: "scope_safety_blocked",
            });
            return undefined;
        }
        const actionDetails = createRecipientActions({
            siteBaseUrl: links.origin,
            kind: recipient.kind,
            participantPreferenceScope,
        });
        const authorized: AuthorizedRecipient = {
            recipientId: recipient.recipientId,
            deliveryId: recipient.deliveryId,
            updateId: recipient.updateId,
            attemptPublicId,
            attemptNumber,
            emailCredentialId: recipient.emailCredentialId,
            to: recipient.to,
            subject: recipient.subject,
            bodyHtml: recipient.bodyHtml,
            bodyPlainText: recipient.bodyPlainText,
            projectTitle: recipient.projectTitle,
            branding: links.branding,
            templateVersion: recipient.templateVersion,
            replyToName: recipient.replyToName,
            replyToEmail: recipient.replyToEmail,
            language: recipient.language,
            projectId: recipient.projectId,
            authorizingOrganizationId: recipient.authorizingOrganizationId,
            participantPreferenceScope,
            conversations: links.conversations,
            ...actionDetails,
        };
        if (
            !(await markRecipientAttempting({
                tx,
                claimed,
                authorized,
                leaseSeconds,
            }))
        ) {
            return undefined;
        }
        return authorized;
    });
}

async function markRecipientAttempting({
    tx,
    claimed,
    authorized,
    leaseSeconds,
}: {
    tx: PostgresDatabase;
    claimed: ClaimedRecipient;
    authorized: AuthorizedRecipient;
    leaseSeconds: number;
}): Promise<boolean> {
    const started = await tx
        .update(conversationEmailUpdateRecipientTable)
        .set({
            status: "attempting",
            attemptingAt: currentTimestamp(),
            attemptCount: authorized.attemptNumber,
            nextAttemptAt: null,
            // Locks and disclosure checks may have outlasted the original lease.
            leaseExpiresAt: sql<Date>`clock_timestamp() + ${leaseSeconds} * interval '1 second'`,
            updatedAt: currentTimestamp(),
        })
        .where(
            and(
                eq(conversationEmailUpdateRecipientTable.id, claimed.id),
                eq(
                    conversationEmailUpdateRecipientTable.leaseToken,
                    claimed.leaseToken,
                ),
                eq(conversationEmailUpdateRecipientTable.status, "claimed"),
                eq(
                    conversationEmailUpdateRecipientTable.attemptCount,
                    authorized.attemptNumber - 1,
                ),
                gt(
                    conversationEmailUpdateRecipientTable.leaseExpiresAt,
                    sql<Date>`clock_timestamp()`,
                ),
            ),
        )
        .returning({ id: conversationEmailUpdateRecipientTable.id });
    if (started.length === 0) return false;

    await tx.insert(conversationEmailUpdateDeliveryAttemptTable).values({
        publicId: authorized.attemptPublicId,
        recipientId: authorized.recipientId,
        attemptNumber: authorized.attemptNumber,
        leaseToken: claimed.leaseToken,
        emailCredentialId: authorized.emailCredentialId,
        emailSnapshot: authorized.to,
        outcome: "send_authorized",
        authorizedAt: currentTimestamp(),
    });
    await tx
        .insert(conversationEmailUpdateDeliveryAttemptConversationTable)
        .values(
            authorized.conversations.map((conversation) => ({
                linkIncluded: conversation.includeLink !== false,
                attemptPublicId: authorized.attemptPublicId,
                recipientId: authorized.recipientId,
                conversationId: conversation.conversationId,
            })),
        );
    await tx.insert(conversationEmailUpdateActionTokenTable).values(
        authorized.actionTokens.map((token) => ({
            tokenHash: token.tokenHash,
            action: token.action,
            attemptPublicId: authorized.attemptPublicId,
            expiresAt: sql<Date>`now() + ${token.expiresInDays} * interval '1 day'`,
        })),
    );
    return true;
}

async function skipClaimedRecipient({
    tx,
    claimed,
    reason,
}: {
    tx: PostgresDatabase;
    claimed: ClaimedRecipient;
    reason:
        | "account_ineligible"
        | "email_suppressed"
        | "email_credential_changed"
        | "frequency_capped"
        | "global_pause"
        | "project_preference_disabled"
        | "conversation_preference_disabled"
        | "scope_safety_blocked"
        | "user_complaint_suppressed";
}): Promise<void> {
    await tx
        .update(conversationEmailUpdateRecipientTable)
        .set({
            status: "skipped",
            skipReason: reason,
            nextAttemptAt: null,
            failureCode: null,
            failureDetails: null,
            skippedAt: currentTimestamp(),
            leaseOwner: null,
            leaseToken: null,
            leaseExpiresAt: null,
            updatedAt: currentTimestamp(),
        })
        .where(
            and(
                eq(conversationEmailUpdateRecipientTable.id, claimed.id),
                eq(
                    conversationEmailUpdateRecipientTable.leaseToken,
                    claimed.leaseToken,
                ),
                eq(conversationEmailUpdateRecipientTable.status, "claimed"),
            ),
        );
}

export function acceptedRecipientValues(providerAcceptedAt: Date | SQL<Date>) {
    return {
        status: "provider_accepted",
        providerAcceptedAt,
        nextAttemptAt: null,
        skipReason: null,
        failureCode: null,
        failureDetails: null,
        skippedAt: null,
        permanentFailedAt: null,
        unknownAt: null,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        updatedAt: currentTimestamp(),
    } satisfies PgUpdateSetSource<typeof conversationEmailUpdateRecipientTable>;
}

export async function finalizeRecipientSend({
    db,
    claimed,
    authorized,
    result,
}: {
    db: PostgresDatabase;
    claimed: ClaimedRecipient;
    authorized: AuthorizedRecipient;
    result: ProviderResult;
}): Promise<void> {
    await db.transaction(async (tx) => {
        const attempt = (
            await tx
                .select({
                    id: conversationEmailUpdateDeliveryAttemptTable.id,
                    outcome:
                        conversationEmailUpdateDeliveryAttemptTable.outcome,
                    providerMessageId:
                        conversationEmailUpdateDeliveryAttemptTable.providerMessageId,
                })
                .from(conversationEmailUpdateDeliveryAttemptTable)
                .where(
                    and(
                        eq(
                            conversationEmailUpdateDeliveryAttemptTable.publicId,
                            authorized.attemptPublicId,
                        ),
                        eq(
                            conversationEmailUpdateDeliveryAttemptTable.recipientId,
                            claimed.id,
                        ),
                        eq(
                            conversationEmailUpdateDeliveryAttemptTable.attemptNumber,
                            authorized.attemptNumber,
                        ),
                        eq(
                            conversationEmailUpdateDeliveryAttemptTable.leaseToken,
                            claimed.leaseToken,
                        ),
                    ),
                )
                .limit(1)
                .for("update")
        ).at(0);
        if (attempt === undefined) return;

        const recipient = (
            await tx
                .select({
                    status: conversationEmailUpdateRecipientTable.status,
                    leaseToken:
                        conversationEmailUpdateRecipientTable.leaseToken,
                })
                .from(conversationEmailUpdateRecipientTable)
                .where(eq(conversationEmailUpdateRecipientTable.id, claimed.id))
                .limit(1)
                .for("update")
        ).at(0);
        if (recipient === undefined) return;

        const decision = decideSendFinalization({
            attemptOutcome: attempt.outcome,
            attemptProviderMessageId: attempt.providerMessageId,
            recipientStatus: recipient.status,
            failureFenced:
                recipient.status === "attempting" &&
                recipient.leaseToken === claimed.leaseToken,
            result,
            attemptNumber: authorized.attemptNumber,
        });
        if (decision.kind === "provider_accepted") {
            if (decision.updateAttempt) {
                await tx
                    .update(conversationEmailUpdateDeliveryAttemptTable)
                    .set({
                        outcome: "provider_accepted",
                        providerMessageId: decision.messageId,
                        errorCategory: null,
                        errorCode: null,
                        errorDetails: null,
                        finishedAt: currentTimestamp(),
                    })
                    .where(
                        eq(
                            conversationEmailUpdateDeliveryAttemptTable.id,
                            attempt.id,
                        ),
                    );
            }
            await tx
                .update(conversationEmailUpdateRecipientTable)
                .set(acceptedRecipientValues(currentTimestamp()))
                .where(
                    and(
                        eq(
                            conversationEmailUpdateRecipientTable.id,
                            claimed.id,
                        ),
                        ne(
                            conversationEmailUpdateRecipientTable.status,
                            "provider_accepted",
                        ),
                    ),
                );
            return;
        }
        if (decision.kind === "no_change") return;

        await finalizeFailedAttempt({ tx, attemptId: attempt.id, decision });
        if (!decision.updateRecipient) return;
        const timing =
            decision.kind === "retry_wait"
                ? {
                      nextAttemptAt: sql<Date>`now() + ${decision.delayMs} * interval '1 millisecond'`,
                  }
                : decision.kind === "unknown"
                  ? { unknownAt: currentTimestamp() }
                  : { permanentFailedAt: currentTimestamp() };
        await tx
            .update(conversationEmailUpdateRecipientTable)
            .set({
                status: decision.kind,
                ...timing,
                failureCode: decision.code,
                failureDetails: decision.details,
                leaseOwner: null,
                leaseToken: null,
                leaseExpiresAt: null,
                updatedAt: currentTimestamp(),
            })
            .where(recipientAttemptFence({ claimed }));
    });
}

async function finalizeFailedAttempt({
    tx,
    attemptId,
    decision,
}: {
    tx: PostgresDatabase;
    attemptId: bigint;
    decision: Extract<
        ReturnType<typeof decideSendFinalization>,
        { kind: "retry_wait" | "permanent_failed" | "unknown" }
    >;
}): Promise<void> {
    const errorCategory =
        decision.attemptOutcome === "retryable_rejected"
            ? "retryable"
            : decision.attemptOutcome === "permanent_rejected"
              ? "permanent"
              : "ambiguous";
    await tx
        .update(conversationEmailUpdateDeliveryAttemptTable)
        .set({
            outcome: decision.attemptOutcome,
            providerMessageId: null,
            errorCategory,
            errorCode: decision.code,
            errorDetails: decision.details,
            finishedAt: currentTimestamp(),
        })
        .where(eq(conversationEmailUpdateDeliveryAttemptTable.id, attemptId));
}

function recipientAttemptFence({ claimed }: { claimed: ClaimedRecipient }) {
    return and(
        eq(conversationEmailUpdateRecipientTable.id, claimed.id),
        eq(
            conversationEmailUpdateRecipientTable.leaseToken,
            claimed.leaseToken,
        ),
        eq(conversationEmailUpdateRecipientTable.status, "attempting"),
    );
}

export async function aggregateDeliveryStates({
    db,
    conversationId,
    deliveryIds,
}: {
    db: PostgresDatabase;
    conversationId?: number;
    deliveryIds?: readonly number[];
}): Promise<void> {
    if (deliveryIds?.length === 0) return;
    const deliveries = await db
        .select({ id: conversationEmailUpdateDeliveryTable.id })
        .from(conversationEmailUpdateDeliveryTable)
        .where(
            and(
                inArray(conversationEmailUpdateDeliveryTable.status, [
                    "sending",
                    "stopping",
                ]),
                updateIsExclusiveToConversation({
                    db,
                    updateId: conversationEmailUpdateDeliveryTable.updateId,
                    conversationId,
                }),
                deliveryIds === undefined
                    ? undefined
                    : inArray(
                          conversationEmailUpdateDeliveryTable.id,
                          deliveryIds,
                      ),
            ),
        )
        .orderBy(asc(conversationEmailUpdateDeliveryTable.id));
    for (const delivery of deliveries) {
        await db.transaction(async (tx) => {
            await aggregateDeliveryStateInTransaction({
                tx,
                deliveryId: delivery.id,
            });
        });
    }
}

export async function aggregateDeliveryStateInTransaction({
    tx,
    deliveryId,
}: {
    tx: PostgresDatabase;
    deliveryId: number;
}): Promise<void> {
    const delivery = (
        await tx
            .select({
                status: conversationEmailUpdateDeliveryTable.status,
            })
            .from(conversationEmailUpdateDeliveryTable)
            .where(eq(conversationEmailUpdateDeliveryTable.id, deliveryId))
            .for("update")
    ).at(0);
    if (delivery === undefined) return;
    if (delivery.status !== "sending" && delivery.status !== "stopping") return;
    const groups = await tx
        .select({
            kind: conversationEmailUpdateRecipientTable.kind,
            status: conversationEmailUpdateRecipientTable.status,
            count: count(),
        })
        .from(conversationEmailUpdateRecipientTable)
        .where(eq(conversationEmailUpdateRecipientTable.deliveryId, deliveryId))
        .groupBy(
            conversationEmailUpdateRecipientTable.kind,
            conversationEmailUpdateRecipientTable.status,
        );
    const groupedCount = ({
        kind,
        statuses,
    }: {
        kind: "participant" | "conversation_owner_copy" | undefined;
        statuses: ReadonlySet<
            (typeof conversationEmailUpdateRecipientTable.$inferSelect)["status"]
        >;
    }): number =>
        groups.reduce(
            (total, group) =>
                total +
                (statuses.has(group.status) &&
                (kind === undefined || group.kind === kind)
                    ? group.count
                    : 0),
            0,
        );
    const ownerOutstanding = groups.reduce(
        (total, group) =>
            total +
            (group.kind === "conversation_owner_copy" &&
            group.status !== "provider_accepted"
                ? group.count
                : 0),
        0,
    );
    const ownerFailed = groupedCount({
        kind: "conversation_owner_copy",
        statuses: new Set(["skipped", "permanent_failed", "unknown"]),
    });
    const participantOutstanding = groupedCount({
        kind: "participant",
        statuses: new Set(["pending", "claimed", "attempting", "retry_wait"]),
    });
    const participantAccepted = groupedCount({
        kind: "participant",
        statuses: new Set(["provider_accepted"]),
    });
    const participantFailed = groupedCount({
        kind: "participant",
        statuses: new Set(["permanent_failed", "unknown"]),
    });
    const inFlight = groupedCount({
        kind: undefined,
        statuses: new Set(["claimed", "attempting"]),
    });

    if (delivery.status === "stopping" && inFlight === 0) {
        await tx
            .update(conversationEmailUpdateDeliveryTable)
            .set({
                status: "stopped",
                materializationCursorUserId: null,
                completedAt: currentTimestamp(),
                updatedAt: currentTimestamp(),
            })
            .where(
                and(
                    eq(conversationEmailUpdateDeliveryTable.id, deliveryId),
                    eq(conversationEmailUpdateDeliveryTable.status, "stopping"),
                ),
            );
        return;
    }
    if (delivery.status === "stopping") return;
    const ownerGate = decideOwnerGate({
        ownerOutstanding,
        ownerFailed,
    });
    if (ownerGate.kind === "fail") {
        await tx
            .update(conversationEmailUpdateDeliveryTable)
            .set({
                status: "failed",
                materializationCursorUserId: null,
                failureReason: "required_owner_copy_not_accepted",
                failedAt: currentTimestamp(),
                completedAt: null,
                updatedAt: currentTimestamp(),
            })
            .where(
                and(
                    eq(conversationEmailUpdateDeliveryTable.id, deliveryId),
                    eq(conversationEmailUpdateDeliveryTable.status, "sending"),
                ),
            );
        return;
    }
    if (ownerGate.kind === "wait") return;
    if (participantOutstanding > 0) return;
    const terminalStatus = decideTerminalDeliveryStatus({
        participantAccepted,
        participantFailed,
    });
    await tx
        .update(conversationEmailUpdateDeliveryTable)
        .set({
            status: terminalStatus,
            materializationCursorUserId: null,
            failureReason:
                terminalStatus === "failed"
                    ? "no_participant_provider_accepted"
                    : null,
            completedAt:
                terminalStatus === "failed" ? null : currentTimestamp(),
            failedAt: terminalStatus === "failed" ? currentTimestamp() : null,
            updatedAt: currentTimestamp(),
        })
        .where(
            and(
                eq(conversationEmailUpdateDeliveryTable.id, deliveryId),
                eq(conversationEmailUpdateDeliveryTable.status, "sending"),
            ),
        );
}
