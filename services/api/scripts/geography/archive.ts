import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Writable } from "node:stream";
import { compose } from "node:stream";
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
export type Area = z.infer<typeof archivedArea>;
export interface VerifiedArchive {
    path: string;
    edition: string;
    areaCount: number;
    checksums: readonly string[];
}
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
        return await readGeographyArchive({ path, edition });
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
        const verified = await readGeographyArchive({
            path: temporary,
            edition,
        });
        await rename(temporary, path);
        return { ...verified, path };
    } finally {
        await rm(temporary, { force: true });
    }
}

async function* batches({
    path,
    edition,
    checksums,
}: {
    path: string;
    edition: string;
    checksums?: readonly string[];
}) {
    const hash = createHash("sha256");
    let expected: number | undefined;
    let count = 0;
    let previous = "";
    let batch: Area[] = [];
    let index = 0;
    const stream = compose(createReadStream(path), createGunzip());
    for await (const line of lines(stream)) {
        if (expected === undefined) {
            const header = manifest.parse(JSON.parse(line));
            if (header.edition !== edition)
                throw new Error("Unexpected geography edition");
            expected = header.areaCount;
            continue;
        }
        hash.update(line);
        const row = archivedArea.parse(JSON.parse(line));
        if (row.code <= previous)
            throw new Error("Unsorted or duplicate geographic area");
        previous = row.code;
        batch.push(row);
        count++;
        if (count > expected) throw new Error("Too many geographic areas");
        if (batch.length === 250 || count === expected) {
            const digest = hash.copy().digest("hex");
            if (checksums && checksums[index] !== digest)
                throw new Error("Geography batch checksum mismatch");
            yield { batch, digest };
            index++;
            batch = [];
        }
    }
    if (count !== expected || hash.digest("hex") !== edition)
        throw new Error("Geography archive count or checksum mismatch");
}

export async function readGeographyArchive(input: {
    path: string;
    edition: string;
}): Promise<VerifiedArchive> {
    const checksums: string[] = [];
    let areaCount = 0;
    for await (const { batch, digest } of batches(input)) {
        checksums.push(digest);
        areaCount += batch.length;
    }
    return { ...input, areaCount, checksums };
}

export async function* areas(archive: VerifiedArchive) {
    for await (const { batch } of batches(archive)) yield* batch;
}
