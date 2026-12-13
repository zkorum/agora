import type { userTable } from "../../src/shared-backend/schema.js";

// Retention tests start after acceptance and the worker's first claim.
export function purgingAccount(now = new Date()) {
    return {
        isDeleted: true,
        deletedAt: now,
        deletionReason: "account_deletion",
        deletionRequestedAt: now,
        purgeStartedAt: now,
    } satisfies Partial<typeof userTable.$inferInsert>;
}
