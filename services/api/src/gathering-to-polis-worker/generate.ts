import { getSeedOpinionComparisonKey } from "@/shared/seedOpinions.js";
import type { createGenerationBudget } from "./budget.js";
import {
    checks,
    extraction,
    groupsWithinBudget,
    createBatchSizer,
    GenerationError,
    InvalidGenerationOutput,
    parseModelOutput,
    shortlist,
    type Candidate,
    type BatchCheckpoint,
    type Extraction,
    type GenerationRequest,
    type GatheringResponseInput,
} from "./protocol.js";

type GenerationBudget = ReturnType<typeof createGenerationBudget>;
interface GenerationIO {
    budget?: GenerationBudget;
    responseCount: number;
    manual: string[];
    read: (refs: number[]) => Promise<GatheringResponseInput[]>;
    generate: (request: GenerationRequest) => Promise<unknown>;
    checkpoints: ReadonlyMap<string, BatchCheckpoint>;
    checkpoint: (key: string, value: BatchCheckpoint) => Promise<void>;
}

async function extractResponses(io: GenerationIO) {
    const evidence: Extraction = [];
    const sourceBatches: { refs: number[]; releaseAudit?: () => void }[] = [];
    // Size the mandatory passes before the first dispatch. The budget caps
    // the buffered input; reuse the authorized reads rather than scanning twice.
    interface Batch {
        responses: GatheringResponseInput[];
        key: string;
        saved?: Extraction;
        plan?: ReturnType<GenerationBudget["plan"]>;
    }
    function plan(responses: GatheringResponseInput[]): Batch[] {
        const key = [
            responses[0].ref,
            responses[responses.length - 1].ref,
        ].join(":");
        const saved = io.checkpoints.get(key);
        if (saved === "split") return split(responses);
        return [
            {
                responses,
                key,
                saved,
                plan: io.budget?.plan({
                    responses,
                    saved: saved !== undefined,
                }),
            },
        ];
    }
    function split(responses: GatheringResponseInput[]): Batch[] {
        if (responses.length < 2) throw new GenerationError("too_large");
        const middle = Math.ceil(responses.length / 2);
        return [
            ...plan(responses.slice(0, middle)),
            ...plan(responses.slice(middle)),
        ];
    }
    async function extract({
        responses,
        key,
        saved,
        plan,
    }: Batch): Promise<void> {
        function collect(rows: Extraction) {
            io.budget?.includeEvidence(rows);
            sourceBatches.push({
                refs: responses.map((row) => row.ref),
                releaseAudit: plan?.releaseAudit,
            });
            evidence.push(...rows);
        }
        if (saved) {
            collect(saved);
            return;
        }
        plan?.start?.();
        try {
            const result = parseModelOutput({
                schema: extraction,
                value: await io.generate({ stage: "extract", responses }),
            });
            const byRef = new Map(responses.map((r) => [r.ref, r]));
            for (const row of result) {
                const source = byRef.get(row.ref);
                if (!source) throw new InvalidGenerationOutput("response_ref");
                for (const finding of row.findings) {
                    const field = source.fields.at(finding.field);
                    if (!field)
                        throw new InvalidGenerationOutput("field_index");
                    if (!field.value.includes(finding.quote))
                        throw new InvalidGenerationOutput("quote");
                }
                byRef.delete(row.ref);
            }
            if (byRef.size) throw new GenerationError("too_large");
            await io.checkpoint(key, result);
            collect(result);
            return;
        } catch (e) {
            if (
                !(e instanceof GenerationError && e.reason === "too_large") ||
                responses.length === 1
            )
                throw e;
            await io.checkpoint(key, "split");
        }
        plan?.releaseAudit();
        for (const child of split(responses)) await extract(child);
    }
    const batches: Batch[] = [];
    let pending: GatheringResponseInput[] = [];
    const startsGroup = createBatchSizer();
    for (let start = 0; start < io.responseCount; start += 32) {
        const refs = Array.from(
            { length: Math.min(32, io.responseCount - start) },
            (_, i) => start + i,
        );
        for (const response of await io.read(refs)) {
            if (startsGroup(response) && pending.length) {
                batches.push(...plan(pending));
                pending = [];
            }
            pending.push(response);
        }
    }
    if (pending.length) batches.push(...plan(pending));
    for (const batch of batches) await extract(batch);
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
    // Future groups must be checked, even before we reread their originals.
    // Count just their candidates so planning doesn't add any source reads.
    function planCheck(group: Candidate[]) {
        return io.budget?.planTurn({
            stage: "check",
            candidates: group,
            responses: [],
        });
    }
    async function checkGroup(
        group: Candidate[],
        sources: GatheringResponseInput[],
    ): Promise<void> {
        const refs = new Set(group.flatMap((c) => c.refs));
        const responses = sources.filter((row) => refs.has(row.ref));
        try {
            const results = parseModelOutput({
                schema: checks,
                value: await io.generate({
                    stage: "check",
                    candidates: group,
                    responses,
                }),
            });
            const byIndex = new Map(results.map((row) => [row.index, row]));
            if (results.length !== group.length)
                throw new InvalidGenerationOutput("verdict_index");
            for (const [index, candidate] of group.entries()) {
                const verdict = byIndex.get(index);
                if (!verdict)
                    throw new InvalidGenerationOutput("verdict_index");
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
            const rest = group.slice(mid);
            const start = planCheck(rest);
            await checkGroup(group.slice(0, mid), responses);
            start?.();
            await checkGroup(rest, responses);
        }
    }
    const pending = [];
    for (let offset = 0; offset < candidates.length; offset += 8) {
        const group = candidates.slice(offset, offset + 8);
        pending.push({
            group,
            start: offset === 0 ? undefined : planCheck(group),
        });
    }
    for (const { group, start } of pending) {
        start?.();
        const refs = [...new Set(group.flatMap((c) => c.refs))];
        await checkGroup(group, await io.read(refs));
    }
    return verified;
}

export async function generateSeedSuggestions(io: GenerationIO) {
    const { evidence, sourceBatches } = await extractResponses(io);
    function candidates(raw: unknown, refs: Set<number>) {
        const result = parseModelOutput({ schema: shortlist, value: raw });
        if (result.some((c) => c.refs.some((ref) => !refs.has(ref))))
            throw new InvalidGenerationOutput("response_ref");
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
        const pending = groups.map((evidence, index) => ({
            evidence,
            start:
                index === 0
                    ? undefined
                    : io.budget?.planTurn({
                          stage: "write",
                          evidence,
                          manual: io.manual,
                      }),
        }));
        for (const { evidence: group, start } of pending) {
            start?.();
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
                shortlists.push(
                    ...(await writeBatchShortlists([
                        group.slice(0, middle),
                        group.slice(middle),
                    ])),
                );
            }
        }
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
    io.budget?.beginWriting();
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
            const rest = responses.slice(middle);
            const start = io.budget?.planTurn({
                stage: "omissions",
                responses: rest,
                candidates: result,
                manual: io.manual,
            });
            await findOmissions(responses.slice(0, middle));
            start?.();
            await findOmissions(rest);
        }
    }
    io.budget?.beginOmissions(result);
    for (const { refs, releaseAudit } of sourceBatches) {
        releaseAudit?.();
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
