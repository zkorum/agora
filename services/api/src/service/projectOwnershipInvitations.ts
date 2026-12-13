import { httpErrors } from "@fastify/sensible";
import {
    and,
    asc,
    desc,
    eq,
    exists,
    gt,
    ilike,
    inArray,
    isNotNull,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import {
    organizationHandleTable,
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    projectOwnershipInvitationTable as invitation,
    projectContentTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { literalSearch } from "./explore/directory.js";
import { localizedOrganizations } from "./explore/organizations.js";
import { invitationReference } from "./invitationReference.js";
import { resolveManagementProject } from "./managementLinks.js";
import { organizationsWithCapability } from "./organizationAuthorization.js";
import {
    lockListedProjectOrganizations,
    withProjectOwnershipTransaction,
    type ProjectOwnershipDatabase,
} from "./projectOwnership.js";
import { readManagedProjectPresentation } from "./projectPage.js";

interface AccountScope<Database> {
    db: Database;
    userId: string;
}
interface InvitingScope<Database> extends AccountScope<Database> {
    projectId: number;
    invitingOrganizationId: number;
}

// The deadline keeps advancing during lock waits; issuance uses one instant for both dates.
const wallTime = sql`clock_timestamp()`;
const issuedAt = sql`statement_timestamp()`;
const currentOffer = and(
    eq(invitation.status, "pending"),
    gt(invitation.expiresAt, wallTime),
);
const eligibleProject = and(
    isNull(projectTable.deletedAt),
    isNull(projectTable.autoProvisionedForOrganizationId),
);
const invitingOrganization = alias(organizationTable, "inviting_organization");
const targetOrganization = alias(organizationTable, "target_organization");

function offerSourceOwnsProject(db: ReplicaDatabase) {
    const sourceOwnership = alias(ownership, "source_ownership");
    const source = alias(organizationTable, "source_organization");
    return exists(
        db
            .select({ id: sourceOwnership.id })
            .from(sourceOwnership)
            .innerJoin(source, eq(source.id, sourceOwnership.organizationId))
            .where(
                and(
                    eq(sourceOwnership.projectId, invitation.projectId),
                    eq(
                        sourceOwnership.organizationId,
                        invitation.invitingOrganizationId,
                    ),
                    isNull(sourceOwnership.deletedAt),
                    isNull(source.deletedAt),
                ),
            ),
    );
}

function administeredOrganizations({
    db,
    userId,
}: AccountScope<PostgresJsDatabase>) {
    return organizationsWithCapability({
        db,
        userId,
        capability: "project_manage_owner_organizations",
    }).as("administered_organization");
}

function invitingOwner(scope: InvitingScope<PostgresJsDatabase>) {
    const admin = administeredOrganizations(scope);
    return getPrimaryDatabase(scope.db)
        .select({ id: projectTable.id })
        .from(projectTable)
        .innerJoin(ownership, eq(ownership.projectId, projectTable.id))
        .innerJoin(admin, eq(admin.id, ownership.organizationId))
        .where(
            and(
                eq(projectTable.id, scope.projectId),
                eligibleProject,
                eq(admin.id, scope.invitingOrganizationId),
                isNull(ownership.deletedAt),
            ),
        );
}

async function requireInvitingOwner(
    scope: InvitingScope<PostgresJsDatabase>,
): Promise<void> {
    if (!(await invitingOwner(scope).limit(1)).length)
        throw httpErrors.forbidden("Project ownership administration required");
}

export async function searchProjectOwnershipTargets({
    db,
    userId,
    projectId,
    invitingOrganizationId,
    displayLanguage,
    query,
    searchHandles = false,
}: InvitingScope<PostgresJsDatabase> & {
    displayLanguage: SupportedDisplayLanguageCodes;
    query: string;
    searchHandles?: boolean;
}) {
    const primary = getPrimaryDatabase(db);
    const scope = { db: primary, userId, projectId, invitingOrganizationId };
    const search = query.trim();
    const slug = search.replace(/^@/, "").toLowerCase();
    const org = localizedOrganizations({
        db: primary,
        displayLanguage,
        listedOnly: false,
    });
    const handle = organizationHandleTable;
    const searchableAddress = searchHandles ? handle.handle : org.slug;
    const admin = administeredOrganizations(scope);
    const rows = await primary
        .select({
            organizationId: org.id,
            organizationSlug: org.slug,
            organizationSlugId: org.slugId,
            organizationHandle: handle.handle,
            displayName: org.displayName,
            websiteUrl: org.websiteUrl,
            canAddDirectly: isNotNull(admin.id).mapWith(Boolean),
            alreadyOwner: isNotNull(ownership.id).mapWith(Boolean),
            invitationPending: isNotNull(invitation.id).mapWith(Boolean),
        })
        .from(org)
        .leftJoin(
            handle,
            and(eq(handle.organizationId, org.id), eq(handle.isCurrent, true)),
        )
        .leftJoin(admin, eq(admin.id, org.id))
        .leftJoin(
            ownership,
            and(
                eq(ownership.projectId, projectId),
                eq(ownership.organizationId, org.id),
                isNull(ownership.deletedAt),
            ),
        )
        .leftJoin(
            invitation,
            and(
                eq(invitation.projectId, projectId),
                eq(invitation.targetOrganizationId, org.id),
                isNull(ownership.id),
                currentOffer,
                offerSourceOwnsProject(primary),
            ),
        )
        .where(
            and(
                exists(invitingOwner(scope)),
                search === ""
                    ? undefined
                    : or(
                          search.startsWith("@")
                              ? undefined
                              : ilike(org.displayName, literalSearch(search)),
                          ilike(searchableAddress, literalSearch(slug)),
                      ),
            ),
        )
        .orderBy(
            desc(sql`coalesce(${eq(searchableAddress, slug)}, false)`),
            asc(org.displayName),
            asc(searchableAddress),
            asc(org.slugId),
        )
        .limit(30);
    return rows.map(({ websiteUrl, ...row }) => ({
        ...row,
        websiteUrl: optionalHttpsUrl(websiteUrl),
    }));
}

async function lockActor({ db, userId }: AccountScope<PostgresTransaction>) {
    // Membership changes take the account lock before organization locks.
    const rows = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(and(eq(userTable.id, userId), eq(userTable.isDeleted, false)))
        .for("update");
    if (rows.length === 0)
        throw httpErrors.forbidden("Active account required");
}

async function lockProject({
    db,
    projectId,
    organizationIds,
}: {
    db: PostgresTransaction;
    projectId: number;
    organizationIds: readonly number[];
}) {
    // The governance triggers write these parents when ownership changes. Under
    // SERIALIZABLE, a change since the authorization read forces a fresh transaction.
    const organizationsActive = await lockListedProjectOrganizations({
        db,
        projectId,
        organizationIds,
        requireListed: false,
    });
    const projects = await db
        .select({ slug: projectTable.slug })
        .from(projectTable)
        .where(and(eq(projectTable.id, projectId), eligibleProject))
        .for("update");
    return { project: projects.at(0), organizationsActive };
}

function activeOwners({
    db,
    projectId,
}: {
    db: PostgresTransaction;
    projectId: number;
}) {
    return db
        .select({
            ownershipId: ownership.id,
            organizationId: ownership.organizationId,
        })
        .from(ownership)
        .innerJoin(
            organizationTable,
            eq(organizationTable.id, ownership.organizationId),
        )
        .where(
            and(
                eq(ownership.projectId, projectId),
                isNull(ownership.deletedAt),
                isNull(organizationTable.deletedAt),
            ),
        );
}

async function addOwner({
    db,
    projectId,
    organizationId,
}: {
    db: PostgresTransaction;
    projectId: number;
    organizationId: number;
}) {
    const grants = await db
        .insert(ownership)
        .values({ projectId, organizationId })
        .returning({ id: ownership.id });
    const grant = grants.at(0);
    if (!grant) throw new Error("Missing inserted project ownership");
    return grant.id;
}

export async function offerProjectOwnership({
    db,
    userId,
    projectId,
    invitingOrganizationId,
    targetOrganizationId,
    action,
}: InvitingScope<ProjectOwnershipDatabase> & {
    targetOrganizationId: number;
    action: "invite" | "add";
}) {
    return await withProjectOwnershipTransaction({
        db,
        retrySerializationFailure: true,
        operation: async (tx) => {
            const scope = { db: tx, userId, projectId, invitingOrganizationId };
            await lockActor(scope);
            await requireInvitingOwner(scope);
            const { project, organizationsActive } = await lockProject({
                db: tx,
                projectId,
                organizationIds: [targetOrganizationId],
            });
            if (!project || !organizationsActive)
                throw httpErrors.notFound(
                    "Project or organization unavailable",
                );
            if (action === "add") {
                const admin = administeredOrganizations(scope);
                const targets = await tx
                    .select({ id: admin.id })
                    .from(admin)
                    .where(eq(admin.id, targetOrganizationId));
                if (!targets.length)
                    throw httpErrors.forbidden(
                        "Target organization administration required",
                    );
            }
            const owners = await activeOwners(scope);
            if (
                owners.some(
                    (owner) => owner.organizationId === targetOrganizationId,
                )
            )
                return { status: "already_owner" } as const;

            const existingOffers = await tx
                .select({
                    id: invitation.id,
                    offerSlugId: invitation.slugId,
                    invitingOrganizationId: invitation.invitingOrganizationId,
                    expiresAt: invitation.expiresAt,
                    unexpired: gt(invitation.expiresAt, wallTime).mapWith(
                        Boolean,
                    ),
                })
                .from(invitation)
                .where(
                    and(
                        eq(invitation.projectId, projectId),
                        eq(
                            invitation.targetOrganizationId,
                            targetOrganizationId,
                        ),
                        eq(invitation.status, "pending"),
                    ),
                )
                .for("update");
            const existing = existingOffers.at(0);
            if (existing) {
                if (
                    existing.unexpired &&
                    owners.some(
                        (owner) =>
                            owner.organizationId ===
                            existing.invitingOrganizationId,
                    )
                ) {
                    const issuedBySender =
                        existing.invitingOrganizationId ===
                        invitingOrganizationId;
                    return {
                        status: "pending",
                        invitationId: issuedBySender ? existing.id : undefined,
                        offerSlugId: issuedBySender
                            ? existing.offerSlugId
                            : undefined,
                        expiresAt: existing.expiresAt,
                    } as const;
                }
                // A legacy owner change or organization deletion can leave a stale offer.
                await tx
                    .update(invitation)
                    .set({
                        status: existing.unexpired ? "revoked" : "expired",
                        resolvedAt: wallTime,
                    })
                    .where(eq(invitation.id, existing.id));
            }

            const acceptedOwnershipId =
                action === "add"
                    ? await addOwner({
                          db: tx,
                          projectId,
                          organizationId: targetOrganizationId,
                      })
                    : undefined;
            const offers = await tx
                .insert(invitation)
                .values({
                    projectId,
                    invitingOrganizationId,
                    targetOrganizationId,
                    createdByUserId: userId,
                    createdAt: issuedAt,
                    expiresAt: sql`${issuedAt} + interval '7 days'`,
                    ...(acceptedOwnershipId === undefined
                        ? {}
                        : {
                              status: "accepted",
                              acceptedOwnershipId,
                              resolvedByUserId: userId,
                              resolvedAt: issuedAt,
                          }),
                })
                // A competing issuance can commit after this SERIALIZABLE
                // snapshot was taken. An invisible conflict requests a retry.
                .onConflictDoNothing({
                    target: [
                        invitation.projectId,
                        invitation.targetOrganizationId,
                    ],
                    where: eq(invitation.status, "pending").inlineParams(),
                })
                .returning({
                    invitationId: invitation.id,
                    offerSlugId: invitation.slugId,
                    expiresAt: invitation.expiresAt,
                });
            const offer = offers.at(0);
            if (!offer)
                throw httpErrors.conflict(
                    "Project ownership invitation changed; retry the request",
                );
            return action === "add"
                ? ({
                      status: "accepted",
                      invitationId: offer.invitationId,
                      offerSlugId: offer.offerSlugId,
                      projectSlug: project.slug,
                  } as const)
                : ({ status: "pending", ...offer } as const);
        },
    });
}

const resolutionStatus = {
    accept: "accepted",
    decline: "declined",
    cancel: "revoked",
} as const;
type OwnershipDecision = keyof typeof resolutionStatus;
type OfferLookup =
    | { list: "incoming" }
    | { list: "outgoing"; projectId: number }
    | {
          invitationId: string;
          receipt: (typeof resolutionStatus)[OwnershipDecision];
      };

function authorizedOffers(
    scope: AccountScope<PostgresJsDatabase> & OfferLookup,
) {
    const { db, userId } = scope;
    const primary = getPrimaryDatabase(db);
    const admin = administeredOrganizations({ db, userId });
    const receipt = "receipt" in scope ? scope.receipt : undefined;
    const bySender =
        "list" in scope ? scope.list === "outgoing" : receipt === "revoked";
    const sourceOwnsProject = offerSourceOwnsProject(primary);
    const targetOwner = alias(ownership, "current_target_owner");
    const targetActive = isNull(targetOrganization.deletedAt);
    const pending = and(
        currentOffer,
        sourceOwnsProject,
        // The sender can still withdraw its offer if the target is no longer eligible.
        receipt === "revoked"
            ? undefined
            : and(targetActive, isNull(targetOwner.id)),
    );
    // Removing and later re-adding the same organization creates a different grant.
    const priorResolution =
        receipt === undefined
            ? undefined
            : and(
                  eq(invitation.status, receipt),
                  receipt === "accepted"
                      ? and(
                            targetActive,
                            eq(targetOwner.id, invitation.acceptedOwnershipId),
                        )
                      : undefined,
                  receipt === "revoked" ? sourceOwnsProject : undefined,
              );
    return primary
        .select({
            invitationId: invitation.id,
            offerSlugId: invitation.slugId,
            status: invitation.status,
            expiresAt: invitation.expiresAt,
            createdAt: invitation.createdAt,
            projectId: projectTable.id,
            projectSlug: projectTable.slug,
            projectManagementSlugId: projectTable.managementSlugId,
            projectTitle: projectTable.title,
            projectContentId: projectContentTable.id,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            invitingOrganization: {
                id: invitingOrganization.id,
                slug: invitingOrganization.slug,
                slugId: invitingOrganization.slugId,
                name: invitingOrganization.displayName,
            },
            targetOrganization: {
                id: targetOrganization.id,
                slug: targetOrganization.slug,
                slugId: targetOrganization.slugId,
                name: targetOrganization.displayName,
            },
        })
        .from(invitation)
        .innerJoin(projectTable, eq(projectTable.id, invitation.projectId))
        .leftJoin(
            projectContentTable,
            and(
                eq(projectContentTable.id, projectTable.currentContentId),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .innerJoin(
            invitingOrganization,
            eq(invitingOrganization.id, invitation.invitingOrganizationId),
        )
        .innerJoin(
            targetOrganization,
            eq(targetOrganization.id, invitation.targetOrganizationId),
        )
        .innerJoin(
            admin,
            eq(
                admin.id,
                bySender
                    ? invitation.invitingOrganizationId
                    : invitation.targetOrganizationId,
            ),
        )
        .leftJoin(
            targetOwner,
            and(
                eq(targetOwner.projectId, invitation.projectId),
                eq(targetOwner.organizationId, invitation.targetOrganizationId),
                isNull(targetOwner.deletedAt),
            ),
        )
        .where(
            and(
                eligibleProject,
                "invitationId" in scope
                    ? invitationReference({
                          table: invitation,
                          reference: scope.invitationId,
                      })
                    : undefined,
                "projectId" in scope
                    ? eq(invitation.projectId, scope.projectId)
                    : undefined,
                or(pending, priorResolution),
            ),
        );
}

export async function listIncomingProjectOwnershipInvitations({
    db,
    userId,
}: AccountScope<PostgresJsDatabase>) {
    return await authorizedOffers({
        db,
        userId,
        list: "incoming",
    }).orderBy(desc(invitation.createdAt), asc(invitation.id));
}

export async function listOutgoingProjectOwnershipInvitations({
    db,
    userId,
    projectId,
}: AccountScope<PostgresJsDatabase> & { projectId: number }) {
    return await authorizedOffers({
        db,
        userId,
        projectId,
        list: "outgoing",
    }).orderBy(desc(invitation.createdAt), asc(invitation.id));
}

export async function reviewProjectOwnershipInvitation({
    db,
    userId,
    invitationId,
}: AccountScope<PostgresJsDatabase> & { invitationId: string }) {
    const offers = await authorizedOffers({
        db,
        userId,
        invitationId,
        receipt: "accepted",
    }).limit(1);
    const offer = offers.at(0);
    if (offer?.status === "accepted")
        return {
            status: "accepted",
            projectSlug: offer.projectSlug,
            offerSlugId: offer.offerSlugId,
        } as const;
    if (offer?.status === "pending")
        return { ...offer, status: "pending" } as const;
    return { status: "unavailable" } as const;
}

export async function respondToProjectOwnershipInvitation({
    db,
    userId,
    invitationId,
    decision,
}: AccountScope<ProjectOwnershipDatabase> & {
    invitationId: string;
    decision: OwnershipDecision;
}) {
    const status = resolutionStatus[decision];
    return await withProjectOwnershipTransaction({
        db,
        retrySerializationFailure: true,
        operation: async (tx) => {
            const offers = await authorizedOffers({
                db: tx,
                userId,
                invitationId,
                receipt: status,
            }).limit(1);
            const offer = offers.at(0);
            if (!offer) throw httpErrors.notFound("Invitation unavailable");
            await lockActor({ db: tx, userId });
            const { project, organizationsActive } = await lockProject({
                db: tx,
                projectId: offer.projectId,
                organizationIds: [offer.targetOrganization.id],
            });
            if (!project || (status !== "revoked" && !organizationsActive))
                throw httpErrors.notFound("Invitation unavailable");
            if (offer.status !== status) {
                const acceptedOwnershipId =
                    status === "accepted"
                        ? await addOwner({
                              db: tx,
                              projectId: offer.projectId,
                              organizationId: offer.targetOrganization.id,
                          })
                        : undefined;
                // Recheck the deadline after any lock wait, rolling back the grant too.
                const resolved = await tx
                    .update(invitation)
                    .set({
                        status,
                        acceptedOwnershipId,
                        resolvedAt: wallTime,
                        resolvedByUserId: userId,
                    })
                    .where(
                        and(
                            eq(invitation.id, offer.invitationId),
                            currentOffer,
                        ),
                    );
                if (!resolved.count)
                    throw httpErrors.notFound("Invitation unavailable");
            }
            return status === "accepted"
                ? ({ status, projectSlug: project.slug } as const)
                : ({ status } as const);
        },
    });
}

export async function removeProjectOwningOrganization({
    db,
    userId,
    projectId,
    actingOrganizationId,
    targetOrganizationId,
}: AccountScope<ProjectOwnershipDatabase> & {
    projectId: number;
    actingOrganizationId: number;
    targetOrganizationId: number;
}) {
    return await withProjectOwnershipTransaction({
        db,
        retrySerializationFailure: true,
        operation: async (tx) => {
            const scope = {
                db: tx,
                userId,
                projectId,
                invitingOrganizationId: actingOrganizationId,
            };
            await lockActor(scope);
            await requireInvitingOwner(scope);
            const { project } = await lockProject({
                db: tx,
                projectId,
                organizationIds: [],
            });
            if (!project) throw httpErrors.notFound("Project unavailable");
            const owners = await activeOwners(scope);
            const target = owners.find(
                (owner) => owner.organizationId === targetOrganizationId,
            );
            if (!target) return { status: "already_removed" } as const;
            if (owners.length === 1)
                throw httpErrors.conflict(
                    "A project must retain an active owning organization",
                );
            await tx
                .update(ownership)
                .set({ deletedAt: wallTime })
                .where(eq(ownership.id, target.ownershipId));
            await tx
                .update(invitation)
                .set({
                    status: "revoked",
                    resolvedAt: wallTime,
                    resolvedByUserId: userId,
                })
                .where(
                    and(
                        eq(invitation.projectId, projectId),
                        or(
                            eq(
                                invitation.invitingOrganizationId,
                                targetOrganizationId,
                            ),
                            eq(
                                invitation.targetOrganizationId,
                                targetOrganizationId,
                            ),
                        ),
                        eq(invitation.status, "pending"),
                    ),
                );
            return { status: "removed", projectSlug: project.slug } as const;
        },
    });
}

type ManagedScope = AccountScope<PostgresJsDatabase> & {
    displayLanguage: SupportedDisplayLanguageCodes;
};
type ManagedProjectScope = ManagedScope & { projectManagementSlugId: string };

async function requireManagedProject(scope: ManagedProjectScope) {
    const project = await resolveManagementProject(scope);
    if (!project) throw httpErrors.notFound("Project unavailable");
    return project;
}

async function ownershipOrganizationId({
    db,
    organizationSlugId,
}: {
    db: PostgresJsDatabase;
    organizationSlugId: string;
}) {
    const row = (
        await getPrimaryDatabase(db)
            .select({ id: organizationTable.id })
            .from(organizationTable)
            .where(eq(organizationTable.slugId, organizationSlugId))
    ).at(0);
    if (!row) throw httpErrors.notFound("Organization unavailable");
    return row.id;
}

async function organizationIdentities({
    db,
    displayLanguage,
    organizationIds,
}: ManagedScope & { organizationIds: number[] }) {
    const org = localizedOrganizations({
        db,
        displayLanguage,
        listedOnly: false,
    });
    const handle = organizationHandleTable;
    const rows = await db
        .select({
            id: org.id,
            organizationSlugId: org.slugId,
            organizationHandle: handle.handle,
            name: org.displayName,
        })
        .from(org)
        .leftJoin(
            handle,
            and(eq(handle.organizationId, org.id), eq(handle.isCurrent, true)),
        )
        .where(inArray(org.id, organizationIds));
    return new Map(
        rows.map(({ id, organizationHandle, ...row }) => [
            id,
            { ...row, organizationHandle: organizationHandle ?? undefined },
        ]),
    );
}

type OwnershipInvitationRow = Awaited<
    ReturnType<typeof listIncomingProjectOwnershipInvitations>
>[number];

async function presentInvitations({
    rows,
    ...scope
}: ManagedScope & { rows: OwnershipInvitationRow[] }) {
    const projects = new Map(rows.map((row) => [row.projectId, row]));
    const [organizations, titles] = await Promise.all([
        organizationIdentities({
            ...scope,
            organizationIds: rows.flatMap(
                ({ invitingOrganization, targetOrganization }) => [
                    invitingOrganization.id,
                    targetOrganization.id,
                ],
            ),
        }),
        Promise.all(
            [...projects.values()].map(async (project) => {
                const { title } = await readManagedProjectPresentation({
                    db: scope.db,
                    project,
                    displayLanguage: scope.displayLanguage,
                    conversationSlugIds: [],
                });
                return [project.projectId, title] as const;
            }),
        ),
    ]);
    const displayTitles = new Map(titles);
    return rows.map((row) => ({
        invitationSlugId: row.offerSlugId,
        projectTitle: displayTitles.get(row.projectId) ?? row.projectTitle,
        sender: organizations.get(row.invitingOrganization.id) ?? {
            organizationSlugId: row.invitingOrganization.slugId,
            name: row.invitingOrganization.name,
        },
        recipient: organizations.get(row.targetOrganization.id) ?? {
            organizationSlugId: row.targetOrganization.slugId,
            name: row.targetOrganization.name,
        },
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
    }));
}

export async function readManagedProjectOwnership(scope: ManagedProjectScope) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (db) => {
            const txScope = { ...scope, db };
            const { projectId } = await requireManagedProject(txScope);
            const projectScope = { ...txScope, projectId };
            const active = await activeOwners(projectScope);
            const admin = administeredOrganizations(projectScope);
            const senders = await db
                .select({ slugId: admin.organizationSlugId })
                .from(admin)
                .where(
                    and(
                        inArray(
                            admin.id,
                            active.map(({ organizationId }) => organizationId),
                        ),
                        exists(
                            db
                                .select({ id: projectTable.id })
                                .from(projectTable)
                                .where(
                                    and(
                                        eq(projectTable.id, projectId),
                                        eligibleProject,
                                    ),
                                ),
                        ),
                    ),
                );
            const organizations = await organizationIdentities({
                ...txScope,
                organizationIds: active.map(
                    ({ organizationId }) => organizationId,
                ),
            });
            const rows =
                await listOutgoingProjectOwnershipInvitations(projectScope);
            return {
                owners: [...organizations.values()],
                senderSlugIds: senders.map(({ slugId }) => slugId),
                invitations: await presentInvitations({ ...txScope, rows }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function searchManagedProjectOwnership({
    senderSlugId,
    query,
    ...scope
}: ManagedProjectScope & { senderSlugId: string; query: string }) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (db) => {
            const txScope = { ...scope, db };
            const { projectId } = await requireManagedProject(txScope);
            const invitingOrganizationId = await ownershipOrganizationId({
                db,
                organizationSlugId: senderSlugId,
            });
            const searchScope = {
                ...txScope,
                projectId,
                invitingOrganizationId,
            };
            await requireInvitingOwner(searchScope);
            const rows = await searchProjectOwnershipTargets({
                ...searchScope,
                query,
                searchHandles: true,
            });
            return rows.map((row) => ({
                organizationSlugId: row.organizationSlugId,
                organizationHandle: row.organizationHandle ?? undefined,
                name: row.displayName,
                websiteUrl: row.websiteUrl,
                action: row.alreadyOwner
                    ? ("owner" as const)
                    : row.invitationPending
                      ? ("pending" as const)
                      : row.canAddDirectly
                        ? ("add" as const)
                        : ("invite" as const),
            }));
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function changeManagedProjectOwnership({
    action,
    senderSlugId,
    targetSlugId,
    ...scope
}: ManagedProjectScope & {
    action: "add" | "invite" | "remove";
    senderSlugId: string;
    targetSlugId: string;
}) {
    const { db } = scope;
    const { projectId } = await requireManagedProject(scope);
    const invitingOrganizationId = await ownershipOrganizationId({
        db,
        organizationSlugId: senderSlugId,
    });
    await requireInvitingOwner({
        db,
        userId: scope.userId,
        projectId,
        invitingOrganizationId,
    });
    const targetOrganizationId = await ownershipOrganizationId({
        db,
        organizationSlugId: targetSlugId,
    });
    const writeScope = {
        db,
        userId: scope.userId,
        projectId,
        targetOrganizationId,
    };
    if (action === "remove")
        return {
            status: (
                await removeProjectOwningOrganization({
                    ...writeScope,
                    actingOrganizationId: invitingOrganizationId,
                })
            ).status,
        };
    const result = await offerProjectOwnership({
        ...writeScope,
        invitingOrganizationId,
        action,
    });
    return {
        status: result.status,
        invitationSlugId:
            "offerSlugId" in result ? result.offerSlugId : undefined,
    };
}

export async function listManagedIncomingOwnershipInvitations(
    scope: ManagedScope,
) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (db) => {
            const txScope = { ...scope, db };
            const rows = await listIncomingProjectOwnershipInvitations(txScope);
            return await presentInvitations({ ...txScope, rows });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function reviewManagedProjectOwnership({
    invitationSlugId,
    ...scope
}: ManagedScope & { invitationSlugId: string }) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (db) => {
            const txScope = { ...scope, db };
            const lookup = { ...txScope, invitationId: invitationSlugId };
            const row = (
                await authorizedOffers({
                    ...lookup,
                    receipt: "accepted",
                }).limit(1)
            ).at(0);
            if (row?.status === "accepted")
                return {
                    status: "accepted" as const,
                    invitationSlugId: row.offerSlugId,
                    projectManagementSlugId: row.projectManagementSlugId,
                };
            if (row?.status === "pending") {
                const [presented] = await presentInvitations({
                    ...txScope,
                    rows: [row],
                });
                return { status: "pending" as const, ...presented };
            }
            const declined = (
                await authorizedOffers({
                    ...lookup,
                    receipt: "declined",
                }).limit(1)
            ).at(0);
            if (declined?.status === "declined")
                return {
                    status: "declined" as const,
                    invitationSlugId: declined.offerSlugId,
                };
            return { status: "unavailable" as const };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readProjectOwnershipCancellation({
    invitationSlugId,
    ...scope
}: AccountScope<PostgresJsDatabase> & { invitationSlugId: string }) {
    const receipt = (
        await authorizedOffers({
            ...scope,
            invitationId: invitationSlugId,
            receipt: "revoked",
        }).limit(1)
    ).at(0);
    return { revoked: receipt?.status === "revoked" };
}
