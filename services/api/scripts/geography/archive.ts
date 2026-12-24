import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { z } from "zod";
import { geographicArea } from "../../src/shared/surveyGeography.js";

const manifest = z.object({
    edition: z.hash("sha256"),
    areaCount: z.int().positive(),
});
export const archivedArea = geographicArea.extend({
    localizedNames: z.record(z.string(), z.string()),
    search: z.string(),
});

export const geographyCacheDirectory =
    process.env.GEOGRAPHY_CACHE_DIR ?? "../../.local/geography";
export type VerifiedArchive = Awaited<ReturnType<typeof prepareArchive>>;
const maxLineLength = 65536;
const maxDownloadBytes = 256 * 1024 * 1024;

function trackDownload() {
    let bytes = 0;
    let nextReport = 16;
    return new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > maxDownloadBytes)
                throw new Error("Geography download exceeded 256 MiB");
            if (bytes >= nextReport * 1024 * 1024) {
                process.stdout.write(`${String(nextReport)} MiB downloaded\n`);
                nextReport += 16;
            }
            controller.enqueue(chunk);
        },
    });
}

async function* lines(source: AsyncIterable<Buffer>) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let pending = "";
    for await (const chunk of source) {
        const parts = (pending + decoder.decode(chunk, { stream: true })).split(
            "\n",
        );
        pending = parts.pop() ?? "";
        if (
            pending.length > maxLineLength ||
            parts.some((line) => line.length > maxLineLength)
        )
            throw new Error("Oversized geography record");
        yield* parts;
    }
    pending += decoder.decode();
    if (pending) yield pending;
}

export async function prepareArchive({
    edition,
    download,
    directory = geographyCacheDirectory,
}: {
    edition: string;
    download: boolean;
    directory?: string;
}) {
    const tag = `geography-${edition}`;
    const path = join(directory, `${tag}.ndjson.gz`);
    if (!download) {
        const areaCount = await readGeographyArchive({ path, edition });
        return { path, edition, areaCount };
    }
    await mkdir(directory, { recursive: true });
    const temporary = `${path}.${randomUUID()}.part`;
    const url = `https://github.com/zkorum/agora-geography/releases/download/${tag}/${tag}.ndjson.gz`;
    const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
    if (!response.ok || !response.body)
        throw new Error(
            `Geography download failed: HTTP ${String(response.status)}`,
        );
    try {
        await response.body
            .pipeThrough(trackDownload())
            .pipeTo(
                Writable.toWeb(createWriteStream(temporary, { flags: "wx" })),
            );
        const areaCount = await readGeographyArchive({
            path: temporary,
            edition,
        });
        await rename(temporary, path);
        return { path, edition, areaCount };
    } finally {
        await rm(temporary, { force: true });
    }
}

export async function readGeographyArchive({
    path,
    edition,
    insert,
}: {
    path: string;
    edition: string;
    insert?: (batch: z.infer<typeof archivedArea>[]) => Promise<void>;
}) {
    const hash = createHash("sha256");
    let expected: number | undefined;
    let count = 0;
    await pipeline(
        createReadStream(path),
        createGunzip(),
        lines,
        async (records) => {
            let batch: z.infer<typeof archivedArea>[] = [];
            for await (const line of records) {
                if (expected === undefined) {
                    const header = manifest.parse(JSON.parse(line));
                    if (header.edition !== edition)
                        throw new Error("Unexpected geography edition");
                    expected = header.areaCount;
                    continue;
                }
                hash.update(line);
                const row = archivedArea.parse(JSON.parse(line));
                count++;
                if (count > expected)
                    throw new Error("Too many geographic areas");
                if (insert) {
                    batch.push(row);
                    if (batch.length === 250) {
                        await insert(batch);
                        batch = [];
                    }
                }
            }
            if (count !== expected || hash.digest("hex") !== edition)
                throw new Error("Geography archive count or checksum mismatch");
            if (insert && batch.length) await insert(batch);
        },
    );
    return count;
}
