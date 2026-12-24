import { z } from "zod";
import { sharedConfigSchema } from "@/shared-backend/config.js";
import { simulationScenario } from "../runtimeProviders.js";
import { amazonErgo } from "../service/aiPricing.js";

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
            NODE_ENV: z.enum(["staging", "production"]),
            AGORA_DEV_MODE: z.literal("false").optional(),
            GATHERING_TO_POLIS_SCENARIO: z.never().optional(),
            GATHERING_TO_POLIS_REGION: z
                .string()
                .trim()
                .min(1)
                .default(amazonErgo.region),
            GATHERING_TO_POLIS_CHECK_REGION: z
                .string()
                .trim()
                .min(1)
                .default(amazonErgo.region),
        }),
    ],
);
