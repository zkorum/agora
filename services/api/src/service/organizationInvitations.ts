import { recordPersonalEvent } from "./inboxEvents.js";
import { httpErrors } from "@fastify/sensible";
import {
    and,
    asc,
    desc,
    eq,
    gt,
    isNull,
    lte,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { OrganizationRole } from "@/shared/organizationAccess.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { normalizeEmail, zodEmail } from "@/shared/types/zod-email.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    emailTable,
    organizationInvitationTable as invitation,
    organizationMembershipTable as membership,
    organizationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { activeManagementAccount } from "./authUtil.js";
import {
    organizationsWithCapability,
    requireOrganizationCapability,
} from "./organizationAuthorization.js";
import type { OrganizationInvitationEmailCheck } from "@/shared/types/organization-roster.js";
import { closedInvitationDelivery } from "./organizationInvitationEmail.js";
import { invitationReference } from "./invitationReference.js";
import { localizedOrganizations } from "./explore/organizations.js";
import { rateLimitError } from "./rateLimitError.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
}
type OrganizationReference =
    | { organizationSlug: string; organizationSlugId?: never }
    | { organizationSlug?: never; organizationSlugId: string };
type OrganizationScope = AccountScope & OrganizationReference;

/** Match the account → organization lock order used by membership changes.
 * The account lock fences a concurrent demotion before the capability check;
 * the organization lock serializes issuance against its daily budget. */
async function administerOrganizationInvitations<T>({
    db,
    userId,
    organizationSlug,
    organizationSlugId,
    operation,
}: OrganizationScope & {
    operation: (scope: {
        tx: PostgresTransaction;
        organizationId: number;
    }) => Promise<T>;
}): Promise<T> {
    return getPrimaryDatabase(db).transaction(async (tx) => {
        const account = await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(and(eq(userTable.id, userId), activeManagementAccount()))
            .for("update");
        if (!account.length)
            throw httpErrors.forbidden("Missing organization capability");
        const org = (
            await organizationsWithCapability({
                db: tx,
                userId,
                organizationSlug,
                organizationSlugId,
                capability: "organization_manage_members",
            }).for("update", { of: organizationTable })
        ).at(0);
        if (!org) throw httpErrors.forbidden("Missing organization capability");
        return operation({ tx, organizationId: org.id });
    });
}

// Evaluate the deadline on the database clock, including after any lock wait.
const wallTime = sql`clock_timestamp()`;
const currentInvitation = and(
    isNull(invitation.invitingOwnershipId),
    eq(invitation.status, "pending"),
    gt(invitation.expiresAt, wallTime),
);
const dailyInvitationLimit = 50;

export async function requireInvitationBudget({
    tx,
    organizationId,
    userId,
}: {
    tx: PostgresTransaction;
    organizationId: number;
    userId: string;
}) {
    const cutoff = sql`statement_timestamp() - interval '24 hours'`;
    const exhaustedBudget = (scope: SQL) =>
        tx
            .select({
                retryAfterSeconds: sql<number>`extract(epoch from
                    ${invitation.createdAt} - (${cutoff}))`
                    .mapWith(Number)
                    .as("retry_after_seconds"),
            })
            .from(invitation)
            .where(and(scope, gt(invitation.createdAt, cutoff)))
            .orderBy(desc(invitation.createdAt))
            .offset(dailyInvitationLimit - 1)
            .limit(1);
    const blocked = await exhaustedBudget(
        eq(invitation.organizationId, organizationId),
    ).unionAll(exhaustedBudget(eq(invitation.createdByUserId, userId)));
    if (blocked.length)
        throw rateLimitError({
            retryAfterSeconds: Math.max(
                ...blocked.map((row) => row.retryAfterSeconds),
            ),
            message: "Organization invitation limit reached",
        });
}

export async function checkOrganizationInvitationEmail({
    db,
    userId,
    organizationSlugId,
    email,
    checkDeliverability,
}: AccountScope & {
    organizationSlugId: string;
    email: string;
    checkDeliverability?: (
        address: string,
    ) => Promise<OrganizationInvitationEmailCheck>;
}): Promise<OrganizationInvitationEmailCheck> {
    await requireOrganizationCapability({
        db,
        userId,
        organizationSlugId,
        capability: "organization_manage_members",
    });
    return (await checkDeliverability?.(email)) ?? { status: "allowed" };
}

