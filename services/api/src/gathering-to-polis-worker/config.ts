import { z } from "zod";
import { sharedConfigSchema } from "@/shared-backend/config.js";
import { simulationScenario } from "./simulator.js";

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
            GATHERING_TO_POLIS_ALLOW_PRIVATE: z
                .enum(["true", "false"])
                .default("false"),
            AI_SUGGESTIONS_BEDROCK_REGION: z
                .string()
                .min(1)
                .default("us-east-1"),
        }),
    ],
);
