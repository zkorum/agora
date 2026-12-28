import { recordPersonalEvent, recordProjectEvent } from "./inboxEvents.js";
import { httpErrors } from "@fastify/sensible";
import { activeManagementAccount } from "./authUtil.js";
import {
    and,
    asc,
    desc,
    eq,
    exists,
    gt,
    inArray,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    emailTable,
    organizationInvitationTable as invitation,
    organizationTable as sender,
    projectOrganizationOwnershipTable as source,
    projectTable as project,
    userTable,
} from "@/shared-backend/schema.js";
import { invitationReference } from "./invitationReference.js";
import { closedInvitationDelivery } from "./organizationInvitationEmail.js";
import { requireInvitationBudget } from "./organizationInvitations.js";
import {
    addOwner,
    administeredOrganizations,
    lockActor,
    lockProject,
    type OwnershipOfferLookup,
    type OwnershipResolution,
} from "./projectOwnership.js";

interface Scope {
    db: PostgresJsDatabase;
    userId: string;
}

// The time limit must still hold after any wait for locks.
const now = sql`clock_timestamp()`;
const pending = and(
    eq(invitation.status, "pending"),
    gt(invitation.expiresAt, now),
);

export async function issueOwnershipEmail({
    tx,
    userId,
    organizationId,
    ownershipId,
    projectId,
    email,
}: {
    tx: PostgresTransaction;
    userId: string;
    organizationId: number;
    ownershipId: number;
    projectId: number;
    email: string;
}) {
    const duplicate = (
        await tx
            .select({
                invitationSlugId: invitation.slugId,
                current: gt(invitation.expiresAt, now).mapWith(Boolean),
            })
            .from(invitation)
            .innerJoin(source, eq(source.id, invitation.invitingOwnershipId))
            .where(
                and(
                    eq(invitation.invitingOwnershipId, ownershipId),
                    eq(source.projectId, projectId),
                    isNull(source.deletedAt),
                    eq(invitation.recipientEmail, email),
                    eq(invitation.status, "pending"),
                ),
            )
            .orderBy(desc(invitation.expiresAt))
            .limit(1)
            .for("update", { of: invitation })
    ).at(0);
    if (duplicate?.current) {
        return {
            status: "pending",
            invitationSlugId: duplicate.invitationSlugId,
        } as const;
    }
    // Expired offers can still occupy the partial index until the worker sweeps them.
    if (duplicate)
        await tx
            .update(invitation)
            .set({ status: "expired", ...closedInvitationDelivery })
            .where(
                and(
                    eq(invitation.invitingOwnershipId, ownershipId),
                    eq(invitation.recipientEmail, email),
                    eq(invitation.status, "pending"),
                ),
            );
    await requireInvitationBudget({ tx, organizationId, userId });
    const created = (
        await tx
            .insert(invitation)
            .values({
                organizationId,
                createdByUserId: userId,
                invitingOwnershipId: ownershipId,
                recipientEmail: email,
                expiresAt: sql`clock_timestamp() + interval '7 days'`,
            })
            .onConflictDoNothing()
            .returning({ invitationSlugId: invitation.slugId })
    ).at(0);
    if (!created) throw httpErrors.conflict("Project invitation changed");
    // Like the ownership trigger, write the locked parent without changing
    // its data. A concurrent SERIALIZABLE removal must retry rather than miss
    // this new invitation when revoking the sending grant.
    await tx
        .update(project)
        .set({ slug: project.slug })
        .where(eq(project.id, projectId));
    return { status: "pending", ...created } as const;
}