/** Reading a notification or opening an email never resolves the invitation. */
export async function listRecipientOrganizationInvitations({
    db,
    userId,
    invitationId,
    displayLanguage = "en",
}: AccountScope & {
    invitationId?: string;
    displayLanguage?: SupportedDisplayLanguageCodes;
}) {
    const primary = getPrimaryDatabase(db);
    const org = localizedOrganizations({
        db: primary,
        displayLanguage,
        listedOnly: false,
    });
    const rows = await primary
        .select({
            invitationId: invitation.id,
            invitationSlugId: invitation.slugId,
            organizationName: org.displayName,
            email: emailTable.email,
            role: invitation.role,
            createdAt: invitation.createdAt,
            expiresAt: invitation.expiresAt,
        })
        .from(invitation)
        .innerJoin(org, eq(org.id, invitation.organizationId))
        .innerJoin(emailTable, eq(emailTable.email, invitation.recipientEmail))
        .innerJoin(userTable, eq(userTable.id, emailTable.userId))
        .where(
            and(
                eq(userTable.id, userId),
                activeManagementAccount(),
                eq(emailTable.isDeleted, false),
                currentInvitation,
                invitationId === undefined
                    ? undefined
                    : invitationReference({
                          table: invitation,
                          reference: invitationId,
                      }),
            ),
        )
        .orderBy(desc(invitation.createdAt), asc(invitation.id));
    return rows.flatMap(({ role, ...row }) => (role ? [{ ...row, role }] : []));
}

export async function getOrganizationInvitationReview(
    scope: AccountScope & {
        invitationId: string;
        displayLanguage: SupportedDisplayLanguageCodes;
    },
) {
    const pending = (await listRecipientOrganizationInvitations(scope)).at(0);
    if (pending) return { status: "pending", ...pending } as const;
    // A replay after a lost acceptance response can still open the organization.
    // A removed membership, wrong account or retired organization reveals nothing.
    const accepted = await acceptedOrganization(scope);
    return accepted
        ? ({ status: "accepted", ...accepted } as const)
        : ({ status: "unavailable" } as const);
}

async function acceptedOrganization(
    scope: AccountScope & { invitationId: string },
) {
    return (
        await getPrimaryDatabase(scope.db)
            .select({
                organizationSlug: organizationTable.slug,
                organizationSlugId: organizationTable.slugId,
                invitationSlugId: invitation.slugId,
            })
            .from(invitation)
            .innerJoin(
                membership,
                and(
                    eq(membership.id, invitation.acceptedMembershipId),
                    eq(membership.organizationId, invitation.organizationId),
                ),
            )
            .innerJoin(
                organizationTable,
                eq(organizationTable.id, membership.organizationId),
            )
            .innerJoin(userTable, eq(userTable.id, membership.userId))
            .where(
                and(
                    invitationReference({
                        table: invitation,
                        reference: scope.invitationId,
                    }),
                    eq(userTable.id, scope.userId),
                    activeManagementAccount(),
                    isNull(membership.deletedAt),
                    isNull(organizationTable.deletedAt),
                ),
            )
    ).at(0);
}

export async function listPendingOrganizationInvitations({
    db,
    userId,
    organizationSlug,
    organizationSlugId,
}: OrganizationScope) {
    const primary = getPrimaryDatabase(db);
    const managed = organizationsWithCapability({
        db: primary,
        userId,
        organizationSlug,
        organizationSlugId,
        capability: "organization_manage_members",
    }).as("managed");
    // A left join distinguishes an authorized empty list from missing access,
    // and checks access in the same snapshot as the private delivery addresses.
    const rows = await primary
        .select({
            organizationSlug: managed.slug,
            organizationName: managed.name,
            offer: {
                invitationId: invitation.id,
                invitationSlugId: invitation.slugId,
                role: invitation.role,
                expiresAt: invitation.expiresAt,
                email: invitation.recipientEmail,
            },
        })
        .from(managed)
        .leftJoin(
            invitation,
            and(eq(invitation.organizationId, managed.id), currentInvitation),
        )
        .orderBy(asc(invitation.createdAt), asc(invitation.id));
    if (!rows.length)
        throw httpErrors.forbidden("Missing organization capability");
    return rows.flatMap(({ organizationSlug, organizationName, offer }) =>
        offer?.email && offer.role
            ? [
                  {
                      ...offer,
                      role: offer.role,
                      email: offer.email,
                      organizationSlug,
                      organizationName,
                  },
              ]
            : [],
    );
}

