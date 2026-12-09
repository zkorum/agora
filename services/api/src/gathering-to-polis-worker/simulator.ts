import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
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
        await reserve(buildConverseInput({ context, request }));
        if (scenario === "slow") await sleep(3000, undefined, { signal });
        if (
            scenario === "always-retry" ||
            (scenario === "retry-then-success" && attempt === 1)
        )
            throw new GenerationError("transient");
        if (scenario === "permanent-failure")
            throw new GenerationError("configuration");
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
            return candidates.slice(0, 20);
        }
        if (request.stage === "omissions") return [];
        return request.candidates.map((_, index) => ({
            index,
            support: "supported",
            judgments: "one",
        }));
    };
}
