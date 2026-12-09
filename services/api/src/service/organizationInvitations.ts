import { httpErrors } from "@fastify/sensible";
import { and, asc, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { OrganizationRole } from "@/shared/organizationAccess.js";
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
import { organizationsWithCapability } from "./organizationAuthorization.js";
import { closedInvitationDelivery } from "./organizationInvitationEmail.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
}
type OrganizationScope = AccountScope & { organizationSlug: string };

/** Match the account → organization lock order used by membership changes.
 * The account lock fences a concurrent demotion before the capability check;
 * the organization lock serializes issuance against its daily budget. */
async function administerOrganizationInvitations<T>({
    db,
    userId,
    organizationSlug,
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
            .where(
                and(eq(userTable.id, userId), eq(userTable.isDeleted, false)),
            )
            .for("update");
        if (!account.length)
            throw httpErrors.forbidden("Missing organization capability");
        const org = (
            await organizationsWithCapability({
                db: tx,
                userId,
                organizationSlug,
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
    eq(invitation.status, "pending"),
    gt(invitation.expiresAt, wallTime),
);
const invitationDetails = {
    invitationId: invitation.id,
    organizationSlug: organizationTable.slug,
    organizationName: organizationTable.displayName,
    role: invitation.role,
    expiresAt: invitation.expiresAt,
};
const dailyInvitationLimit = 50;

/** Reading a notification or opening an email never resolves the invitation. */
export async function listRecipientOrganizationInvitations({
    db,
    userId,
    invitationId,
}: AccountScope & { invitationId?: string }) {
    return await getPrimaryDatabase(db)
        .select(invitationDetails)
        .from(invitation)
        .innerJoin(
            organizationTable,
            eq(organizationTable.id, invitation.organizationId),
        )
        .innerJoin(emailTable, eq(emailTable.email, invitation.recipientEmail))
        .innerJoin(userTable, eq(userTable.id, emailTable.userId))
        .where(
            and(
                eq(userTable.id, userId),
                eq(userTable.isDeleted, false),
                eq(emailTable.isDeleted, false),
                isNull(organizationTable.deletedAt),
                currentInvitation,
                invitationId === undefined
                    ? undefined
                    : eq(invitation.id, invitationId),
            ),
        )
        .orderBy(desc(invitation.createdAt), asc(invitation.id));
}

export async function getOrganizationInvitationReview(
    scope: AccountScope & { invitationId: string },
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
            .select({ organizationSlug: organizationTable.slug })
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
                    eq(invitation.id, scope.invitationId),
                    eq(userTable.id, scope.userId),
                    eq(userTable.isDeleted, false),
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
}: OrganizationScope) {
    const primary = getPrimaryDatabase(db);
    const managed = organizationsWithCapability({
        db: primary,
        userId,
        organizationSlug,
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
        offer?.email
            ? [
                  {
                      ...offer,
                      email: offer.email,
                      organizationSlug,
                      organizationName,
                  },
              ]
            : [],
    );
}

export async function createOrganizationInvitation({
    db,
    userId,
    organizationSlug,
    email,
    role,
}: OrganizationScope & { email: string; role: OrganizationRole }) {
    const recipientEmail = zodEmail.parse(normalizeEmail(email));
    return administerOrganizationInvitations({
        db,
        userId,
        organizationSlug,
        operation: async ({ tx, organizationId }) => {
            const pending = (
                await tx
                    .select({
                        invitationId: invitation.id,
                        role: invitation.role,
                        actionable: gt(invitation.expiresAt, wallTime).mapWith(
                            Boolean,
                        ),
                    })
                    .from(invitation)
                    .where(
                        and(
                            eq(invitation.organizationId, organizationId),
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
                return { invitationId: pending.invitationId, created: false };
            }
            if (pending) {
                await tx
                    .update(invitation)
                    .set({ status: "expired", ...closedInvitationDelivery })
                    .where(eq(invitation.id, pending.invitationId));
            }
            const sameOrganization = eq(
                invitation.organizationId,
                organizationId,
            );
            const sameInviter = eq(invitation.createdByUserId, userId);
            // Count each budget separately in one scan; duplicates above are free.
            const [recent] = await tx
                .select({
                    organization:
                        sql<number>`count(*) filter (where ${sameOrganization})`.mapWith(
                            Number,
                        ),
                    inviter:
                        sql<number>`count(*) filter (where ${sameInviter})`.mapWith(
                            Number,
                        ),
                })
                .from(invitation)
                .where(
                    and(
                        or(sameOrganization, sameInviter),
                        gt(
                            invitation.createdAt,
                            sql`statement_timestamp() - interval '24 hours'`,
                        ),
                    ),
                );
            if (
                recent.organization >= dailyInvitationLimit ||
                recent.inviter >= dailyInvitationLimit
            )
                throw httpErrors.tooManyRequests(
                    "Organization invitation limit reached",
                );
            const created = (
                await tx
                    .insert(invitation)
                    .values({
                        organizationId,
                        createdByUserId: userId,
                        role,
                        recipientEmail,
                        expiresAt: sql`clock_timestamp() + interval '7 days'`,
                    })
                    .returning({ invitationId: invitation.id })
            ).at(0);
            if (!created) throw new Error("Missing inserted invitation");
            return { ...created, created: true };
        },
    });
}

export async function revokeOrganizationInvitation({
    db,
    userId,
    organizationSlug,
    invitationId,
}: OrganizationScope & { invitationId: string }) {
    return administerOrganizationInvitations({
        db,
        userId,
        organizationSlug,
        operation: async ({ tx, organizationId }) => {
            const revoked = await tx
                .update(invitation)
                .set({ status: "revoked", ...closedInvitationDelivery })
                .where(
                    and(
                        eq(invitation.organizationId, organizationId),
                        eq(invitation.id, invitationId),
                        currentInvitation,
                    ),
                );
            return revoked.count !== 0;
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
        // Use the account → organization → membership lock order of membership
        // administration and account deletion. An invitation id is not authority.
        const accounts = await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(
                and(eq(userTable.id, userId), eq(userTable.isDeleted, false)),
            )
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
                        eq(invitation.id, invitationId),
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
                if (previous) return previous;
            }
            throw httpErrors.notFound("Invitation unavailable");
        }
        const offer = (
            await tx
                .select({ role: invitation.role, emailId: emailTable.id })
                .from(invitation)
                .innerJoin(
                    emailTable,
                    eq(emailTable.email, invitation.recipientEmail),
                )
                .where(
                    and(
                        eq(invitation.id, invitationId),
                        currentInvitation,
                        eq(emailTable.userId, userId),
                        eq(emailTable.isDeleted, false),
                    ),
                )
                .for("update")
        ).at(0);
        if (!offer) throw httpErrors.notFound("Invitation unavailable");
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
            .where(and(eq(invitation.id, invitationId), currentInvitation));
        if (!resolved.count)
            throw httpErrors.notFound("Invitation unavailable");
        return { organizationSlug: org.slug };
    });
}

export async function requestOrganizationInvitationResend({
    db,
    userId,
    organizationSlug,
    invitationId,
}: OrganizationScope & { invitationId: string }) {
    return administerOrganizationInvitations({
        db,
        userId,
        organizationSlug,
        operation: async ({ tx, organizationId }) => {
            const queued = await tx
                .update(invitation)
                .set({ nextDeliveryAt: wallTime })
                .where(
                    and(
                        eq(invitation.id, invitationId),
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
