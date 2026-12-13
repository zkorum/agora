import { setTimeout as sleep } from "node:timers/promises";
import type { SeedSuggestionSource } from "./seedSuggestionModel.js";

export function createSimulatedSeedSuggestionSource({
    slowDelayMs = 5000,
}: { slowDelayMs?: number } = {}): SeedSuggestionSource {
    return {
        name: "simulated",
        async generate({
            conversationTitle,
            existingStatements,
            targetCount,
            signal,
        }) {
            if (signal?.aborted) return { success: false, reason: "cancelled" };
            const title = conversationTitle.toLowerCase();
            if (title.includes("simulate:failure"))
                return { success: false, reason: "model_failure" };
            if (title.includes("simulate:not-confident"))
                return {
                    success: true,
                    answer: {
                        confidence: false,
                        userFeedback:
                            "Simulated tip: say who this question is for and what you would like participants to propose.",
                        statements: [],
                    },
                };
            if (title.includes("simulate:slow")) {
                try {
                    await sleep(slowDelayMs, undefined, { signal });
                } catch (error) {
                    if (signal?.aborted)
                        return { success: false, reason: "cancelled" };
                    throw error;
                }
            }
            return {
                success: true,
                answer: {
                    confidence: true,
                    userFeedback: "",
                    statements: Array.from(
                        { length: targetCount },
                        (_, index) =>
                            `Simulated suggestion ${String(existingStatements.length + 1 + index)}: a placeholder statement to agree or disagree with.`,
                    ),
                },
            };
        },
    };
}
