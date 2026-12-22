/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { userTable } from "./schema.js";

export function acceptedAccountDeletion() {
    return and(
        eq(userTable.isDeleted, true),
        inArray(userTable.deletionReason, ["account_deletion", "guest_merge"]),
        isNotNull(userTable.deletionRequestedAt),
    );
}