export async function createOrganizationInvitation({
    email,
    role,
    ...scope
}: OrganizationScope & {
    email: string;
    role: OrganizationRole;
}) {
    const recipientEmail = zodEmail.parse(normalizeEmail(email));
    return administerOrganizationInvitations({
        ...scope,
        operation: async ({ tx, organizationId }) => {
            const pending = (
                await tx
                    .select({
                        invitationId: invitation.id,
                        invitationSlugId: invitation.slugId,
                        role: invitation.role,
                        expiresAt: invitation.expiresAt,
                        actionable: gt(invitation.expiresAt, wallTime).mapWith(
                            Boolean,
                        ),
                    })
                    .from(invitation)
                    .where(
                        and(
                            eq(invitation.organizationId, organizationId),
                            isNull(invitation.invitingOwnershipId),
                            eq(invitation.recipientEmail, recipientEmail),
                            eq(invitation.status, "pending"),
                        ),
                    )
                    .for("update")
            ).at(0);
            if (pending?.actionable) {
                if (pending.role !== role)
                    throw httpErrors.conflict(
                        "Cancel the pending invitation before changing its role",
                    );
                return {
                    invitationId: pending.invitationId,
                    invitationSlugId: pending.invitationSlugId,
                    expiresAt: pending.expiresAt,
                    email: recipientEmail,
                    role,
                    created: false,
                };
            }
            if (pending) {
                await tx
                    .update(invitation)
                    .set({ status: "expired", ...closedInvitationDelivery })
                    .where(eq(invitation.id, pending.invitationId));
            }
            await requireInvitationBudget({
                tx,
                organizationId,
                userId: scope.userId,
            });
            const created = (
                await tx
                    .insert(invitation)
                    .values({
                        organizationId,
                        createdByUserId: scope.userId,
                        role,
                        recipientEmail,
                        expiresAt: sql`clock_timestamp() + interval '7 days'`,
                    })
                    .returning({
                        invitationId: invitation.id,
                        invitationSlugId: invitation.slugId,
                        expiresAt: invitation.expiresAt,
                    })
            ).at(0);
            if (!created) throw new Error("Missing inserted invitation");
            return { ...created, email: recipientEmail, role, created: true };
        },
    });
}

export async function revokeOrganizationInvitation({
    invitationId,
    ...scope
}: OrganizationScope & { invitationId: string }) {
    return administerOrganizationInvitations({
        ...scope,
        operation: async (locked) =>
            revokePendingInvitation({ ...locked, invitationId }),
    });
}

async function revokePendingInvitation({
    tx,
    organizationId,
    invitationId,
}: {
    tx: PostgresTransaction;
    organizationId: number;
    invitationId: string;
}) {
    const revoked = await tx
        .update(invitation)
        .set({ status: "revoked", ...closedInvitationDelivery })
        .where(
            and(
                eq(invitation.organizationId, organizationId),
                invitationReference({
                    table: invitation,
                    reference: invitationId,
                }),
                currentInvitation,
            ),
        );
    return revoked.count !== 0;
}

export async function resolveOrganizationInvitationStatus({
    invitationSlugId,
    action,
    ...scope
}: OrganizationScope & {
    invitationSlugId: string;
    action: "status" | "revoke";
}) {
    return administerOrganizationInvitations({
        ...scope,
        operation: async ({ tx, organizationId }) => {
            if (
                action === "revoke" &&
                (await revokePendingInvitation({
                    tx,
                    organizationId,
                    invitationId: invitationSlugId,
                }))
            )
                return { status: "revoked" } as const;
            // A missing pending row alone cannot distinguish acceptance from revocation.
            const offers = await tx
                .select({
                    status: invitation.status,
                    elapsed: lte(invitation.expiresAt, wallTime).mapWith(
                        Boolean,
                    ),
                })
                .from(invitation)
                .where(
                    and(
                        eq(invitation.organizationId, organizationId),
                        eq(invitation.slugId, invitationSlugId),
                        isNull(invitation.invitingOwnershipId),
                    ),
                );
            const offer = offers.at(0);
            if (!offer) return { status: "unavailable" } as const;
            if (offer.status === "pending" && offer.elapsed)
                return { status: "expired" } as const;
            return { status: offer.status };
        },
    });
}

