import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { zeroTokenUsage } from "../service/aiBudget.js";
import { buildConverseInput } from "./converseInput.js";
import {
    GenerationError,
    type GenerationProvider,
    type Candidate,
} from "./protocol.js";

export const simulationScenario = z.enum([
    "success",
    "empty",
    "slow",
    "retry-then-success",
    "unknown-outcome",
    "always-retry",
    "invalid-output",
    "truncated",
    "permanent-failure",
]);
export function createSimulatedProvider(
    scenario: z.infer<typeof simulationScenario>,
): GenerationProvider {
    return async ({ context, request, attempt, signal, reserve }) => {
        const input = buildConverseInput({ context, request });
        const settle = await reserve(input);
        if (
            signal.aborted ||
            scenario === "permanent-failure" ||
            scenario === "always-retry" ||
            (scenario === "retry-then-success" && attempt === 1)
        ) {
            await settle?.(zeroTokenUsage);
            signal.throwIfAborted();
            throw new GenerationError(
                scenario === "permanent-failure"
                    ? "configuration"
                    : "transient",
            );
        }
        if (scenario === "slow") await sleep(3000, undefined, { signal });
        if (
            settle &&
            !(
                scenario === "unknown-outcome" &&
                request.stage === "write" &&
                attempt === 1
            )
        ) {
            const inputTokens = Math.ceil(
                Buffer.byteLength(JSON.stringify(input)) / 3,
            );
            const outputTokens = Math.min(4096, Math.ceil(inputTokens / 3));
            await settle({
                inputTokens,
                outputTokens,
                totalTokens: inputTokens + outputTokens,
            });
        }
        if (scenario === "invalid-output") return { invalid: true };
        if (request.stage === "extract") {
            if (scenario === "truncated" && request.responses.length > 1)
                throw new GenerationError("too_large");
            return request.responses.map(({ ref, fields }) => {
                const field = fields.findIndex(
                    (f) => f.value.trim().length > 0,
                );
                const quote =
                    field < 0
                        ? ""
                        : Array.from(fields[field].value.trim())
                              .slice(0, 200)
                              .join("");
                return {
                    ref,
                    findings:
                        !quote || scenario === "empty"
                            ? []
                            : [{ field, quote, choice: quote }],
                };
            });
        }
        if (request.stage === "write") {
            if (scenario === "unknown-outcome" && attempt === 1)
                throw new GenerationError("transient");
            const candidates: Candidate[] = [];
            for (const row of request.evidence) {
                if ("text" in row) candidates.push(row);
                else
                    for (const f of row.findings)
                        candidates.push({ text: f.choice, refs: [row.ref] });
            }
            return candidates.slice(0, 15);
        }
        if (request.stage === "omissions") return [];
        return request.candidates.map((_, index) => ({
            index,
            support: "supported",
            judgments: "one",
        }));
    };
}
