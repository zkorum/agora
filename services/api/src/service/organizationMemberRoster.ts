import { recordPersonalEvent } from "./inboxEvents.js";
import { httpErrors } from "@fastify/sensible";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { organizationMembershipStatusResponse } from "@/shared/types/organization-roster.js";
import { toUnionUndefined } from "@/shared/shared.js";
import type { OrganizationRole } from "@/shared/organizationAccess.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { closedInvitationDelivery } from "./organizationInvitationEmail.js";
import {
    emailTable,
    organizationHandleTable,
    organizationInvitationTable as invitation,
    organizationMembershipTable as membership,
    organizationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { resolveOrganizationLogoUrl } from "@/utils/organizationLogic.js";
import type { ExploreReader } from "./explore/directory.js";
import { organizationIdentityQuery } from "./explore/organizations.js";
import { organizationsWithCapability } from "./organizationAuthorization.js";
import { getGovernanceConstraint } from "./organizationIntegrity.js";
import { activeManagementAccount } from "./authUtil.js";

export async function listRosterOrganizationMemberships({
    db,
    userId,
    displayLanguage,
    baseImageServiceUrl,
    mediaOrigin,
}: {
    db: PostgresJsDatabase;
    userId: string;
} & Pick<
    ExploreReader,
    "displayLanguage" | "baseImageServiceUrl" | "mediaOrigin"
>) {
    const primary = getPrimaryDatabase(db);
    const { query, currentHandle } = organizationIdentityQuery({
        db: primary,
        displayLanguage,
    });
    const profile = query
        .leftJoin(organizationHandleTable, currentHandle)
        .as("membership_profile");
    const rows = await primary
        .select({
            organizationSlugId: profile.organizationSlugId,
            name: profile.displayName,
            role: membership.role,
            organizationHandle: profile.organizationHandle,
            description: profile.description,
            imagePath: profile.imagePath,
            isFullImagePath: profile.isFullImagePath,
            logoSlugId: profile.logoSlugId,
        })
        .from(membership)
        .innerJoin(profile, eq(profile.id, membership.organizationId))
        .innerJoin(userTable, eq(userTable.id, membership.userId))
        .where(
            and(
                eq(membership.userId, userId),
                isNull(membership.deletedAt),
                activeManagementAccount(),
            ),
        )
        .orderBy(asc(profile.displayName), asc(profile.organizationSlugId));
    const organizations = rows.map(
        ({
            organizationHandle,
            description,
            imagePath,
            isFullImagePath,
            logoSlugId,
            ...fields
        }) => ({
            ...fields,
            organizationHandle: toUnionUndefined(organizationHandle),
            publicProfile: organizationHandle
                ? { organizationHandle }
                : undefined,
            description: toUnionUndefined(description),
            imageUrl: resolveOrganizationLogoUrl({
                logoSlugId,
                imagePath,
                isFullImagePath,
                baseImageServiceUrl,
                mediaOrigin,
            }),
        }),
    );
    return { organizations };
}

export async function getOrganizationMembershipStatus({
    db,
    userId,
    organizationSlugId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    organizationSlugId: string;
}): Promise<z.infer<typeof organizationMembershipStatusResponse>> {
    const rows = await getPrimaryDatabase(db)
        .select({
            role: membership.role,
            endedAt: membership.deletedAt,
            deletedAt: organizationTable.deletedAt,
        })
        .from(membership)
        .innerJoin(
            organizationTable,
            eq(organizationTable.id, membership.organizationId),
        )
        .innerJoin(userTable, eq(userTable.id, membership.userId))
        .where(
            and(
                eq(membership.userId, userId),
                eq(organizationTable.slugId, organizationSlugId),
                activeManagementAccount(),
            ),
        )
        .orderBy(desc(membership.deletedAt))
        .limit(1);
    const row = rows.at(0);
    if (!row) return { status: "unavailable" };
    if (row.endedAt === null && row.deletedAt === null)
        return { status: "active", role: row.role };
    if (row.deletedAt && row.endedAt?.getTime() === row.deletedAt.getTime())
        return { status: "organization_deleted" };
    return { status: "membership_ended" };
}

/** Membership authorization and the private projection must share a primary snapshot. */
export async function listOrganizationMemberRoster({
    db,
    userId,
    organizationSlugId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    organizationSlugId: string;
}) {
    const viewerMembership = alias(membership, "roster_viewer_membership");
    const viewerAccount = alias(userTable, "roster_viewer_account");
    const rows = await getPrimaryDatabase(db)
        .select({
            organizationName: organizationTable.displayName,
            viewerRole: viewerMembership.role,
            organizationMembershipSlugId: membership.slugId,
            username: userTable.username,
            role: membership.role,
            email: emailTable.email,
            isViewer: eq(membership.id, viewerMembership.id).mapWith(Boolean),
        })
        .from(membership)
        .innerJoin(
            organizationTable,
            eq(organizationTable.id, membership.organizationId),
        )
        .innerJoin(userTable, eq(userTable.id, membership.userId))
        .innerJoin(
            viewerMembership,
            and(
                eq(viewerMembership.organizationId, organizationTable.id),
                eq(viewerMembership.userId, userId),
                isNull(viewerMembership.deletedAt),
            ),
        )
        .innerJoin(
            viewerAccount,
            and(
                eq(viewerAccount.id, viewerMembership.userId),
                eq(viewerAccount.isDeleted, false),
                isNull(viewerAccount.authRestrictedAt),
            ),
        )
        .leftJoin(
            invitation,
            and(
                eq(invitation.acceptedMembershipId, membership.id),
                eq(invitation.organizationId, membership.organizationId),
            ),
        )
        // Consent is tied to this membership and credential, not an arbitrary current login address.
        .leftJoin(
            emailTable,
            and(
                eq(emailTable.id, invitation.acceptedEmailId),
                eq(emailTable.userId, membership.userId),
                eq(emailTable.isDeleted, false),
            ),
        )
        .where(
            and(
                eq(organizationTable.slugId, organizationSlugId),
                isNull(organizationTable.deletedAt),
                isNull(membership.deletedAt),
                eq(userTable.isDeleted, false),
            ),
        )
        .orderBy(asc(userTable.username));
    const viewer = rows.at(0);
    if (viewer === undefined)
        throw httpErrors.forbidden("Organization membership required");
    const hasMultipleAdmins =
        rows.filter(({ role }) => role === "admin").length > 1;
    return {
        organizationSlugId,
        name: viewer.organizationName,
        viewerRole: viewer.viewerRole,
        members: rows.map(
            ({
                username,
                role,
                email,
                isViewer,
                organizationMembershipSlugId,
            }) => ({
                username,
                role,
                email: toUnionUndefined(email),
                isViewer,
                edit:
                    viewer.viewerRole === "admin"
                        ? {
                              organizationMembershipSlugId,
                              canChangeRole:
                                  role !== "admin" || hasMultipleAdmins,
                          }
                        : undefined,
            }),
        ),
    };
}

interface MemberTarget {
    db: PostgresJsDatabase;
    userId: string;
    organizationSlugId: string;
    organizationMembershipSlugId: string;
    expectedRole: OrganizationRole;
}

export async function changeOrganizationMemberRole({
    role,
    ...target
}: MemberTarget & { role: OrganizationRole }) {
    return await editMember({
        ...target,
        apply: async ({ tx, membershipId, targetUserId, organizationId }) => {
            if (target.expectedRole !== role) {
                await tx
                    .update(membership)
                    .set({ role, updatedAt: new Date() })
                    .where(eq(membership.id, membershipId));
                await recordPersonalEvent({
                    tx,
                    actorId: target.userId,
                    entry: {
                        userId: targetUserId,
                        organizationId,
                        previousRole: target.expectedRole,
                        role,
                        kind: "role_changed",
                        sourceKey: `role:${String(membershipId)}`,
                    },
                });
            }
            return {
                organizationMembershipSlugId:
                    target.organizationMembershipSlugId,
                role,
            };
        },
    });
}

interface LockedMember {
    tx: PostgresTransaction;
    membershipId: number;
    organizationId: number;
    targetUserId: string;
}

// Both callers lock the account, organization and exact membership first.
export async function endLockedMembership({
    tx,
    membershipId,
    organizationId,
    targetUserId,
}: LockedMember) {
    const addresses = tx
        .select({ email: emailTable.email })
        .from(emailTable)
        .where(
            and(
                eq(emailTable.userId, targetUserId),
                eq(emailTable.isDeleted, false),
            ),
        );
    await tx
        .update(invitation)
        .set({ status: "revoked", ...closedInvitationDelivery })
        .where(
            and(
                eq(invitation.organizationId, organizationId),
                isNull(invitation.invitingOwnershipId),
                eq(invitation.status, "pending"),
                inArray(invitation.recipientEmail, addresses),
            ),
        );
    const now = new Date();
    await tx
        .update(membership)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(membership.id, membershipId));
}

