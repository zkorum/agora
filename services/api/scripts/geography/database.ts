import { setTimeout as sleep } from "node:timers/promises";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
    geographicAreaTable as area,
    geographicDatasetTable as dataset,
} from "../../src/shared-backend/schema.js";
import { prepareArchive, type VerifiedArchive } from "./archive.js";
import { changes, preview, type Change } from "./changes.js";
import {
    GeographyImportError,
    lockImporter,
    waitForCapacity,
} from "./pressure.js";

type Database = ReturnType<typeof drizzle>;

async function loadBase(input: { edition: string; directory?: string }) {
    try {
        return await prepareArchive({ ...input, download: false });
    } catch (error) {
        if (
            !(
                error instanceof Error &&
                "code" in error &&
                error.code === "ENOENT"
            )
        )
            throw error;
        process.stdout.write("Downloading missing base geography archive\n");
        return await prepareArchive({ ...input, download: true });
    }
}

export async function importDirectory({
    db,
    archive,
    directory,
    previewOnly = false,
    approvedUpdate,
    capacity,
}: {
    db: Database;
    archive: VerifiedArchive;
    directory?: string;
    previewOnly?: boolean;
    approvedUpdate?: string;
    capacity: () => Promise<void>;
}) {
    const { edition, areaCount } = archive;
    const releases = await db
        .select()
        .from(dataset)
        .orderBy(desc(dataset.revision));
    const existing = releases.find((row) => row.edition === edition);
    if (existing?.publishedAt) return "already imported";
    if (releases.some((row) => !row.publishedAt && row.edition !== edition))
        throw new GeographyImportError(
            "Resume the incomplete geography edition first",
        );
    const base = releases.find(
        (row) => row.publishedAt && row.revision !== null,
    );
    const revision = (base?.revision ?? 0) + 1;
    if (
        existing &&
        (existing.revision !== revision || existing.areaCount !== areaCount)
    )
        throw new GeographyImportError("Incompatible geography checkpoint");
    const previous = base
        ? await loadBase({
              edition: base.edition,
              directory,
          })
        : undefined;
    if (previous && previous.areaCount !== base?.areaCount)
        throw new GeographyImportError("Base geography count mismatch");
    const editions = { previous, archive };
    if (previewOnly || (previous && !existing)) {
        const counts = await preview(editions);
        process.stdout.write(
            `${JSON.stringify({ base: previous?.edition, edition, ...counts })}\n`,
        );
        if (previewOnly) return "previewed";
        if (
            previous &&
            counts.added + counts.removed + counts.modified >
                previous.areaCount / 100 &&
            approvedUpdate !== `${previous.edition}:${edition}`
        )
            throw new GeographyImportError(
                "Over 1% changed. Review geography:preview and set GEOGRAPHY_APPROVED_UPDATE to <base>:<edition> to proceed",
            );
    }
    await capacity();
    if (!existing)
        await db
            .insert(dataset)
            .values({ edition, revision, areaCount, publishedAt: null });
    const committed = existing?.committedChanges ?? 0;
    let processed = 0;
    let lastReport = performance.now();
    if (committed)
        process.stdout.write(`Resuming after ${String(committed)} changes\n`);

    async function commit(batch: Change[]) {
        await capacity();
        const start = performance.now();
        const retiring = batch.flatMap((change) =>
            change.kind === "added"
                ? []
                : [change.kind === "removed" ? change.code : change.row.code],
        );
        const additions = batch.flatMap((change) =>
            change.kind === "removed"
                ? []
                : [{ ...change.row, edition, validFrom: revision }],
        );
        await db.transaction(async (tx) => {
            const checkpoint = await tx
                .update(dataset)
                .set({ committedChanges: processed })
                .where(
                    and(
                        eq(dataset.edition, edition),
                        isNull(dataset.publishedAt),
                        eq(dataset.committedChanges, processed - batch.length),
                    ),
                )
                .returning({ edition: dataset.edition });
            if (!checkpoint.length)
                throw new GeographyImportError("Geography checkpoint changed");
            if (retiring.length) {
                const closed = await tx
                    .update(area)
                    .set({ validUntil: revision })
                    .where(
                        and(
                            isNotNull(area.validFrom),
                            isNull(area.validUntil),
                            inArray(area.code, retiring),
                        ),
                    )
                    .returning({ code: area.code });
                if (closed.length !== retiring.length)
                    throw new GeographyImportError(
                        "Geography base is inconsistent",
                    );
            }
            if (additions.length) await tx.insert(area).values(additions);
        });
        const elapsed = performance.now() - start;
        if (performance.now() - lastReport >= 10000) {
            process.stdout.write(`${String(processed)} changes committed\n`);
            lastReport = performance.now();
        }
        return Math.max(5000, elapsed);
    }

    let batch: Change[] = [];
    let pause = 0;
    for await (const change of changes(editions)) {
        if (++processed <= committed) continue;
        if (pause) {
            await sleep(pause);
            pause = 0;
        }
        batch.push(change);
        if (batch.length === 250) {
            pause = await commit(batch);
            batch = [];
        }
    }
    if (batch.length) await commit(batch);
    await capacity();
    if (
        processed < committed ||
        (await db.$count(
            area,
            and(isNotNull(area.validFrom), isNull(area.validUntil)),
        )) !== areaCount
    )
        throw new GeographyImportError("Geography area count mismatch");
    const published = await db
        .update(dataset)
        .set({ publishedAt: sql`now()` })
        .where(
            and(
                eq(dataset.edition, edition),
                eq(dataset.committedChanges, processed),
                isNull(dataset.publishedAt),
            ),
        )
        .returning({ edition: dataset.edition });
    if (!published.length)
        throw new GeographyImportError("Geography publication conflict");
    return "imported";
}

export async function runDatabaseCommand({
    connectionString,
    archive,
    previewOnly,
}: {
    connectionString: string;
    archive: VerifiedArchive | undefined;
    previewOnly: boolean;
}) {
    const client = postgres(connectionString, {
        max: 1,
        max_lifetime: null,
        connection: {
            application_name: "agora-geography",
            client_connection_check_interval: 2000,
            statement_timeout: 15000,
            lock_timeout: 2000,
            idle_in_transaction_session_timeout: 15000,
        },
    });
    try {
        const db = drizzle({ client });
        if (archive) {
            const pid = await lockImporter(client);
            const outcome = await importDirectory({
                db,
                archive,
                previewOnly,
                approvedUpdate: process.env.GEOGRAPHY_APPROVED_UPDATE,
                capacity: () => waitForCapacity({ client, pid }),
            });
            process.stdout.write(`Edition ${outcome}\n`);
        }
        const releases = await db
            .select()
            .from(dataset)
            .orderBy(desc(dataset.publishedAt));
        process.stdout.write(`${JSON.stringify(releases)}\n`);
    } finally {
        await client.end();
    }
}
