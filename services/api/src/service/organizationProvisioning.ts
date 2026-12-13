import { and, eq, isNull } from "drizzle-orm";
import { organizationTable } from "@/shared-backend/schema.js";

// Legacy access checks distinguish personal provisioning from directory
// visibility. Erasing the original account must not promote the organization.
export function notAutoProvisioned() {
    return and(
        isNull(organizationTable.autoProvisionedForUserId),
        eq(organizationTable.autoProvisionedUserPurged, false),
    );
}