export async function removeOrganizationMember(target: MemberTarget) {
    return await editMember({
        ...target,
        apply: async (locked) => {
            await endLockedMembership(locked);
            await recordPersonalEvent({
                tx: locked.tx,
                actorId: target.userId,
                entry: {
                    userId: locked.targetUserId,
                    organizationId: locked.organizationId,
                    kind: "membership_removed",
                    sourceKey: `removed:${String(locked.membershipId)}`,
                },
            });
            return {
                organizationMembershipSlugId:
                    target.organizationMembershipSlugId,
            };
        },
    });
}

async function editMember<T extends { organizationMembershipSlugId: string }>({
    db,
    userId,
    organizationSlugId,
    organizationMembershipSlugId,
    expectedRole,
    apply,
}: MemberTarget & {
    apply: (locked: LockedMember) => Promise<T>;
}) {
    try {
        return await getPrimaryDatabase(db).transaction(async (tx) => {
            const target = await tx
                .select({ userId: membership.userId })
                .from(membership)
                .innerJoin(
                    organizationTable,
                    eq(organizationTable.id, membership.organizationId),
                )
                .where(
                    and(
                        eq(organizationTable.slugId, organizationSlugId),
                        eq(membership.slugId, organizationMembershipSlugId),
                        isNull(membership.deletedAt),
                    ),
                );
            const targetUserId = target.at(0)?.userId;
            const accounts = await tx
                .select({
                    id: userTable.id,
                    authRestrictedAt: userTable.authRestrictedAt,
                })
                .from(userTable)
                .where(
                    and(
                        inArray(
                            userTable.id,
                            targetUserId === undefined
                                ? [userId]
                                : [userId, targetUserId],
                        ),
                        eq(userTable.isDeleted, false),
                    ),
                )
                .orderBy(asc(userTable.id))
                .for("update");
            const organizations = await tx
                .select({ id: organizationTable.id })
                .from(organizationTable)
                .where(
                    and(
                        eq(organizationTable.slugId, organizationSlugId),
                        isNull(organizationTable.deletedAt),
                    ),
                )
                .for("update");
            const organization = organizations.at(0);
            if (
                organization === undefined ||
                !accounts.some(
                    ({ id, authRestrictedAt }) =>
                        id === userId && authRestrictedAt === null,
                )
            )
                throw httpErrors.forbidden("Missing organization capability");
            const admins = await organizationsWithCapability({
                db: tx,
                userId,
                organizationSlugId,
                capability: "organization_manage_members",
            });
            if (admins.length === 0)
                throw httpErrors.forbidden("Missing organization capability");
            if (
                targetUserId === undefined ||
                !accounts.some(({ id }) => id === targetUserId)
            )
                return { reason: "membership_changed" } as const;
            const memberships = await tx
                .select({ id: membership.id, role: membership.role })
                .from(membership)
                .where(
                    and(
                        eq(membership.organizationId, organization.id),
                        eq(membership.slugId, organizationMembershipSlugId),
                        isNull(membership.deletedAt),
                    ),
                )
                .for("update");
            const current = memberships.at(0);
            if (current === undefined)
                return { reason: "membership_changed" } as const;
            if (current.role !== expectedRole)
                return { reason: "role_changed" } as const;
            return await apply({
                tx,
                membershipId: current.id,
                organizationId: organization.id,
                targetUserId,
            });
        });
    } catch (error) {
        if (
            getGovernanceConstraint(error) ===
            "organization_active_admin_required"
        )
            return { reason: "last_admin" } as const;
        throw error;
    }
}
