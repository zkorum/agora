import { setTimeout as sleep } from "node:timers/promises";
import type postgres from "postgres";

export class GeographyImportError extends Error {}

export async function lockImporter(client: postgres.Sql) {
    const [lock] = await client<{ pid: number; acquired: boolean }[]>`
        SELECT pg_backend_pid() AS pid,
               pg_try_advisory_lock(hashtextextended('agora-geography', 0)) AS acquired`;
    if (!lock.acquired)
        throw new GeographyImportError("Another geography importer is running");
    return lock.pid;
}

export async function waitForCapacity({
    client,
    pid,
}: {
    client: postgres.Sql;
    pid: number;
}) {
    for (;;) {
        const start = performance.now();
        const [pressure] = await client<
            { pid: number; busy: boolean; behind: boolean }[]
        >`
            SELECT pg_backend_pid() AS pid,
                (SELECT count(*) >= 3 OR coalesce(bool_or(
                    wait_event_type = 'Lock' OR query_start < now() - interval '2 seconds'
                ), false)
                FROM pg_stat_activity
                WHERE backend_type = 'client backend' AND state = 'active'
                  AND pid <> pg_backend_pid()) AS busy,
                EXISTS (SELECT FROM pg_stat_replication
                    WHERE state <> 'streaming'
                       OR pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) > 16777216
                ) AS behind`;
        if (pressure.pid !== pid)
            throw new GeographyImportError(
                "Importer lost its database session",
            );
        if (
            !pressure.busy &&
            !pressure.behind &&
            performance.now() - start < 500
        )
            return;
        process.stdout.write(
            "Database busy; pausing geography for 30 seconds\n",
        );
        await sleep(30000);
    }
}
