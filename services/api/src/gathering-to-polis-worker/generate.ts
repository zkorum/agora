import { getSeedOpinionComparisonKey } from "@/shared/seedOpinions.js";
import {
    checks,
    extraction,
    groupsWithinBudget,
    inputBudgetBytes,
    GenerationError,
    shortlist,
    type Candidate,
    type BatchCheckpoint,
    type Extraction,
    type GenerationRequest,
    type GatheringResponseInput,
} from "./protocol.js";

interface GenerationIO {
    responseCount: number;
    manual: string[];
    read: (refs: number[]) => Promise<GatheringResponseInput[]>;
    generate: (request: GenerationRequest) => Promise<unknown>;
    checkpoints: ReadonlyMap<string, BatchCheckpoint>;
    checkpoint: (key: string, value: BatchCheckpoint) => Promise<void>;
}

async function extractResponses(io: GenerationIO) {
    const evidence: Extraction = [];
    const sourceBatches: number[][] = [];
    async function extract(responses: GatheringResponseInput[]): Promise<void> {
        const key = [
            responses[0].ref,
            responses[responses.length - 1].ref,
        ].join(":");
        const saved = io.checkpoints.get(key);
        if (saved && saved !== "split") {
            sourceBatches.push(responses.map((row) => row.ref));
            evidence.push(...saved);
            return;
        }
        if (saved !== "split") {
            try {
                const result = extraction.parse(
                    await io.generate({ stage: "extract", responses }),
                );
                const byRef = new Map(responses.map((r) => [r.ref, r]));
                for (const row of result) {
                    const source = byRef.get(row.ref);
                    if (
                        !source ||
                        row.findings.some(
                            (f) =>
                                !source.fields[f.field]?.value.includes(
                                    f.quote,
                                ),
                        )
                    )
                        throw new GenerationError("invalid");
                    byRef.delete(row.ref);
                }
                if (byRef.size) throw new GenerationError("too_large");
                await io.checkpoint(key, result);
                sourceBatches.push(responses.map((row) => row.ref));
                evidence.push(...result);
                return;
            } catch (e) {
                if (
                    !(
                        e instanceof GenerationError && e.reason === "too_large"
                    ) ||
                    responses.length === 1
                )
                    throw e;
                await io.checkpoint(key, "split");
            }
        }
        const middle = Math.ceil(responses.length / 2);
        await extract(responses.slice(0, middle));
        await extract(responses.slice(middle));
    }
    let pending: GatheringResponseInput[] = [];
    let bytes = 2;
    for (let start = 0; start < io.responseCount; start += 32) {
        const refs = Array.from(
            { length: Math.min(32, io.responseCount - start) },
            (_, i) => start + i,
        );
        for (const response of await io.read(refs)) {
            const size = Buffer.byteLength(JSON.stringify(response)) + 1;
            // The packing target leaves room for other inputs. A large singleton
            // can still fit: the provider checks the complete serialized turn.
            if (pending.length && bytes + size > inputBudgetBytes) {
                await extract(pending);
                pending = [];
                bytes = 2;
            }
            pending.push(response);
            bytes += size;
        }
    }
    if (pending.length) await extract(pending);
    return { evidence, sourceBatches };
}

type Verdict = ReturnType<typeof checks.parse>[number];
async function checkCandidates({
    io,
    candidates,
}: {
    io: GenerationIO;
    candidates: Candidate[];
}) {
    const verified: { candidate: Candidate; verdict: Verdict }[] = [];
    async function checkGroup(
        group: Candidate[],
        sources: GatheringResponseInput[],
    ): Promise<void> {
        const refs = new Set(group.flatMap((c) => c.refs));
        const responses = sources.filter((row) => refs.has(row.ref));
        try {
            const results = checks.parse(
                await io.generate({
                    stage: "check",
                    candidates: group,
                    responses,
                }),
            );
            const byIndex = new Map(results.map((row) => [row.index, row]));
            if (results.length !== group.length)
                throw new GenerationError("invalid");
            for (const [index, candidate] of group.entries()) {
                const verdict = byIndex.get(index);
                if (!verdict) throw new GenerationError("invalid");
                verified.push({ candidate, verdict });
            }
        } catch (error) {
            if (
                !(
                    error instanceof GenerationError &&
                    error.reason === "too_large" &&
                    group.length > 1
                )
            )
                throw error;
            const mid = Math.ceil(group.length / 2);
            await checkGroup(group.slice(0, mid), responses);
            await checkGroup(group.slice(mid), responses);
        }
    }
    for (let start = 0; start < candidates.length; start += 8) {
        const group = candidates.slice(start, start + 8);
        const refs = [...new Set(group.flatMap((c) => c.refs))];
        await checkGroup(group, await io.read(refs));
    }
    return verified;
}