export async function respondToOrganizationInvitation({
    db,
    userId,
    invitationId,
    decision,
}: AccountScope & { invitationId: string; decision: "accept" | "decline" }) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const accounts = await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(and(eq(userTable.id, userId), activeManagementAccount()))
            .for("update");
        if (!accounts.length)
            throw httpErrors.notFound("Invitation unavailable");
        const org = (
            await tx
                .select({
                    id: organizationTable.id,
                    slug: organizationTable.slug,
                })
                .from(organizationTable)
                .innerJoin(
                    invitation,
                    eq(invitation.organizationId, organizationTable.id),
                )
                .innerJoin(
                    emailTable,
                    eq(emailTable.email, invitation.recipientEmail),
                )
                .where(
                    and(
                        invitationReference({
                            table: invitation,
                            reference: invitationId,
                        }),
                        currentInvitation,
                        eq(emailTable.userId, userId),
                        eq(emailTable.isDeleted, false),
                        isNull(organizationTable.deletedAt),
                    ),
                )
                .for("update", { of: organizationTable })
        ).at(0);
        if (!org) {
            if (decision === "accept") {
                const previous = await acceptedOrganization({
                    db: tx,
                    userId,
                    invitationId,
                });
                if (previous)
                    return { organizationSlug: previous.organizationSlug };
            }
            throw httpErrors.notFound("Invitation unavailable");
        }
        const offer = (
            await tx
                .select({
                    role: invitation.role,
                    emailId: emailTable.id,
                    inviter: invitation.createdByUserId,
                    id: invitation.id,
                })
                .from(invitation)
                .innerJoin(
                    emailTable,
                    eq(emailTable.email, invitation.recipientEmail),
                )
                .where(
                    and(
                        invitationReference({
                            table: invitation,
                            reference: invitationId,
                        }),
                        currentInvitation,
                        eq(emailTable.userId, userId),
                        eq(emailTable.isDeleted, false),
                    ),
                )
                .for("update")
        ).at(0);
        if (!offer?.role) throw httpErrors.notFound("Invitation unavailable");
        let resolution:
            | { status: "declined" }
            | {
                  status: "accepted";
                  acceptedMembershipId: number;
                  acceptedEmailId: number;
              } = { status: "declined" };
        if (decision === "accept") {
            // An intervening direct assignment must never be overwritten by an old offer.
            const added = (
                await tx
                    .insert(membership)
                    .values({
                        userId,
                        organizationId: org.id,
                        role: offer.role,
                    })
                    .onConflictDoNothing()
                    .returning({ id: membership.id })
            ).at(0);
            if (!added)
                throw httpErrors.conflict(
                    "Already a member of this organization",
                );
            resolution = {
                status: "accepted",
                acceptedMembershipId: added.id,
                acceptedEmailId: offer.emailId,
            };
        }
        // A wait for a credential or membership lock can cross the deadline.
        // Roll back the membership too if the offer is no longer actionable.
        const resolved = await tx
            .update(invitation)
            .set({ ...resolution, ...closedInvitationDelivery })
            .where(
                and(
                    invitationReference({
                        table: invitation,
                        reference: invitationId,
                    }),
                    currentInvitation,
                ),
            );
        if (!resolved.count)
            throw httpErrors.notFound("Invitation unavailable");
        if (offer.inviter)
            await recordPersonalEvent({
                tx,
                actorId: userId,
                entry: {
                    userId: offer.inviter,
                    organizationId: org.id,
                    kind:
                        decision === "accept"
                            ? "invitation_accepted"
                            : "invitation_declined",
                    sourceKey: `membership:${offer.id}`,
                },
            });
        return { organizationSlug: org.slug };
    });
}

export async function requestOrganizationInvitationResend({
    invitationId,
    ...scope
}: OrganizationScope & { invitationId: string }) {
    return administerOrganizationInvitations({
        ...scope,
        operation: async ({ tx, organizationId }) => {
            const queued = await tx
                .update(invitation)
                .set({ nextDeliveryAt: wallTime })
                .where(
                    and(
                        invitationReference({
                            table: invitation,
                            reference: invitationId,
                        }),
                        eq(invitation.organizationId, organizationId),
                        currentInvitation,
                        isNull(invitation.nextDeliveryAt),
                        lte(
                            invitation.lastSentAt,
                            sql`clock_timestamp() - interval '1 hour'`,
                        ),
                    ),
                );
            return queued.count !== 0;
        },
    });
}

export async function expireOrganizationInvitations({
    db,
}: {
    db: PostgresJsDatabase;
}) {
    const primary = getPrimaryDatabase(db);
    // Keep maintenance bounded and leave invitations in use by another
    // transaction for a later pass. Elapsed offers cannot be accepted meanwhile.
    const due = primary.$with("due").as(
        primary
            .select({ id: invitation.id })
            .from(invitation)
            .where(
                and(
                    eq(invitation.status, "pending"),
                    lte(invitation.expiresAt, sql`statement_timestamp()`),
                ),
            )
            .orderBy(invitation.expiresAt, invitation.id)
            .limit(500)
            .for("update", { skipLocked: true }),
    );
    const expired = await primary
        .with(due)
        .update(invitation)
        .set({ status: "expired", ...closedInvitationDelivery })
        .from(due)
        .where(eq(invitation.id, due.id));
    return expired.count;
}
