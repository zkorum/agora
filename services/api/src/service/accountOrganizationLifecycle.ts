import { and, eq, isNull, ne, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    organizationMembershipTable,
    organizationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { getAccountDatabaseTime } from "./accountDatabaseTime.js";

// Eligibility for deleting an account is a persisted-governance invariant,
// not a second authorization check for the requesting actor.
export async function removeAccountOrganizationMemberships({
    db,
    userId,
}: {
    db: PostgresTransaction;
    userId: string;
}): Promise<
    | { success: true; now: Date }
    | { success: false; reason: "last_active_organization_admin" }
> {
    const blocked = {
        success: false,
        reason: "last_active_organization_admin",
    } as const;
    // Membership writers lock the account before the organization.
    await db
        .select({
            id: organizationTable.id,
        })
        .from(organizationTable)
        .innerJoin(
            organizationMembershipTable,
            and(
                eq(
                    organizationMembershipTable.organizationId,
                    organizationTable.id,
                ),
                eq(organizationMembershipTable.userId, userId),
                isNull(organizationMembershipTable.deletedAt),
            ),
        )
        .orderBy(organizationTable.id)
        .for("update", { of: organizationTable });
    const blockingOrganizations = await readAccountDeletionBlockers({
        db,
        userId,
    });
    if (blockingOrganizations.length > 0) return blocked;
    const now = await getAccountDatabaseTime({ db, userId });
    await db
        .update(organizationMembershipTable)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                eq(organizationMembershipTable.userId, userId),
                isNull(organizationMembershipTable.deletedAt),
            ),
        );
    return { success: true, now };
}

export async function readAccountDeletionBlockers({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    const primary = getPrimaryDatabase(db);
    const otherMembership = alias(organizationMembershipTable, "other_admin");
    // A separate statement gets a fresh snapshot after any organization-lock wait.
    return await primary
        .select({
            organizationSlugId: organizationTable.slugId,
            name: organizationTable.displayName,
        })
        .from(organizationTable)
        .innerJoin(
            organizationMembershipTable,
            and(
                eq(
                    organizationMembershipTable.organizationId,
                    organizationTable.id,
                ),
                eq(organizationMembershipTable.userId, userId),
                eq(organizationMembershipTable.role, "admin"),
                isNull(organizationMembershipTable.deletedAt),
            ),
        )
        .where(
            and(
                isNull(organizationTable.deletedAt),
                notExists(
                    primary
                        .select({ id: otherMembership.id })
                        .from(otherMembership)
                        .innerJoin(
                            userTable,
                            and(
                                eq(userTable.id, otherMembership.userId),
                                eq(userTable.isDeleted, false),
                            ),
                        )
                        .where(
                            and(
                                eq(
                                    otherMembership.organizationId,
                                    organizationTable.id,
                                ),
                                ne(otherMembership.userId, userId),
                                eq(otherMembership.role, "admin"),
                                isNull(otherMembership.deletedAt),
                            ),
                        ),
                ),
            ),
        )
        .orderBy(organizationTable.id);
}
