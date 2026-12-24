import { desc, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
    geographicAreaTable,
    geographicDatasetTable,
} from "../../src/shared-backend/schema.js";
import { type VerifiedArchive, readGeographyArchive } from "./archive.js";

export async function importDirectory({
    db,
    archive,
}: {
    db: ReturnType<typeof drizzle>;
    archive: VerifiedArchive;
}) {
    const { edition, areaCount } = archive;
    return db.transaction(async (tx) => {
        const inserted = await tx
            .insert(geographicDatasetTable)
            .values({ edition, areaCount })
            .onConflictDoNothing()
            .returning({ edition: geographicDatasetTable.edition });
        if (!inserted.length) return "already imported";
        await tx.execute(sql`SET LOCAL gin_pending_list_limit = '16MB'`);
        let progress = 0;
        await readGeographyArchive({
            ...archive,
            async insert(batch) {
                await tx
                    .insert(geographicAreaTable)
                    .values(batch.map((row) => ({ ...row, edition })));
                progress += batch.length;
                if (progress % 25000 === 0)
                    process.stdout.write(
                        `${String(progress)}/${String(areaCount)} areas staged\n`,
                    );
            },
        });
        if (progress !== areaCount)
            throw new Error("Geography area count changed during import");
        return "imported";
    });
}

export async function runDatabaseCommand({
    connectionString,
    archive,
}: {
    connectionString: string;
    archive: VerifiedArchive | undefined;
}) {
    const connection = postgres(connectionString, { max: 1 });
    try {
        const db = drizzle({ client: connection });
        if (archive) {
            const outcome = await importDirectory({ db, archive });
            process.stdout.write(`Edition ${outcome}\n`);
        }
        const releases = await db
            .select()
            .from(geographicDatasetTable)
            .orderBy(desc(geographicDatasetTable.publishedAt));
        process.stdout.write(`${JSON.stringify(releases)}\n`);
    } finally {
        await connection.end();
    }
}
