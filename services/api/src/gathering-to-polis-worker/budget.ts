import { generationLimits } from "../service/gatheringToPolisGeneration.js";
import { buildConverseInput, tokenReservation } from "./converseInput.js";
import {
    GenerationError,
    createBatchSizer,
    type Candidate,
    type Context,
    type Extraction,
    type GatheringResponseInput,
    type GenerationRequest,
} from "./protocol.js";

// Only count work that cannot be skipped. Splits, repairs, tool calls and
// additional merge rounds can increase the cost; the lease still meters
// every actual dispatch, including on a reclaimed job.
export function createGenerationBudget({
    context,
    manual,
    calls,
    reservedTokens,
}: {
    context: Context;
    manual: string[];
    calls: number;
    reservedTokens: number;
}) {
    let remainingCalls = generationLimits.calls - calls;
    let remainingTokens = generationLimits.reservedTokens - reservedTokens;
    let auditCount = 0;
    let shortlistTokens = 0;
    let writingTokens = 0;
    let writingCalls = 0;
    const startsWriterGroup = createBatchSizer();

    function cost(request: GenerationRequest) {
        return tokenReservation(buildConverseInput({ context, request }), {
            planning: true,
        });
    }

    function check() {
        if (
            remainingCalls < writingCalls ||
            remainingTokens < auditCount * shortlistTokens + writingTokens
        )
            throw new GenerationError("limit");
    }

    function debit(tokens: number) {
        remainingCalls--;
        remainingTokens -= tokens;
        check();
    }

    // Keep later batches in the lower bound while an earlier batch may
    // split or request another turn. Release only the turn about to run;
    // dispatch charges its actual size before the lease reserves it.
    function planTurn(request: GenerationRequest) {
        const tokens = cost(request);
        debit(tokens);
        return () => {
            remainingCalls++;
            remainingTokens += tokens;
        };
    }

    return {
        dispatch: debit,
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
                    writingTokens += cost({
                        stage: "write",
                        evidence: [],
                        manual,
                    });
                } else writingTokens++; // comma between rows
                writingTokens += embeddedBytes(row);
            }
            check();
        },
        beginWriting() {
            writingTokens = 0;
            writingCalls = 0;
        },
        beginOmissions(candidates: Candidate[]) {
            // Every batch receives the same shortlist in place of [].
            shortlistTokens = embeddedBytes(candidates) - 2;
            check();
        },
    };
}

// The request is itself a JSON string inside the Converse message.
function embeddedBytes(value: Extraction[number] | Candidate[]) {
    return Buffer.byteLength(JSON.stringify(JSON.stringify(value))) - 2;
}
