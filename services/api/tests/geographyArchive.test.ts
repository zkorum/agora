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
    lockImporter,
    waitForCapacity,
} from "../scripts/geography/pressure.js";
import { preview } from "../scripts/geography/changes.js";
import { readGeography } from "../src/service/survey/geography.js";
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

it("resumes verified batches and publishes only a complete edition once", async () => {
    const directory = await mkdtemp(join(tmpdir(), "geography-"));
    const pg = createTestPostgres();
    try {
        const { client } = await pg.start({ max: 1 });
        const db = drizzle({ client });
        const pid = await lockImporter(client);
        const capacity = () => waitForCapacity({ client, pid });
        await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
        await db.execute(sql.raw(readDbFixtureSql("project-survey.sql")));
        const path = join(directory, "edition.ndjson.gz");
        const rows = Array.from({ length: 501 }, (_, index) =>
            JSON.stringify({
                code: String(index).padStart(3, "0"),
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
        const archive = await readGeographyArchive({ path, edition });
        const previous = "a".repeat(64);
        await db
            .insert(geographicDatasetTable)
            .values({ edition: previous, areaCount: 1 });

        await writeFile(
            path,
            gzipSync(contents.replace("São Paulo 300", "Changed")),
        );
        const options = { db, archive, capacity, directory };
        await expect(importDirectory(options)).rejects.toThrow("checksum");
        expect(await db.$count(geographicAreaTable)).toBe(250);
        await expect(
            readGeography({
                db,
                input: { edition, coverage: [], search: "sao" },
            }),
        ).rejects.toThrow("Geographic dataset unavailable");
        expect(
            (
                await readGeography({
                    db,
                    input: { coverage: [], search: "sao" },
                })
            ).edition,
        ).toBe(previous);

        await writeFile(path, gzipSync(contents).subarray(0, -8));
        await expect(readGeographyArchive({ path, edition })).rejects.toThrow();
        await writeFile(path, gzipSync(`${contents}\n`));
        await expect(importDirectory(options)).resolves.toBe("imported");
        await expect(importDirectory(options)).resolves.toBe(
            "already imported",
        );
        expect(
            await db.select({ count: count() }).from(geographicAreaTable),
        ).toEqual([{ count: rows.length }]);
        expect(
            (
                await readGeography({
                    db,
                    input: { coverage: [], search: "sao" },
                })
            ).edition,
        ).toBe(edition);
        await writeFile(
            join(directory, `geography-${edition}.ndjson.gz`),
            gzipSync(contents),
        );
        const nextRows = rows.slice(5);
        nextRows[0] = nextRows[0].replace("São Paulo 5", "Renamed");
        nextRows.push(rows[0].replace("000", "999"));
        const nextEdition = createHash("sha256")
            .update(nextRows.join(""))
            .digest("hex");
        const nextPath = join(directory, "updated.gz");
        await writeFile(
            nextPath,
            gzipSync(
                [
                    JSON.stringify({
                        edition: nextEdition,
                        areaCount: nextRows.length,
                    }),
                    ...nextRows,
                ].join("\n"),
            ),
        );
        const next = await readGeographyArchive({
            path: nextPath,
            edition: nextEdition,
        });
        expect(await preview({ previous: archive, archive: next })).toEqual({
            added: 1,
            removed: 5,
            modified: 1,
            unchanged: 495,
        });
        const update = { ...options, archive: next };
        await expect(
            importDirectory({
                ...update,
                approvedUpdate: `${edition}:${previous}`,
            }),
        ).rejects.toThrow("Over 1%");
        await expect(
            importDirectory({
                ...update,
                approvedUpdate: `${edition}:${nextEdition}`,
                async capacity() {
                    if ((await db.$count(geographicAreaTable)) > rows.length)
                        throw new Error("Interrupted before publication");
                },
            }),
        ).rejects.toThrow("Interrupted before publication");
        const names = async (version?: string) =>
            (
                await readGeography({
                    db,
                    input: { edition: version, coverage: [], selected: "005" },
                })
            ).areas.map((row) => row.name);
        expect(await names()).toContain("São Paulo 5");
        await expect(names(nextEdition)).rejects.toThrow("unavailable");
        await expect(importDirectory(update)).resolves.toBe("imported");
        expect(await db.$count(geographicAreaTable)).toBe(503);
        expect(await names(edition)).toContain("São Paulo 5");
        expect(await names(nextEdition)).toContain("Renamed");
    } finally {
        await rm(directory, { recursive: true });
        await pg.stop();
    }
}, 60000);
