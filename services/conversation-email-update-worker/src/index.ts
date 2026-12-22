import "./shared-backend/processFailure.js";
import { createSimulatedConversationEmailProvider } from "./simulatedProvider.js";
import { createManagedPostgresDatabase } from "@/shared-backend/db.js";
import { initializeValkey } from "@/shared-backend/valkey.js";
import {
    databaseConfig,
    queueValkeyUrl,
    runtimeConfig,
    workerConfig,
} from "./config.js";
import { log } from "./logger.js";
import { writeStructuredLog } from "./observability.js";
import {
    createConversationEmailProvider,
    type ConversationEmailProvider,
} from "./provider.js";
import {
    CONVERSATION_EMAIL_UPDATE_WORK_CHANNEL,
    createConversationEmailUpdateWorker,
    parseConversationEmailUpdateWorkWake,
} from "./worker.js";

const FORCE_SHUTDOWN_AFTER_MS = 150_000;

const database = await createManagedPostgresDatabase({
    config: databaseConfig,
    log,
});
const createProvider = (): ConversationEmailProvider | undefined => {
    if (!workerConfig.enabled) return undefined;
    if (workerConfig.provider === "simulated") {
        writeStructuredLog({
            log,
            level: "warn",
            event: {
                event: "simulator_started",
                outcome: "started",
                provider: "simulated",
                mode: workerConfig.simulatorMode,
            },
        });
        log.info(
            `AGORA_LOAD_EVENT ${JSON.stringify({
                service: "conversation-email-update-worker",
                event: "simulator_started",
                provider: "simulated",
                mode: workerConfig.simulatorMode,
            })}`,
        );
        return createSimulatedConversationEmailProvider({
            mode: workerConfig.simulatorMode,
            retryableFailures: workerConfig.simulatorRetryableFailures,
        });
    }
    if (
        workerConfig.fromAddress === undefined ||
        workerConfig.configurationSetName === undefined
    ) {
        return undefined;
    }
    return createConversationEmailProvider({
        region: workerConfig.sesRegion,
        fromAddress: workerConfig.fromAddress,
        configurationSetName: workerConfig.configurationSetName,
        requestTimeoutMs: workerConfig.requestTimeoutMs,
    });
};

const provider = createProvider();
const history =
    queueValkeyUrl && workerConfig.enabled
        ? await initializeValkey({
              valkeyUrl: queueValkeyUrl,
              log,
              type: "Queue",
          })
        : undefined;
const worker = createConversationEmailUpdateWorker({
    history,
    db: database.db,
    provider,
    config: workerConfig,
    environment: runtimeConfig.environment,
    log,
});

let shutdownPromise: Promise<void> | undefined;
let forceShutdownTimer: NodeJS.Timeout | undefined;

const shutdown = (signal: "SIGINT" | "SIGTERM"): void => {
    if (shutdownPromise !== undefined) {
        writeStructuredLog({
            log,
            level: "error",
            event: {
                event: "forced_shutdown",
                outcome: "failure",
                reason: "second_signal",
            },
        });
        process.exit(1);
    }
    writeStructuredLog({
        log,
        level: "info",
        event: { event: "signal_received", outcome: "received", signal },
    });
    forceShutdownTimer = setTimeout(() => {
        writeStructuredLog({
            log,
            level: "error",
            event: {
                event: "forced_shutdown",
                outcome: "failure",
                reason: "deadline",
            },
        });
        process.exit(1);
    }, FORCE_SHUTDOWN_AFTER_MS);
    forceShutdownTimer.unref();
    shutdownPromise = worker.shutdown();
};

const handleSigint = (): void => {
    shutdown("SIGINT");
};
const handleSigterm = (): void => {
    shutdown("SIGTERM");
};

process.on("SIGINT", handleSigint);
process.on("SIGTERM", handleSigterm);

try {
    await database.listen({
        channel: CONVERSATION_EMAIL_UPDATE_WORK_CHANNEL,
        onNotification: (payload) => {
            worker.wake(parseConversationEmailUpdateWorkWake(payload));
        },
        onListen: worker.wake,
    });
    if (shutdownPromise === undefined) await worker.run();
    if (shutdownPromise !== undefined) await shutdownPromise;
} finally {
    try {
        try {
            history?.close();
        } finally {
            await provider?.close?.();
        }
    } finally {
        try {
            await database.close();
        } finally {
            process.removeListener("SIGINT", handleSigint);
            process.removeListener("SIGTERM", handleSigterm);
            if (forceShutdownTimer !== undefined)
                clearTimeout(forceShutdownTimer);
        }
    }
}
