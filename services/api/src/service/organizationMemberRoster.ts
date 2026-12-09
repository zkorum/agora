import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { toUnionUndefined } from "@/shared/shared.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    emailTable,
    organizationInvitationTable as invitation,
    organizationMembershipTable as membership,
    organizationTable,
    userTable,
} from "@/shared-backend/schema.js";

/** Membership authorization and the private projection must share a primary snapshot. */
export async function listOrganizationMemberRoster({
    db,
    userId,
    organizationSlug,
}: {
    db: PostgresJsDatabase;
    userId: string;
    organizationSlug: string;
}) {
    const viewerMembership = alias(membership, "roster_viewer_membership");
    const viewerAccount = alias(userTable, "roster_viewer_account");
    const rows = await getPrimaryDatabase(db)
        .select({
            username: userTable.username,
            role: membership.role,
            email: emailTable.email,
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
                eq(organizationTable.slug, organizationSlug),
                isNull(organizationTable.deletedAt),
                isNull(membership.deletedAt),
                eq(userTable.isDeleted, false),
            ),
        )
        .orderBy(asc(userTable.username));
    if (!rows.length)
        throw httpErrors.forbidden("Organization membership required");
    return rows.map(({ email, ...member }) => ({
        ...member,
        email: toUnionUndefined(email),
    }));
}
