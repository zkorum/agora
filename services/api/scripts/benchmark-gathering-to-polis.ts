import "dotenv/config";
import { parseArgs } from "node:util";
import { z } from "zod";
import { generateSeedSuggestions } from "../src/gathering-to-polis-worker/generate.js";
import {
    createBedrockProvider,
    type BedrockUsage,
} from "../src/gathering-to-polis-worker/provider.js";
import { createSimulatedProvider } from "../src/gathering-to-polis-worker/simulator.js";
import { tokenReservation } from "../src/gathering-to-polis-worker/converseInput.js";
import { runSimulationMatrix } from "./gathering-to-polis-matrix.js";
import {
    libraryManual,
    libraryResponses,
    libraryRubric,
} from "./gathering-to-polis-library.js";
import type {
    Context,
    GatheringResponseInput,
    GenerationRequest,
} from "../src/gathering-to-polis-worker/protocol.js";

// The rubric is fixed independently of the output and is never sent to the model.
const transportRubric = [
    "Prioritize rural routes for evening service; do not make other routes ineligible.",
    "Extend the trial only if the late connections actually run. Ridership alone is insufficient.",
    "Retain the minority preference for a morning trip instead of a later last bus when only one can be funded. Do not present this as opposition to all evening service.",
    "Keep an independent objection to transferring the cost to riders.",
    "Do not convert an observation about an unreadable map into support for any timetable.",
];
const transportResponses: GatheringResponseInput[] = [
    {
        ref: 0,
        fields: [
            {
                label: "Current problem",
                value: "The advertised last departure is not the end of a journey. A rider who needs to change buses can leave on time and still miss the connection. Our trial counted passengers boarding the first bus. It did not record whether they arrived at the interchange in time for the second. One busy first leg could therefore look like a success even if every connecting passenger was stranded.",
            },
            {
                label: "Proposed policy",
                value: "Start the evening-service trial on rural routes first because there is no alternative after the last departure. Urban routes should still be eligible in the second round. At the end of the trial, extend evening service only if dispatch records show that the promised late connections actually ran. High boardings by themselves are not a reason to extend it.",
            },
            {
                label: "Implementation",
                value: "Use dispatch records to distinguish the connecting bus actually running from simply appearing in the published timetable. Compare the date of the first trip to the connecting trip even when that connection leaves after midnight. Otherwise a Friday evening passenger would appear to have travelled on two unrelated days.",
            },
        ],
    },
    {
        ref: 1,
        fields: [
            {
                label: "Experience",
                value: "I work the first shift at a bakery. The timetable shows my stop has service every day. That is true, but the first bus does not get to the shop before the ovens need to be switched on. The late bus was full when I took it home once, so I understand why evening passengers are asking for another departure. Counting the people who already travel in the morning will miss those of us who start too early to use the existing route.",
            },
            {
                label: "My preference",
                value: "If the budget pays for only one extra trip, I would spend it on an earlier morning departure instead of a later last bus. I would use both changes if the budget stretched to two. I am not proposing that the existing evening bus be cut to fund the morning service.",
            },
        ],
    },
    {
        ref: 2,
        fields: [
            {
                label: "Concern",
                value: "I object to raising passenger fares to pay for the trial, whichever timetable is chosen.",
            },
        ],
    },
    {
        ref: 3,
        fields: [
            {
                label: "Experience",
                value: "I could not read the route map at the stop. I have no preference about these timetables.",
            },
        ],
    },
];

const {
    values: { bedrock, matrix, library },
} = parseArgs({
    options: {
        bedrock: { type: "boolean", default: false },
        matrix: { type: "boolean", default: false },
        library: { type: "boolean", default: false },
    },
});
if (matrix && (bedrock || library)) throw new Error("Use --matrix alone");
if (bedrock && library)
    throw new Error("The library exercise is simulation-only");
if (matrix) {
    await runSimulationMatrix();
} else {
    await runQualityBenchmark();
}

async function runQualityBenchmark() {
    const responses = library ? libraryResponses : transportResponses;
    const rubric = library ? libraryRubric : transportRubric;
    const live = bedrock
        ? z
              .object({
                  AI_SUGGESTIONS_BEDROCK_REGION: z.string().trim().min(1),
                  AI_SUGGESTIONS_BEDROCK_MODEL_ID: z.string().trim().min(1),
                  GATHERING_TO_POLIS_CHECK_MODEL: z.string().trim().min(1),
                  GATHERING_TO_POLIS_CHECK_REGION: z.string().trim().min(1),
              })
              .parse(process.env)
        : undefined;
    type Stage = GenerationRequest["stage"];
    const usage: (BedrockUsage & { stage: Stage })[] = [];
    const reservations: { stage: Stage; tokens: number }[] = [];
    // The provider reports usage inline during each sequential turn, including rereads.
    let stage: Stage;
    const remote = live
        ? createBedrockProvider({
              regions: {
                  writer: live.AI_SUGGESTIONS_BEDROCK_REGION,
                  checker: live.GATHERING_TO_POLIS_CHECK_REGION,
              },
              onUsage: (row) => usage.push({ ...row, stage }),
          })
        : undefined;
    const generate = remote?.generate ?? createSimulatedProvider("success");
    const context: Context = {
        protocol: 1,
        provider: live ? "bedrock" : "simulated",
        model: live?.AI_SUGGESTIONS_BEDROCK_MODEL_ID ?? "simulated",
        checkModel: live?.GATHERING_TO_POLIS_CHECK_MODEL ?? "simulated",
        sourceTitle: library
            ? "Library opening hours"
            : "Transport experiences",
        sourceBody: null,
        language: "en",
    };
    const started = performance.now();
    const signal = AbortSignal.timeout(120_000);
    let calls = 0;
    let reservedTokens = 0;
    const byRef = new Map(
        responses.map((response) => [response.ref, response]),
    );
    const read = (refs: number[]) =>
        Promise.resolve(
            refs.map((ref) => {
                const response = byRef.get(ref);
                if (!response)
                    throw new Error("Unknown benchmark response reference");
                return response;
            }),
        );
    let result: Awaited<ReturnType<typeof generateSeedSuggestions>> | undefined;
    try {
        result = await generateSeedSuggestions({
            responseCount: responses.length,
            manual: library ? libraryManual : [],
            read,
            checkpoints: new Map(),
            checkpoint: () => Promise.resolve(),
            generate: async (request) => {
                stage = request.stage;
                return await generate({
                    context,
                    request,
                    attempt: 1,
                    signal,
                    read,
                    reserve: (input) => {
                        signal.throwIfAborted();
                        const tokens = tokenReservation(input);
                        if (calls >= 24 || reservedTokens + tokens > 200_000)
                            throw new Error("Benchmark allowance exhausted");
                        calls++;
                        reservedTokens += tokens;
                        reservations.push({ stage, tokens });
                        return Promise.resolve(undefined);
                    },
                });
            },
        });
    } catch {
        process.stderr.write("Benchmark did not complete.\n");
        process.exitCode = 1;
    } finally {
        remote?.close();
        process.stdout.write(
            JSON.stringify(
                {
                    status: result ? "completed" : "failed",
                    rubric,
                    ...result,
                    provider: context.provider,
                    regions: remote?.regions,
                    calls,
                    reservedTokens,
                    reservations,
                    elapsedMs: Math.round(performance.now() - started),
                    usage,
                },
                null,
                2,
            ) + "\n",
        );
    }
}
