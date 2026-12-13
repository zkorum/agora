import { and, eq } from "drizzle-orm";
import { pgSchema, text } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { expect } from "vitest";

const pgStatActivity = pgSchema("pg_catalog")
    .view("pg_stat_activity", {
        databaseName: text("datname"),
        waitEventType: text("wait_event_type"),
    })
    .existing();

// Each suite owns its database. Observe from a separate connection so every
// poll gets fresh activity statistics while the blocking transaction stays open.
export async function waitForBlockedQueries({
    db,
    databaseName,
    minimumCount = 1,
}: {
    db: PostgresJsDatabase;
    databaseName: string;
    minimumCount?: number;
}) {
    await expect
        .poll(
            async () =>
                await db.$count(
                    pgStatActivity,
                    and(
                        eq(pgStatActivity.databaseName, databaseName),
                        eq(pgStatActivity.waitEventType, "Lock"),
                    ),
                ),
            { timeout: 5000 },
        )
        .toBeGreaterThanOrEqual(minimumCount);
}
