import { and, eq, isNull, notExists, sql } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    organizationTable as organization,
    projectOrganizationAttributionTable as credit,
    projectOrganizationOwnershipTable as owner,
} from "@/shared-backend/schema.js";

// A single saved credit, even a sponsor, replaces the entire default list.
// Never persist derived credits: changes of ownership must take effect immediately.
export function projectCreditRows({
    db,
    source = "public",
}: {
    db: Pick<ReplicaDatabase, "select">;
    source?: "public" | "explicit";
}) {
    const explicit = db
        .select({
            projectId: credit.projectId,
            organizationId: credit.organizationId,
            externalOrganizationId: credit.externalOrganizationId,
            role: credit.role,
            sortOrder: credit.sortOrder,
        })
        .from(credit)
        .where(isNull(credit.deletedAt));
    if (source === "explicit") return explicit.as("project_credit");

    const owners = db
        .select({
            projectId: owner.projectId,
            organizationId: owner.organizationId,
            // Ownership always refers to a registered organization.
            externalOrganizationId: sql<number | null>`null::integer`.as(
                "external_organization_id",
            ),
            role: sql<"project_owner">`'project_owner'`.as("role"),
            sortOrder: owner.id,
        })
        .from(owner)
        .innerJoin(organization, eq(organization.id, owner.organizationId))
        .where(
            and(
                isNull(owner.deletedAt),
                isNull(organization.deletedAt),
                notExists(
                    db
                        .select({ id: credit.id })
                        .from(credit)
                        .where(
                            and(
                                eq(credit.projectId, owner.projectId),
                                isNull(credit.deletedAt),
                            ),
                        ),
                ),
            ),
        );
    return explicit.unionAll(owners).as("project_credit");
}
