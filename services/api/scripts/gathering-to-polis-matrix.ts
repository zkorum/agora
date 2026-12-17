import { createGenerationBudget } from "../src/gathering-to-polis-worker/budget.js";
import { measureTurn } from "../src/gathering-to-polis-worker/converseInput.js";
import { generateSeedSuggestions } from "../src/gathering-to-polis-worker/generate.js";
import {
    GenerationError,
    type Context,
    type GatheringResponseInput,
    type GenerationRequest,
} from "../src/gathering-to-polis-worker/protocol.js";
import { createSimulatedProvider } from "../src/gathering-to-polis-worker/simulator.js";
import { generationLimits } from "../src/service/gatheringToPolisGeneration.js";
import {
    aiPrice,
    dispatchMicros,
    mistralLarge3,
    qwen3,
    usageMicros,
} from "../src/service/aiPricing.js";
import { simulatedAiPolicy } from "../src/service/aiBudget.js";
import { MAX_GATHERING_TEXT_LENGTH } from "../src/shared/gatheringLimits.js";

const context: Context = {
    protocol: 1,
    provider: "simulated",
    model: mistralLarge3.model,
    checkModel: qwen3.model,
    sourceTitle: "How should the crossing change?",
    sourceBody: null,
    language: "en",
};

const samples = {
    en: "Light the crossing only if the lamps are shielded. ",
    fr: "Éclairer le passage seulement si les lampes sont protégées. ",
    ja: "遮光板を設置する場合に限り、横断歩道を照らしてください。",
    ar: "أضيئوا المعبر فقط إذا كانت المصابيح مزودة بحواجز للضوء. ",
};
interface Shape {
    count: number;
    fields: number;
    codePoints: number;
    language: keyof typeof samples | "mixed";
}

// Equal total answer lengths, varying only the factor under comparison.
// The prefix keeps the canned writer from deduplicating the entire workload.
function fixture({ count, fields, codePoints, language }: Shape) {
    const mixed = Object.values(samples);
    return Array.from({ length: count }, (_, ref): GatheringResponseInput => {
        const sample =
            language === "mixed"
                ? mixed[ref % mixed.length]
                : samples[language];
        const text = `${String(ref + 1)}: ${sample.repeat(Math.ceil(codePoints / sample.length))}`;
        const points = Array.from(text);
        return {
            ref,
            fields: Array.from({ length: fields }, (_, i) => ({
                label: `Field ${String(i + 1)}`,
                value: points
                    .slice(
                        Math.floor((i * codePoints) / fields),
                        Math.floor(((i + 1) * codePoints) / fields),
                    )
                    .join(""),
            })),
        };
    });
}

function counters() {
    return { calls: 0, reservedTokens: 0, simulatedMs: 0, simulatedMicros: 0 };
}

async function measure(shape: Shape) {
    const responses = fixture(shape);
    const generate = createSimulatedProvider("success");
    const signal = AbortSignal.timeout(120_000);
    const stages = {
        extract: counters(),
        write: counters(),
        omissions: counters(),
        check: counters(),
    };
    let calls = 0;
    let reservedTokens = 0;
    let simulatedMicros = 0;
    const writerPrice = aiPrice({
        model: context.model,
        region: mistralLarge3.region,
        simulated: true,
    });
    const checkerPrice = aiPrice({
        model: context.checkModel,
        region: qwen3.region,
        simulated: true,
    });
    if (!writerPrice || !checkerPrice)
        throw new Error("Missing simulated pricing");
    const budget = createGenerationBudget({
        context,
        manual: [],
        calls,
        writerPrice,
        checkerPrice,
    });
    let reads = 0;
    let responsesRead = 0;
    let checkpoints = 0;
    let checkpointBytes = 0;
    let stageReached: GenerationRequest["stage"] | "preflight" = "preflight";
    const read = (refs: number[]) => {
        reads++;
        responsesRead += refs.length;
        return Promise.resolve(refs.map((ref) => responses[ref]));
    };
    const cpu = process.cpuUsage();
    const start = performance.now();
    let result: Awaited<ReturnType<typeof generateSeedSuggestions>> | undefined;
    try {
        result = await generateSeedSuggestions({
            budget,
            responseCount: responses.length,
            manual: [],
            read,
            checkpoints: new Map(),
            checkpoint: (_key, value) => {
                checkpoints++;
                checkpointBytes += Buffer.byteLength(JSON.stringify(value));
                return Promise.resolve();
            },
            generate: async (request) => {
                stageReached = request.stage;
                const stage = stages[request.stage];
                const turnStart = performance.now();
                try {
                    return await generate({
                        context,
                        request,
                        attempt: 1,
                        signal,
                        read,
                        reserve: (input) => {
                            signal.throwIfAborted();
                            const { tokens, inputBytes } = measureTurn(input);
                            const price =
                                request.stage === "check"
                                    ? checkerPrice
                                    : writerPrice;
                            const planned =
                                budget.dispatch(request.stage) +
                                dispatchMicros({
                                    price,
                                    bytes: inputBytes,
                                    maxTokens: input.inferenceConfig.maxTokens,
                                });
                            if (
                                simulatedMicros + planned >
                                simulatedAiPolicy.operationMicros
                            )
                                throw new GenerationError("limit");
                            calls++;
                            reservedTokens += tokens;
                            stage.calls++;
                            stage.reservedTokens += tokens;
                            return Promise.resolve((usage) => {
                                const cost = usageMicros({ price, usage });
                                if (cost === undefined)
                                    throw new Error("Simulator omitted usage");
                                stage.simulatedMicros += cost;
                                simulatedMicros += cost;
                                return Promise.resolve();
                            });
                        },
                    });
                } finally {
                    stage.simulatedMs += performance.now() - turnStart;
                }
            },
        });
    } catch (error) {
        if (!(error instanceof GenerationError && error.reason === "limit"))
            throw error;
    }
    const elapsedMs = performance.now() - start;
    const { user, system } = process.cpuUsage(cpu);
    return {
        ...shape,
        sourceBytes: Buffer.byteLength(JSON.stringify(responses)),
        status: result ? "completed" : "budget_exhausted",
        blockedStage: result ? undefined : stageReached,
        suggestions: result?.texts.length,
        calls,
        reservedTokens,
        simulatedMicros,
        stages,
        reads,
        responsesRead,
        checkpoints,
        checkpointBytes,
        elapsedMs,
        cpuMs: (user + system) / 1000,
    };
}

export async function runSimulationMatrix() {
    const rows = [];
    for (const count of [10, 100, 1000]) {
        const base: Shape = {
            count,
            fields: 1,
            codePoints: 250,
            language: "en",
        };
        for (const codePoints of [50, 250, 1000, MAX_GATHERING_TEXT_LENGTH])
            rows.push(await measure({ ...base, codePoints }));
        for (const fields of [3, 6])
            rows.push(await measure({ ...base, fields }));
        for (const language of ["fr", "ja", "ar", "mixed"] as const)
            rows.push(await measure({ ...base, language }));
    }
    process.stdout.write(
        JSON.stringify({
            provider: "simulated",
            limits: {
                ...generationLimits,
                operationMicros: simulatedAiPolicy.operationMicros,
            },
            rows,
            processPeakRssKiB: process.resourceUsage().maxRSS,
        }) + "\n",
    );
}