// Email holders can review and decline before they have any organizations.
// Only admins of the sending organization can see the delivery address.
export function emailOwnershipOffers(
    scope: Scope & OwnershipOfferLookup & { targetSlugId?: string },
) {
    const db = getPrimaryDatabase(scope.db);
    const { userId } = scope;
    const receipt = "receipt" in scope ? scope.receipt : undefined;
    const outgoing =
        "list" in scope ? scope.list === "outgoing" : receipt === "revoked";
    const admin = administeredOrganizations(scope);
    const recipient = db
        .select({ email: emailTable.email })
        .from(emailTable)
        .innerJoin(userTable, eq(userTable.id, emailTable.userId))
        .where(
            and(
                eq(userTable.id, userId),
                activeManagementAccount(),
                eq(emailTable.isDeleted, false),
            ),
        );
    const grant = alias(source, "accepted_ownership");
    const activeSource = and(
        isNull(sender.deletedAt),
        isNull(source.deletedAt),
    );
    const currentGrant = db
        .select({ slugId: admin.organizationSlugId })
        .from(grant)
        .innerJoin(admin, eq(admin.id, grant.organizationId))
        .where(
            and(
                eq(grant.id, invitation.acceptedOwnershipId),
                eq(grant.projectId, source.projectId),
                isNull(grant.deletedAt),
                // A repeated decision can only confirm the originally chosen
                // organization. A review looks up the receipt by invitation alone.
                scope.targetSlugId === undefined
                    ? undefined
                    : eq(admin.organizationSlugId, scope.targetSlugId),
            ),
        );
    const recipientResolution = or(
        receipt === "declined" || receipt === "review"
            ? eq(invitation.status, "declined")
            : undefined,
        (receipt === "accepted" && scope.targetSlugId !== undefined) ||
            receipt === "review"
            ? and(eq(invitation.status, "accepted"), exists(currentGrant))
            : undefined,
    );
    const permitted = outgoing
        ? and(
              activeSource,
              exists(
                  db
                      .select({ id: admin.id })
                      .from(admin)
                      .where(eq(admin.id, sender.id)),
              ),
              receipt === "revoked"
                  ? or(pending, eq(invitation.status, "revoked"))
                  : pending,
          )
        : or(
              and(
                  activeSource,
                  pending,
                  inArray(invitation.recipientEmail, recipient),
              ),
              recipientResolution &&
                  and(
                      eq(invitation.resolvedByUserId, userId),
                      recipientResolution,
                  ),
          );
    return db
        .select({
            invitationId: invitation.id,
            offerSlugId: invitation.slugId,
            status: invitation.status,
            createdAt: invitation.createdAt,
            expiresAt: invitation.expiresAt,
            ...(outgoing ? { recipientEmail: invitation.recipientEmail } : {}),
            acceptedTarget: sql<string | null>`(${currentGrant})`,
            projectId: project.id,
            projectSlugId: project.slugId,
            projectTitle: project.title,
            invitingOrganization: {
                id: sender.id,
                slugId: sender.slugId,
                name: sender.displayName,
            },
        })
        .from(invitation)
        .innerJoin(
            source,
            and(
                eq(source.id, invitation.invitingOwnershipId),
                eq(source.organizationId, invitation.organizationId),
            ),
        )
        .innerJoin(sender, eq(sender.id, source.organizationId))
        .innerJoin(project, eq(project.id, source.projectId))
        .where(
            and(
                isNull(project.deletedAt),
                permitted,
                "projectId" in scope
                    ? eq(project.id, scope.projectId)
                    : undefined,
                "invitationId" in scope
                    ? invitationReference({
                          table: invitation,
                          reference: scope.invitationId,
                      })
                    : undefined,
            ),
        )
        .orderBy(desc(invitation.createdAt), asc(invitation.id));
}

export async function eligibleOwnershipRecipients(
    scope: Scope & { projectId: number; targetSlugId?: string },
) {
    const admin = administeredOrganizations(scope);
    return await getPrimaryDatabase(scope.db)
        .select({ id: admin.id, ownershipId: source.id })
        .from(admin)
        .leftJoin(
            source,
            and(
                eq(source.projectId, scope.projectId),
                eq(source.organizationId, admin.id),
                isNull(source.deletedAt),
            ),
        )
        .where(
            scope.targetSlugId
                ? eq(admin.organizationSlugId, scope.targetSlugId)
                : undefined,
        )
        .orderBy(asc(admin.name), asc(admin.id));
}

export async function resolveOwnershipEmail({
    db,
    userId,
    invitationId,
    status,
    targetSlugId,
}: {
    db: PostgresTransaction;
    userId: string;
    invitationId: string;
    status: OwnershipResolution;
    targetSlugId?: string;
}) {
    await lockActor({ db, userId });
    const offer = (
        await emailOwnershipOffers({
            db,
            userId,
            invitationId,
            receipt: status,
            targetSlugId,
        }).limit(1)
    ).at(0);
    if (!offer) throw httpErrors.notFound("Invitation unavailable");
    const { projectId } = offer;
    if (offer.status === status) return { status };
    if (status === "accepted" && !targetSlugId)
        throw httpErrors.badRequest("Choose an organization");
    const target = targetSlugId
        ? (
              await eligibleOwnershipRecipients({
                  db,
                  userId,
                  projectId,
                  targetSlugId,
              })
          ).at(0)
        : undefined;
    if (targetSlugId && !target)
        throw httpErrors.forbidden("Organization administration required");
    if (target && target.ownershipId !== null)
        throw httpErrors.conflict("Organization already owns project");
    const locked = await lockProject({
        db,
        projectId,
        organizationIds: target ? [target.id] : [],
    });
    if (!locked.project || !locked.organizationsActive)
        throw httpErrors.notFound("Invitation unavailable");
    const acceptedOwnershipId =
        status === "accepted" && target
            ? await addOwner({ db, projectId, organizationId: target.id })
            : undefined;
    const resolved = await db
        .update(invitation)
        .set({
            status,
            acceptedOwnershipId,
            resolvedByUserId: userId,
            ...closedInvitationDelivery,
        })
        .where(and(eq(invitation.id, offer.invitationId), pending))
        .returning({ inviter: invitation.createdByUserId });
    const result = resolved.at(0);
    if (!result) throw httpErrors.notFound("Invitation unavailable");
    if (status !== "revoked" && result.inviter)
        await recordPersonalEvent({
            tx: db,
            actorId: userId,
            entry: {
                userId: result.inviter,
                projectId,
                organizationId: target?.id,
                kind:
                    status === "accepted"
                        ? "invitation_accepted"
                        : "invitation_declined",
                sourceKey: `email:${offer.invitationId}`,
            },
        });
    if (status === "accepted" && target)
        await recordProjectEvent({
            tx: db,
            projectId,
            organizationId: target.id,
            actorId: userId,
            excludeUserId: result.inviter,
            kind: "owner_added",
        });
    return { status };
}
