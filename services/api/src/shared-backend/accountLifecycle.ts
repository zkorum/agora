/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { userTable } from "./schema.js";
import type { PostgresTransaction } from "./dbTypes.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { acceptedAccountDeletion } from "./accountPurgeEligibility.js";

/** Caller must coordinate its durable purge task in the same writer transaction. */
export async function beginAccountPurge({
    db,
    userId,
}: {
    db: PostgresTransaction;
    userId: string;
}): Promise<boolean> {
    await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.id, userId))
        .for("no key update");
    // Wall time advances across waits; stored timestamp-without-zone fields use UTC.
    const claimed = await db
        .update(userTable)
        .set({ purgeStartedAt: sql`clock_timestamp() AT TIME ZONE 'UTC'` })
        .where(
            and(
                eq(userTable.id, userId),
                acceptedAccountDeletion(),
                isNull(userTable.purgeStartedAt),
            ),
        )
        .returning({ id: userTable.id });
    return claimed.length === 1;
}
