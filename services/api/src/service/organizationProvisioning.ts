import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { organizationTable, projectTable } from "@/shared-backend/schema.js";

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
