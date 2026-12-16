import "dotenv/config";
import pino from "pino";
import { createManagedPostgresDatabase } from "@/shared-backend/db.js";
import { createLogPrivacy } from "@/shared-backend/logPrivacy.js";
import { gatheringToPolisWorkerConfig } from "./config.js";
import { createSimulatedProvider } from "../runtimeProviders.js";
import { createBedrockProvider } from "./provider.js";
import { createGatheringToPolisWorker } from "./worker.js";
import { logMessageTemplates } from "../logging/messages.js";

const privacy = createLogPrivacy({
    sourceRoot: new URL("./", import.meta.url),
    messageTemplates: logMessageTemplates,
});
const log = pino(privacy.options);
async function runWorker() {
    const config = gatheringToPolisWorkerConfig.parse(process.env);
    const provider =
        config.GATHERING_TO_POLIS_PROVIDER === "bedrock"
            ? createBedrockProvider({
                  region: config.AI_SUGGESTIONS_BEDROCK_REGION,
              })
            : {
                  generate: createSimulatedProvider(
                      config.GATHERING_TO_POLIS_SCENARIO,
                  ),
                  close: undefined,
              };
    const shutdown = new AbortController();
    const stop = () => {
        shutdown.abort();
    };
    try {
        const database = await createManagedPostgresDatabase({ config, log });
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        try {
            log.info("Gathering-to-Polis worker started");
            await createGatheringToPolisWorker({
                database: database.db,
                provider: provider.generate,
                providerKind: config.GATHERING_TO_POLIS_PROVIDER,
                region:
                    config.GATHERING_TO_POLIS_PROVIDER === "bedrock"
                        ? config.AI_SUGGESTIONS_BEDROCK_REGION
                        : undefined,
                signal: shutdown.signal,
                onEvent: (gatheringToPolis) => {
                    log.info(
                        { gatheringToPolis },
                        "Gathering-to-Polis generation",
                    );
                },
            }).run();
        } finally {
            process.off("SIGINT", stop);
            process.off("SIGTERM", stop);
            await database.close();
        }
    } finally {
        provider.close?.();
    }
}
try {
    await runWorker();
} catch {
    log.error("Gathering-to-Polis worker stopped unexpectedly");
    process.exitCode = 1;
}
