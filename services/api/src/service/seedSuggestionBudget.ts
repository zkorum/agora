import type { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    aiLimit,
    releaseAiHold,
    reserveAi,
    settleAi,
    zeroTokenUsage,
} from "./aiBudget.js";
import { aiPrice, dispatchMicros } from "./aiPricing.js";
import { createSeedSuggestionSource } from "./seedSuggestion.js";
import {
    createBedrockConverse,
    MAX_OUTPUT_TOKENS,
    type SeedSuggestionSource,
} from "./seedSuggestionModel.js";

// Bind attribution once per user action. Explicit timeout retries use the
// same operation but reserve a separate attempt before sending to Bedrock.
export function createBudgetedSeedSource({
    database,
    client,
    region,
    modelId,
    systemPrompt,
    temperature,
    timeoutMs,
    logError,
}: {
    database: PostgresJsDatabase;
    client: BedrockRuntimeClient | undefined;
    region: string;
    modelId: string;
    systemPrompt: string | undefined;
    temperature: number;
    timeoutMs: number;
    logError: (error: unknown) => void;
}) {
    const db = getPrimaryDatabase(database);
    const provider = client ? "bedrock" : "simulated";
    const price = aiPrice({ model: modelId, region, simulated: !client });
    return ({
        userId,
        operationId,
    }: {
        userId: string;
        operationId: string;
    }): SeedSuggestionSource => {
        let admitted = false;
        async function reserve(bytes: number) {
            if (!price) throw aiLimit("platform_limit");
            const reserveMicros = dispatchMicros({
                price,
                bytes,
                maxTokens: MAX_OUTPUT_TOKENS,
            });
            const id = await db.transaction(
                async (tx) =>
                    await reserveAi({
                        tx,
                        dispatch: {
                            operationId,
                            userId,
                            provider,
                            stage: "seed",
                            model: modelId,
                            region,
                            reserveMicros,
                            futureMicros: 0,
                        },
                    }),
                { isolationLevel: "read committed" },
            );
            admitted = true;
            return settleAi({ database: db, price, id });
        }
        const source = client
            ? createSeedSuggestionSource({
                  source: "bedrock",
                  modelId,
                  temperature,
                  systemPrompt,
                  timeoutMs,
                  logError,
                  converse: createBedrockConverse({ client, reserve, region }),
              })
            : createSeedSuggestionSource({ source: "simulated" });
        return {
            name: provider,
            async generate(input) {
                try {
                    if (client) return await source.generate(input);
                    const bytes = Buffer.byteLength(JSON.stringify(input));
                    const settle = await reserve(bytes);
                    const result = await source.generate(input);
                    if (!result.success) {
                        await settle(zeroTokenUsage);
                        return result;
                    }
                    const inputTokens = Math.ceil(bytes / 3);
                    const outputTokens = Math.ceil(
                        Buffer.byteLength(JSON.stringify(result)) / 3,
                    );
                    await settle({
                        inputTokens,
                        outputTokens,
                        totalTokens: inputTokens + outputTokens,
                    });
                    return result;
                } finally {
                    if (admitted) {
                        try {
                            await db.transaction(async (tx) => {
                                await releaseAiHold({ tx, ids: [operationId] });
                            });
                        } catch (error) {
                            // A short expiry also releases the hold after a crash.
                            logError(error);
                        }
                    }
                }
            },
        };
    };
}
