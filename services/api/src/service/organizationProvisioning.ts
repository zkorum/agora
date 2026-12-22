import { and, desc, eq, exists, isNull, sql } from "drizzle-orm";
import { alias, QueryBuilder } from "drizzle-orm/pg-core";
import {
    organizationTable,
    projectOrganizationOwnershipTable,
    projectTable,
} from "@/shared-backend/schema.js";

export function legacyVueNoProject() {
    const owner = alias(projectOrganizationOwnershipTable, "original_owner");
    const organization = alias(organizationTable, "original_organization");
    return exists(
        new QueryBuilder()
            .select({ id: owner.id })
            .from(owner)
            .innerJoin(organization, eq(organization.id, owner.organizationId))
            .where(
                and(
                    eq(owner.projectId, projectTable.id),
                    eq(
                        owner.organizationId,
                        projectTable.autoProvisionedForOrganizationId,
                    ),
                    isNull(owner.deletedAt),
                    isNull(organization.deletedAt),
                    isNull(projectTable.deletedAt),
                ),
            ),
    );
}

// Legacy access checks distinguish personal provisioning from directory
// visibility. Erasing the original account must not promote the organization.
export function notAutoProvisioned() {
    return and(
        isNull(organizationTable.autoProvisionedForUserId),
        eq(organizationTable.autoProvisionedUserPurged, false),
    );
}

// Vue displays a single posting identity, even when Svelte adds co-owners.
// Keep "No project" tied to its original owner and otherwise use a stable order.
export function legacyPostingOwnerOrder() {
    return [
        desc(
            eq(
                organizationTable.id,
                projectTable.autoProvisionedForOrganizationId,
            ),
        ),
        organizationTable.id,
    ];
}

// The shared publication request still uses Vue's optional organization
// slug for connector eligibility. This projection is not an ownership check.
export function legacyPublicationOrganization() {
    return sql<
        string | null
    >`CASE WHEN ${notAutoProvisioned()} THEN ${organizationTable.slug} END`.as(
        "publication_organization",
    );
}