export async function generateSeedSuggestions(io: GenerationIO) {
    const { evidence, sourceBatches } = await extractResponses(io);
    function candidates(raw: unknown, refs: Set<number>) {
        const result = shortlist.parse(raw);
        if (result.some((c) => c.refs.some((ref) => !refs.has(ref))))
            throw new GenerationError("invalid");
        return result;
    }
    const manualKeys = new Set(io.manual.map(getSeedOpinionComparisonKey));
    function unique(rows: Candidate[]) {
        const keys = new Set(manualKeys);
        return rows.filter((c) => {
            const key = getSeedOpinionComparisonKey(c.text);
            if (keys.has(key)) return false;
            keys.add(key);
            return true;
        });
    }
    async function write(
        rows: Extraction | Candidate[],
        repair?: { candidate: Candidate; verdict: Verdict },
    ) {
        const refs = new Set(
            rows.flatMap((row) => ("ref" in row ? [row.ref] : row.refs)),
        );
        return candidates(
            await io.generate({
                stage: "write",
                evidence: rows,
                manual: io.manual,
                repair,
            }),
            refs,
        );
    }
    async function writeBatchShortlists(groups: (Extraction | Candidate[])[]) {
        const shortlists: Candidate[][] = [];
        async function writeGroup(
            group: Extraction | Candidate[],
        ): Promise<void> {
            try {
                shortlists.push(await write(group));
            } catch (error) {
                if (
                    !(error instanceof GenerationError) ||
                    error.reason !== "too_large" ||
                    group.length === 1
                )
                    throw error;
                // Even when the input fits, Bedrock can truncate the reply.
                const middle = Math.ceil(group.length / 2);
                await writeGroup(group.slice(0, middle));
                await writeGroup(group.slice(middle));
            }
        }
        for (const group of groups) await writeGroup(group);
        return shortlists;
    }
    async function mergeShortlists(
        shortlists: Candidate[][],
    ): Promise<Candidate[]> {
        let candidates = unique(shortlists.flat());
        while (shortlists.length > 1) {
            shortlists = await writeBatchShortlists(
                groupsWithinBudget(candidates),
            );
            const merged = unique(shortlists.flat());
            if (
                shortlists.length > 1 &&
                merged.length >= candidates.length &&
                Buffer.byteLength(JSON.stringify(merged)) >=
                    Buffer.byteLength(JSON.stringify(candidates))
            )
                throw new GenerationError("too_large");
            candidates = merged;
        }
        return candidates;
    }
    const batchShortlists = await writeBatchShortlists(
        groupsWithinBudget(evidence.filter((r) => r.findings.length)),
    );
    let result = await mergeShortlists(batchShortlists);
    const missed: Candidate[] = [];
    async function findOmissions(
        responses: GatheringResponseInput[],
    ): Promise<void> {
        try {
            const additions = candidates(
                await io.generate({
                    stage: "omissions",
                    responses,
                    candidates: result,
                    manual: io.manual,
                }),
                new Set(responses.map((response) => response.ref)),
            );
            missed.push(...additions);
        } catch (error) {
            if (
                !(
                    error instanceof GenerationError &&
                    error.reason === "too_large" &&
                    responses.length > 1
                )
            )
                throw error;
            const middle = Math.ceil(responses.length / 2);
            await findOmissions(responses.slice(0, middle));
            await findOmissions(responses.slice(middle));
        }
    }
    for (const refs of sourceBatches) {
        await findOmissions(await io.read(refs));
    }
    if (missed.length) {
        const combined = unique([...result, ...missed]);
        if (combined.length > result.length) {
            result = await mergeShortlists(
                await writeBatchShortlists(groupsWithinBudget(combined)),
            );
        }
    }
    const verified = [];
    let omittedCandidates = 0;
    const supported = (v: Verdict) =>
        v.support === "supported" && v.judgments === "one";
    for (const { candidate, verdict } of await checkCandidates({
        io,
        candidates: result,
    })) {
        if (supported(verdict)) verified.push(candidate);
        else {
            const originals = evidence.filter((row) =>
                candidate.refs.includes(row.ref),
            );
            const repaired = await write(originals, { candidate, verdict });
            if (repaired.length > 1) throw new GenerationError("invalid");
            const fixed = (
                await checkCandidates({ io, candidates: repaired })
            ).at(0);
            if (fixed && supported(fixed.verdict))
                verified.push(fixed.candidate);
            else omittedCandidates++;
        }
    }
    return { texts: unique(verified).map((c) => c.text), omittedCandidates };
}
