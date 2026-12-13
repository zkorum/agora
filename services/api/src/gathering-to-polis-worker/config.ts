import { z } from "zod";
import { sharedConfigSchema } from "@/shared-backend/config.js";
import { simulationScenario } from "../runtimeProviders.js";

export const gatheringToPolisWorkerConfig = z.discriminatedUnion(
    "GATHERING_TO_POLIS_PROVIDER",
    [
        sharedConfigSchema.extend({
            GATHERING_TO_POLIS_PROVIDER: z.literal("simulated"),
            NODE_ENV: z.literal("development"),
            AGORA_DEV_MODE: z.literal("true"),
            GATHERING_TO_POLIS_SCENARIO: simulationScenario,
        }),
        sharedConfigSchema.extend({
            GATHERING_TO_POLIS_PROVIDER: z.literal("bedrock"),
            GATHERING_TO_POLIS_SCENARIO: z.never().optional(),
            AI_SUGGESTIONS_BEDROCK_REGION: z
                .string()
                .trim()
                .min(1)
                .default("us-east-1"),
        }),
    ],
);
