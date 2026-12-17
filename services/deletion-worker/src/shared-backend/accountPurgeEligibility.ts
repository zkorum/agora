/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, eq, isNotNull } from "drizzle-orm";
import { userTable } from "./schema.js";

/** Legacy deletions and guest merges lack explicit account-deletion acceptance. */
export function acceptedAccountDeletion() {
    return and(
        eq(userTable.isDeleted, true),
        eq(userTable.deletionReason, "account_deletion"),
        isNotNull(userTable.deletionRequestedAt),
    );
}
