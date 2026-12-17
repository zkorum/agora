import { parseArgs } from "node:util";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { config, log, server } from "../app.js";
import { logApiError } from "../logging/privacy.js";
import { mergePrioritizationItemContent } from "../shared/prioritizationItemContent.js";
import {
    createPostgresClient,
    type PostgresTransaction,
} from "../shared-backend/db.js";
import { rankingItemContentTable as versions } from "../shared-backend/schema.js";

async function backfillBatch({
    tx,
    afterId,
}: {
    tx: PostgresTransaction;
    afterId: number | undefined;
}): Promise<number | undefined> {
    const batch = await tx
        .select({
            id: versions.id,
            title: versions.title,
            bodyHtml: versions.body,
        })
        .from(versions)
        .where(
            and(
                isNull(versions.content),
                afterId === undefined ? undefined : gt(versions.id, afterId),
            ),
        )
        .orderBy(asc(versions.id))
        .limit(100)
        .for("update");
    if (batch.length === 0) return undefined;

    const documents = batch.map((row) => ({
        id: row.id,
        ...mergePrioritizationItemContent(row),
    }));
    // Drizzle has no bulk UPDATE with per-row values. Bind one recordset for
    // the locked batch rather than making a database round trip per version.
    await tx
        .update(versions)
        .set({
            content: sql`doc.content`,
            contentPlainText: sql`doc."contentPlainText"`,
        })
        .from(
            sql`jsonb_to_recordset(${JSON.stringify(documents)}::text::jsonb) AS doc(id integer, content text, "contentPlainText" text)`,
        )
        .where(eq(versions.id, sql`doc.id`));
    return batch.at(-1)?.id;
}

async function main(): Promise<void> {
    const { values } = parseArgs({
        options: { apply: { type: "boolean", default: false } },
    });
    const client = await createPostgresClient(config, log);
    try {
        const db = drizzle({ client });
        if (values.apply) {
            let cursor: number | undefined;
            do {
                cursor = await db.transaction((tx) =>
                    backfillBatch({ tx, afterId: cursor }),
                );
            } while (cursor !== undefined);
        }
        const remaining = await db.$count(versions, isNull(versions.content));
        log.info(
            { count: remaining },
            "Prioritization item versions awaiting backfill",
        );
        if (values.apply && remaining !== 0) process.exitCode = 1;
    } finally {
        await client.end({ timeout: 5 });
    }
}

try {
    await main();
} catch (error) {
    logApiError({
        logger: log,
        level: "error",
        event: { event: "application_error" },
        error,
    });
    process.exitCode = 1;
} finally {
    await server.close();
}
