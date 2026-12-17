import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    organizationInvitationTable as emailOffer,
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    projectOwnershipInvitationTable as directOffer,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import { organizationsWithCapability } from "./organizationAuthorization.js";
import { closedInvitationDelivery } from "./organizationInvitationEmail.js";

export type OwnershipResolution = "accepted" | "declined" | "revoked";
export type OwnershipOfferLookup =
    | { list: "incoming" }
    | { list: "outgoing"; projectId: number }
    | { invitationId: string; receipt: OwnershipResolution | "review" };

export function administeredOrganizations({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    return organizationsWithCapability({
        db,
        userId,
        capability: "project_manage_owner_organizations",
    }).as("administered_organization");
}

// Drizzle transactions expose rollback(). A savepoint cannot establish
// SERIALIZABLE isolation for an existing outer transaction.
export type ProjectOwnershipDatabase = PostgresJsDatabase & {
    readonly rollback?: never;
};

export async function withProjectOwnershipTransaction<T>({
    db,
    operation,
    retrySerializationFailure = false,
}: {
    db: ProjectOwnershipDatabase;
    operation: (transaction: PostgresTransaction) => Promise<T>;
    retrySerializationFailure?: boolean;
}): Promise<T> {
    try {
        // Ownership spans rows and organizations. SERIALIZABLE prevents concurrent
        // removals from each seeing the other owner as the surviving owner.
        return await getPrimaryDatabase(db).transaction(operation, {
            isolationLevel: "serializable",
        });
    } catch (error) {
        const cause = error instanceof Error ? error.cause : undefined;
        const databaseError = cause ?? error;
        if (
            typeof databaseError === "object" &&
            databaseError !== null &&
            "code" in databaseError &&
            (databaseError.code === "40001" || databaseError.code === "40P01")
        ) {
            // Opt in only for operations whose side effects are all transactional.
            if (retrySerializationFailure) {
                return await withProjectOwnershipTransaction({ db, operation });
            }
            throw httpErrors.conflict(
                "Project ownership changed; retry the request",
            );
        }
        throw error;
    }
}

export async function lockListedProjectOrganizations({
    db,
    organizationIds,
    projectId,
    requireListed = true,
    allowUnlistedOrganizationIds = [],
}: {
    db: PostgresTransaction;
    organizationIds: readonly number[];
    projectId?: number;
    requireListed?: boolean;
    allowUnlistedOrganizationIds?: readonly number[];
}): Promise<boolean> {
    const uniqueIds = [...new Set(organizationIds)];
    if (uniqueIds.length === 0 && projectId === undefined) return true;
    const existingOwner =
        projectId === undefined
            ? undefined
            : exists(
                  db
                      .select({ id: ownership.id })
                      .from(ownership)
                      .where(
                          and(
                              eq(
                                  ownership.organizationId,
                                  organizationTable.id,
                              ),
                              eq(ownership.projectId, projectId),
                              isNull(ownership.deletedAt),
                          ),
                      ),
              );
    const organizations = await db
        .select({
            id: organizationTable.id,
            deletedAt: organizationTable.deletedAt,
            visibility: organizationTable.directoryVisibility,
        })
        .from(organizationTable)
        .where(or(inArray(organizationTable.id, uniqueIds), existingOwner))
        .orderBy(asc(organizationTable.id))
        // Ownership fences write both removed and added parents. Lock their
        // union in final write mode before taking any project/ownership locks.
        .for("update");
    const byId = new Map(
        organizations.map((organization) => [organization.id, organization]),
    );
    return uniqueIds.every((id) => {
        const organization = byId.get(id);
        return (
            organization?.deletedAt === null &&
            (!requireListed ||
                organization.visibility === "listed" ||
                allowUnlistedOrganizationIds.includes(id))
        );
    });
}

export async function lockActor({
    db,
    userId,
}: {
    db: PostgresTransaction;
    userId: string;
}) {
    // Membership changes take the account lock before organization locks.
    const rows = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(
            and(
                eq(userTable.id, userId),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        )
        .for("update");
    if (rows.length === 0)
        throw httpErrors.forbidden("Active account required");
}

export async function lockProject({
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
        .where(
            and(eq(projectTable.id, projectId), isNull(projectTable.deletedAt)),
        )
        .for("update");
    return { project: projects.at(0), organizationsActive };
}

export function activeOwners({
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

export async function addOwner({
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

/** Close both kinds of offer in the same transaction as a removal or transfer.
 * A later grant to the same organization must not restore its old offers. */
export async function revokeProjectOwnershipInvitations({
    db,
    projectId,
    userId,
    removed,
}: {
    db: PostgresTransaction;
    projectId: number;
    userId: string;
    removed:
        | "project"
        | readonly { ownershipId: number; organizationId: number }[];
}) {
    const organizationIds =
        removed === "project"
            ? undefined
            : removed.map((row) => row.organizationId);
    const grants =
        removed === "project"
            ? db
                  .select({ id: ownership.id })
                  .from(ownership)
                  .where(eq(ownership.projectId, projectId))
            : removed.map((row) => row.ownershipId);
    await db
        .update(emailOffer)
        .set({ status: "revoked", ...closedInvitationDelivery })
        .where(
            and(
                eq(emailOffer.status, "pending"),
                inArray(emailOffer.invitingOwnershipId, grants),
            ),
        );
    await db
        .update(directOffer)
        // Issuance uses the database clock; resolution must not predate it.
        .set({
            status: "revoked",
            resolvedAt: sql`clock_timestamp()`,
            resolvedByUserId: userId,
        })
        .where(
            and(
                eq(directOffer.projectId, projectId),
                eq(directOffer.status, "pending"),
                organizationIds &&
                    or(
                        inArray(
                            directOffer.invitingOrganizationId,
                            organizationIds,
                        ),
                        inArray(
                            directOffer.targetOrganizationId,
                            organizationIds,
                        ),
                    ),
            ),
        );
}
