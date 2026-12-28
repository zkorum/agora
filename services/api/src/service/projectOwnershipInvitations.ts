import { recordPersonalEvent, recordProjectEvent } from "./inboxEvents.js";
import { httpErrors } from "@fastify/sensible";
import {
    and,
    asc,
    desc,
    eq,
    exists,
    gt,
    ilike,
    isNotNull,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import {
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    projectOwnershipInvitationTable as invitation,
    projectTable,
} from "@/shared-backend/schema.js";
import type { OrganizationInvitationEmailCheck } from "@/shared/types/organization-roster.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { literalSearch } from "./explore/directory.js";
import { invitationReference } from "./invitationReference.js";
import { resolveManagementProject } from "./draftManagementAccess.js";
import {
    managedOrganizationQuery,
    organizationIdentities,
    type OrganizationDisplay,
    presentManagedOrganization,
} from "./managedOrganizationIdentities.js";
import {
    emailOwnershipOffers,
    eligibleOwnershipRecipients,
    issueOwnershipEmail,
    resolveOwnershipEmail,
} from "./projectOwnershipEmail.js";
import {
    lockActor,
    administeredOrganizations,
    type OwnershipOfferLookup,
    lockProject,
    activeOwners,
    addOwner,
    revokeProjectOwnershipInvitations,
    withProjectOwnershipTransaction,
    type ProjectOwnershipDatabase,
} from "./projectOwnership.js";
import { readProjectReadingSummaries } from "./projectReadingSummaries.js";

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
const eligibleProject = isNull(projectTable.deletedAt);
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

type SenderLookup =
    | InvitingScope<PostgresJsDatabase>
    | (AccountScope<PostgresJsDatabase> & {
          projectSlugId: string;
          senderSlugId: string;
      });

// Resolve both public identifiers and authorize the sender in one primary
// query. Writes recheck the resolved IDs inside the ownership transaction.
function invitingOwner(scope: SenderLookup) {
    const admin = administeredOrganizations(scope);
    return getPrimaryDatabase(scope.db)
        .select({
            projectId: projectTable.id,
            invitingOrganizationId: admin.id,
            ownershipId: ownership.id,
        })
        .from(projectTable)
        .innerJoin(ownership, eq(ownership.projectId, projectTable.id))
        .innerJoin(admin, eq(admin.id, ownership.organizationId))
        .where(
            and(
                "projectId" in scope
                    ? and(
                          eq(projectTable.id, scope.projectId),
                          eq(admin.id, scope.invitingOrganizationId),
                      )
                    : and(
                          eq(projectTable.slugId, scope.projectSlugId),
                          eq(admin.organizationSlugId, scope.senderSlugId),
                      ),
                eligibleProject,
                isNull(ownership.deletedAt),
            ),
        );
}

async function requireInvitingOwner(scope: SenderLookup) {
    const owner = (await invitingOwner(scope).limit(1)).at(0);
    if (!owner)
        throw httpErrors.forbidden("Project ownership administration required");
    return owner;
}

async function searchProjectOwnershipTargets({
    db,
    userId,
    projectId,
    query,
    ...display
}: ManagedScope & { projectId: number; query: string }) {
    const search = query.trim();
    const handle = search.replace(/^@/, "").toLowerCase();
    const { identity: org, fields } = managedOrganizationQuery({
        db,
        ...display,
    });
    const admin = administeredOrganizations({ db, userId });
    const rows = await db
        .select({
            ...fields,
            websiteUrl: org.websiteUrl,
            canAddDirectly: isNotNull(admin.id).mapWith(Boolean),
            alreadyOwner: isNotNull(ownership.id).mapWith(Boolean),
            invitationPending: isNotNull(invitation.id).mapWith(Boolean),
        })
        .from(org)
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
                offerSourceOwnsProject(db),
            ),
        )
        .where(
            or(
                search.startsWith("@")
                    ? undefined
                    : ilike(org.displayName, literalSearch(search)),
                ilike(org.organizationHandle, literalSearch(handle)),
            ),
        )
        .orderBy(
            desc(sql`coalesce(${eq(org.organizationHandle, handle)}, false)`),
            asc(org.displayName),
            asc(org.organizationHandle),
            asc(org.organizationSlugId),
        )
        .limit(30);
    return rows.map((row) => ({
        ...presentManagedOrganization({ ...display, ...row }),
        websiteUrl: optionalHttpsUrl(row.websiteUrl),
        action: row.alreadyOwner
            ? ("owner" as const)
            : row.invitationPending
              ? ("pending" as const)
              : row.canAddDirectly
                ? ("add" as const)
                : ("invite" as const),
    }));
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
            if (action === "add")
                await recordProjectEvent({
                    tx,
                    projectId,
                    organizationId: targetOrganizationId,
                    actorId: userId,
                    kind: "owner_added",
                });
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

