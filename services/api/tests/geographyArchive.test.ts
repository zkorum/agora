import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { count, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { expect, it, vi } from "vitest";
import {
    prepareArchive,
    readGeographyArchive,
} from "../scripts/geography/archive.js";
import { importDirectory } from "../scripts/geography/database.js";
import {
    geographicAreaTable,
    geographicDatasetTable,
} from "../src/shared-backend/schema.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

it("keeps the cached edition when its replacement is truncated", async () => {
    const directory = await mkdtemp(join(tmpdir(), "geography-"));
    const edition = "a".repeat(64);
    const name = `geography-${edition}.ndjson.gz`;
    const path = join(directory, name);
    const download = vi.spyOn(globalThis, "fetch");
    try {
        await writeFile(path, "previous edition");
        download.mockResolvedValueOnce(
            new Response(
                gzipSync(JSON.stringify({ edition, areaCount: 1 })).subarray(
                    0,
                    -8,
                ),
            ),
        );
        await expect(
            prepareArchive({ edition, directory, download: true }),
        ).rejects.toThrow();
        expect(await readdir(directory)).toEqual([name]);
        expect(await readFile(path, "utf8")).toBe("previous edition");
    } finally {
        download.mockRestore();
        await rm(directory, { recursive: true });
    }
});

it("rolls back a changed archive and accepts the original edition exactly once", async () => {
    const directory = await mkdtemp(join(tmpdir(), "geography-"));
    const pg = createTestPostgres();
    try {
        const { client } = await pg.start();
        const db = drizzle({ client });
        await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
        await db.execute(sql.raw(readDbFixtureSql("project-survey.sql")));
        const path = join(directory, "edition.ndjson.gz");
        const rows = Array.from({ length: 501 }, (_, index) =>
            JSON.stringify({
                code: String(index),
                name: `São Paulo ${String(index)}`,
                ancestors: [],
                level: "municipality",
                localizedNames: { ja: "サンパウロ" },
                search: "sao paulo",
            }),
        );
        const edition = createHash("sha256")
            .update(rows.join(""))
            .digest("hex");
        const header = JSON.stringify({ edition, areaCount: rows.length });
        const contents = [header, ...rows].join("\n");
        await writeFile(path, gzipSync(contents));
        const areaCount = await readGeographyArchive({ path, edition });
        const archive = { path, edition, areaCount };

        await writeFile(
            path,
            gzipSync(contents.replace("São Paulo 500", "Changed")),
        );
        await expect(importDirectory({ db, archive })).rejects.toThrow(
            "checksum",
        );
        expect(await db.select().from(geographicDatasetTable)).toEqual([]);
        expect(await db.select().from(geographicAreaTable)).toEqual([]);

        await writeFile(path, gzipSync(contents).subarray(0, -8));
        await expect(readGeographyArchive({ path, edition })).rejects.toThrow();
        await writeFile(path, gzipSync(`${contents}\n`));
        await importDirectory({ db, archive });
        await importDirectory({ db, archive });
        expect(
            await db.select({ count: count() }).from(geographicAreaTable),
        ).toEqual([{ count: rows.length }]);
        expect(await db.select().from(geographicDatasetTable)).toMatchObject([
            { edition, areaCount: rows.length },
        ]);
    } finally {
        await rm(directory, { recursive: true });
        await pg.stop();
    }
}, 60000);
