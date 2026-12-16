import type { PostgresTransaction } from "@/shared-backend/db.js";

// A savepoint lets the caller report a taken address (or try a signup suffix)
// without losing the current address or aborting the surrounding transaction.
export async function tryClaimPublicAddress({
    tx,
    claim,
}: {
    tx: PostgresTransaction;
    claim: (savepoint: PostgresTransaction) => Promise<void>;
}): Promise<boolean> {
    try {
        await tx.transaction(claim);
        return true;
    } catch (error) {
        const cause = error instanceof Error ? (error.cause ?? error) : error;
        if (
            typeof cause === "object" &&
            cause !== null &&
            "code" in cause &&
            cause.code === "23505"
        )
            return false;
        throw error;
    }
}