function authorizedOffers(
    scope: AccountScope<PostgresJsDatabase> & OwnershipOfferLookup,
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
    const priorResolution = or(
        receipt === "accepted" || receipt === "review"
            ? and(
                  eq(invitation.status, "accepted"),
                  targetActive,
                  eq(targetOwner.id, invitation.acceptedOwnershipId),
              )
            : undefined,
        receipt === "declined" || receipt === "review"
            ? eq(invitation.status, "declined")
            : undefined,
        receipt === "revoked"
            ? and(eq(invitation.status, "revoked"), sourceOwnsProject)
            : undefined,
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
            projectSlugId: projectTable.slugId,
            projectTitle: projectTable.title,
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
    targetSlugId,
}: AccountScope<ProjectOwnershipDatabase> & {
    invitationId: string;
    decision: OwnershipDecision;
    targetSlugId?: string;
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
            if (!offer)
                return await resolveOwnershipEmail({
                    db: tx,
                    userId,
                    invitationId,
                    status,
                    targetSlugId,
                });
            if (targetSlugId !== undefined)
                throw httpErrors.badRequest(
                    "Invitation already specifies an organization",
                );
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
                    )
                    .returning({ inviter: invitation.createdByUserId });
                const result = resolved.at(0);
                if (!result)
                    throw httpErrors.notFound("Invitation unavailable");
                if (status !== "revoked" && result.inviter)
                    await recordPersonalEvent({
                        tx,
                        actorId: userId,
                        entry: {
                            userId: result.inviter,
                            projectId: offer.projectId,
                            organizationId: offer.targetOrganization.id,
                            kind:
                                status === "accepted"
                                    ? "invitation_accepted"
                                    : "invitation_declined",
                            sourceKey: `ownership:${offer.invitationId}`,
                        },
                    });
                if (status === "accepted")
                    await recordProjectEvent({
                        tx,
                        projectId: offer.projectId,
                        organizationId: offer.targetOrganization.id,
                        actorId: userId,
                        excludeUserId: result.inviter,
                        kind: "owner_added",
                    });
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
            await recordProjectEvent({
                tx,
                projectId,
                organizationId: targetOrganizationId,
                actorId: userId,
                kind: "owner_removed",
            });
            await revokeProjectOwnershipInvitations({
                db: tx,
                projectId,
                userId,
                removed: [target],
            });
            return { status: "removed", projectSlug: project.slug } as const;
        },
    });
}

type ManagedScope = AccountScope<PostgresJsDatabase> & OrganizationDisplay;
type ManagedProjectScope = ManagedScope & { projectSlugId: string };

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

type DirectOffer = Awaited<
    ReturnType<typeof listIncomingProjectOwnershipInvitations>
>[number];
type EmailOffer = Awaited<ReturnType<typeof emailOwnershipOffers>>[number];

async function presentInvitations({
    rows,
    ...scope
}: ManagedScope & {
    rows: (DirectOffer | EmailOffer)[];
}) {
    if (rows.length === 0) return [];
    const organizations = await organizationIdentities({
        ...scope,
        organizationIds: rows.flatMap((row) =>
            "targetOrganization" in row
                ? [row.invitingOrganization.id, row.targetOrganization.id]
                : [row.invitingOrganization.id],
        ),
    });
    const titles = await readProjectReadingSummaries({
        ...scope,
        projectIds: [...new Set(rows.map((row) => row.projectId))],
    });
    function identity(
        org:
            | DirectOffer["invitingOrganization"]
            | EmailOffer["invitingOrganization"],
    ) {
        return (
            organizations.get(org.id) ?? {
                organizationSlugId: org.slugId,
                name: org.name,
            }
        );
    }
    return rows
        .sort(
            (a, b) =>
                b.createdAt.getTime() - a.createdAt.getTime() ||
                a.offerSlugId.localeCompare(b.offerSlugId),
        )
        .map((row) => ({
            invitationSlugId: row.offerSlugId,
            projectTitle: titles.get(row.projectId)?.title ?? row.projectTitle,
            sender: identity(row.invitingOrganization),
            ...("targetOrganization" in row
                ? { recipient: identity(row.targetOrganization) }
                : row.recipientEmail
                  ? { recipientEmail: row.recipientEmail }
                  : {}),
            createdAt: row.createdAt.toISOString(),
            expiresAt: row.expiresAt.toISOString(),
        }));
}

