import { generationLimits } from "../service/gatheringToPolisGeneration.js";
import { buildConverseInput } from "./converseInput.js";
import type { AiPrice } from "../service/aiPricing.js";
import {
    GenerationError,
    createBatchSizer,
    type Candidate,
    type Context,
    type Extraction,
    type GatheringResponseInput,
    type GenerationRequest,
} from "./protocol.js";

// Call counts are mandatory work. Monetary amounts for future turns are
// forecasts; the lease authorizes and debits the next actual dispatch.
export function createGenerationBudget({
    context,
    manual,
    calls,
    writerPrice,
    checkerPrice,
}: {
    context: Context;
    manual: string[];
    calls: number;
    writerPrice: AiPrice;
    checkerPrice: AiPrice;
}) {
    let remainingCalls = generationLimits.calls - calls;
    let plannedMicros = 0;
    let auditCount = 0;
    let shortlistBytes = 0;
    let writingMicros = 0;
    let writingCalls = 0;
    let extracting = true;
    let verificationMicros = cost({
        stage: "check",
        responses: [],
        candidates: [],
    });
    const writerOverhead = cost({ stage: "write", evidence: [], manual });
    const startsWriterGroup = createBatchSizer();

    function cost(request: GenerationRequest) {
        const price = request.stage === "check" ? checkerPrice : writerPrice;
        const bytes = Buffer.byteLength(
            JSON.stringify(buildConverseInput({ context, request })),
        );
        // A forecast, never used to authorize the current turn. Extraction
        // generally generates more text than checking and omissions.
        return (
            (bytes / 3) * price.input +
            (request.stage === "extract" ? 2048 : 1024) * price.output
        );
    }

    function check() {
        if (remainingCalls < writingCalls) throw new GenerationError("limit");
    }

    function debit() {
        remainingCalls--;
        check();
    }

    // Keep later batches in the lower bound while an earlier batch may
    // split or request another turn. Release only the turn about to run;
    // dispatch charges its actual size before the lease reserves it.
    function planTurn(request: GenerationRequest) {
        const micros = cost(request);
        debit();
        plannedMicros += micros;
        return () => {
            remainingCalls++;
            plannedMicros -= micros;
        };
    }

    return {
        dispatch(stage: GenerationRequest["stage"]) {
            debit();
            // Forecast one synthesis and verification even before the first
            // finding arrives. Don't count these as mandatory calls: empty
            // evidence can legitimately skip both.
            if (stage === "check") verificationMicros = 0;
            const writing =
                extracting && writingCalls === 0
                    ? writerOverhead
                    : writingMicros;
            return Math.ceil(
                Math.max(
                    0,
                    plannedMicros +
                        writing +
                        verificationMicros +
                        ((auditCount * shortlistBytes) / 3) * writerPrice.input,
                ),
            );
        },
        planTurn,
        plan({
            responses,
            saved,
        }: {
            responses: GatheringResponseInput[];
            saved: boolean;
        }) {
            const start = saved
                ? undefined
                : planTurn({ stage: "extract", responses });
            auditCount++;
            const release = planTurn({
                stage: "omissions",
                responses,
                candidates: [],
                manual,
            });
            return {
                start,
                releaseAudit: () => {
                    auditCount--;
                    release();
                },
            };
        },
        includeEvidence(rows: Extraction) {
            // Appending evidence can't shrink the prefix already packed by
            // groupsWithinBudget. Count each populated row only once.
            for (const row of rows) {
                if (!row.findings.length) continue;
                if (startsWriterGroup(row)) {
                    writingCalls++;
                    writingMicros += writerOverhead;
                } else writingMicros += writerPrice.input / 3; // comma
                writingMicros += (embeddedBytes(row) / 3) * writerPrice.input;
            }
            check();
        },
        beginWriting() {
            extracting = false;
            writingMicros = 0;
            writingCalls = 0;
        },
        beginOmissions(candidates: Candidate[]) {
            // Every batch receives the same shortlist in place of [].
            shortlistBytes = embeddedBytes(candidates) - 2;
            check();
        },
    };
}

// The request is itself a JSON string inside the Converse message.
function embeddedBytes(value: Extraction[number] | Candidate[]) {
    return Buffer.byteLength(JSON.stringify(JSON.stringify(value))) - 2;
}
