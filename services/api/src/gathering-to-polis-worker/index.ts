import "../shared-backend/processFailure.js";
import "dotenv/config";
import pino from "pino";
import { createManagedPostgresDatabase } from "@/shared-backend/db.js";
import { createLogPrivacy } from "@/shared-backend/logPrivacy.js";
import { gatheringToPolisWorkerConfig } from "./config.js";
import { createSimulatedProvider } from "../runtimeProviders.js";
import { createBedrockProvider } from "./provider.js";
import { createGatheringToPolisWorker } from "./worker.js";
import { logMessageTemplates } from "../logging/messages.js";
import { logApiError } from "../logging/privacy.js";

const privacy = createLogPrivacy({
    sourceRoot: new URL("./", import.meta.url),
    messageTemplates: logMessageTemplates,
});
const log = pino({
    ...privacy.options,
    base: { service: "gathering-to-polis-worker" },
});
async function runWorker() {
    const config = gatheringToPolisWorkerConfig.parse(process.env);
    const provider =
        config.GATHERING_TO_POLIS_PROVIDER === "bedrock"
            ? createBedrockProvider({
                  onFailure: (error) => {
                      logApiError({
                          logger: log,
                          level: "warn",
                          event: { event: "dependency_failed" },
                          error,
                      });
                  },
                  regions: {
                      writer: config.GATHERING_TO_POLIS_REGION,
                      checker: config.GATHERING_TO_POLIS_CHECK_REGION,
                  },
              })
            : {
                  generate: createSimulatedProvider(
                      config.GATHERING_TO_POLIS_SCENARIO,
                  ),
                  regions: undefined,
                  checkCredentials: undefined,
                  close: undefined,
              };
    const shutdown = new AbortController();
    const stop = () => {
        shutdown.abort();
    };
    try {
        await provider.checkCredentials?.();
        const database = await createManagedPostgresDatabase({ config, log });
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        try {
            log.info("Gathering-to-Polis worker started");
            await createGatheringToPolisWorker({
                database: database.db,
                provider: provider.generate,
                providerKind: config.GATHERING_TO_POLIS_PROVIDER,
                regions: provider.regions,
                signal: shutdown.signal,
                onApplicationError: (error) => {
                    logApiError({
                        logger: log,
                        level: "error",
                        event: { event: "application_error" },
                        error,
                    });
                },
                onEvent: ({ error, ...gatheringToPolis }) => {
                    if (error && "reason" in gatheringToPolis) {
                        logApiError({
                            logger: log,
                            level: "warn",
                            event: {
                                event: "mapping_generation_failed",
                                gatheringToPolis,
                            },
                            error,
                        });
                        return;
                    }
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
    log.info({ event: "worker_stopped" }, "Worker stopped");
} catch (error) {
    logApiError({
        logger: log,
        level: "error",
        event: { event: "worker_failed" },
        error,
    });
    process.exitCode = 1;
}