export async function sendManagedOwnershipEmail({
    senderSlugId,
    email,
    checkDeliverability,
    ...scope
}: ManagedProjectScope & {
    senderSlugId: string;
    email: string;
    checkDeliverability?: (
        address: string,
    ) => Promise<OrganizationInvitationEmailCheck>;
}) {
    // Don't hold locks across the provider call. Reauthorize in the transaction.
    const sender = await requireInvitingOwner({
        ...scope,
        senderSlugId,
    });
    const check = await checkDeliverability?.(email);
    if (check && check.status !== "allowed") return { status: check.status };
    const { projectId, invitingOrganizationId } = sender;
    // Match membership issuance: the budget read must see invitations that
    // committed while waiting for the account or sending organization lock.
    return await getPrimaryDatabase(scope.db).transaction(
        async (tx) => {
            await lockActor({ db: tx, userId: scope.userId });
            const { project } = await lockProject({
                db: tx,
                projectId,
                organizationIds: [invitingOrganizationId],
            });
            if (!project) throw httpErrors.notFound("Project unavailable");
            const { ownershipId } = await requireInvitingOwner({
                db: tx,
                userId: scope.userId,
                projectId,
                invitingOrganizationId,
            });
            if (ownershipId !== sender.ownershipId)
                throw httpErrors.conflict("Project ownership changed");
            return await issueOwnershipEmail({
                tx,
                email,
                userId: scope.userId,
                organizationId: invitingOrganizationId,
                ownershipId,
                projectId,
            });
        },
        { isolationLevel: "read committed" },
    );
}

export async function readManagedProjectOwnership(scope: ManagedProjectScope) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (db) => {
            const txScope = { ...scope, db };
            const { projectId } = await requireManagedProject(txScope);
            const projectScope = { ...txScope, projectId };
            const admin = administeredOrganizations(projectScope);
            const active = await db
                .select({
                    organizationId: ownership.organizationId,
                    senderSlugId: admin.organizationSlugId,
                })
                .from(ownership)
                .leftJoin(admin, eq(admin.id, ownership.organizationId))
                .where(
                    and(
                        eq(ownership.projectId, projectId),
                        isNull(ownership.deletedAt),
                    ),
                );
            const senderSlugIds = active.flatMap(({ senderSlugId }) =>
                senderSlugId === null ? [] : [senderSlugId],
            );
            const organizations = await organizationIdentities({
                ...txScope,
                organizationIds: active.map(
                    ({ organizationId }) => organizationId,
                ),
            });
            const rows = senderSlugIds.length
                ? [
                      ...(await listOutgoingProjectOwnershipInvitations(
                          projectScope,
                      )),
                      ...(await emailOwnershipOffers({
                          ...projectScope,
                          list: "outgoing",
                      })),
                  ]
                : [];
            return {
                owners: [...organizations.values()],
                senderSlugIds,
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
            const { projectId } = await requireInvitingOwner({
                ...txScope,
                senderSlugId,
            });
            return await searchProjectOwnershipTargets({
                ...txScope,
                projectId,
                query,
            });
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
    const { projectId, invitingOrganizationId } = await requireInvitingOwner({
        ...scope,
        senderSlugId,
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
            const rows = [
                ...(await listIncomingProjectOwnershipInvitations(txScope)),
                ...(await emailOwnershipOffers({
                    ...txScope,
                    list: "incoming",
                })),
            ];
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
            const lookup = {
                ...txScope,
                invitationId: invitationSlugId,
                receipt: "review",
            } as const;
            const direct = (await authorizedOffers(lookup).limit(1)).at(0);
            const row =
                direct ?? (await emailOwnershipOffers(lookup).limit(1)).at(0);
            if (row?.status === "accepted")
                return {
                    status: "accepted" as const,
                    invitationSlugId: row.offerSlugId,
                    projectSlugId: row.projectSlugId,
                    targetSlugId:
                        "targetOrganization" in row
                            ? row.targetOrganization.slugId
                            : (row.acceptedTarget ?? undefined),
                };
            if (row?.status === "pending") {
                const [presented] = await presentInvitations({
                    ...txScope,
                    rows: [row],
                });
                if (direct) return { status: "pending" as const, ...presented };
                const eligible = await eligibleOwnershipRecipients({
                    ...txScope,
                    projectId: row.projectId,
                });
                const identities = await organizationIdentities({
                    ...txScope,
                    organizationIds: eligible.map((org) => org.id),
                });
                const organizations = eligible.flatMap((org) => {
                    const identity = identities.get(org.id);
                    return identity
                        ? [
                              {
                                  ...identity,
                                  alreadyOwner: org.ownershipId !== null,
                              },
                          ]
                        : [];
                });
                return {
                    status: "pending" as const,
                    ...presented,
                    organizations,
                };
            }
            if (row?.status === "declined")
                return {
                    status: "declined" as const,
                    invitationSlugId: row.offerSlugId,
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
    const receipt =
        (
            await authorizedOffers({
                ...scope,
                invitationId: invitationSlugId,
                receipt: "revoked",
            }).limit(1)
        ).at(0) ??
        (
            await emailOwnershipOffers({
                ...scope,
                invitationId: invitationSlugId,
                receipt: "revoked",
            }).limit(1)
        ).at(0);
    return { revoked: receipt?.status === "revoked" };
}
