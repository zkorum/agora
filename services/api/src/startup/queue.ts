import type { FastifyInstance } from "fastify";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { createUcanReplayGuard } from "@/service/ucanReplayGuard.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import { initializeValkey } from "@/shared-backend/valkey.js";

export async function connectQueue(server: FastifyInstance) {
    const valkeyUrl = config.QUEUE_VALKEY_URL;
    const connect = () => initializeValkey({ valkeyUrl, log, type: "Queue" });
    const queueValkeyRef: ValkeyRef = { current: await connect() };
    const replayGuard = createUcanReplayGuard({
        environment: config.NODE_ENV,
        valkeyRef: queueValkeyRef,
    });

    let retry: NodeJS.Timeout | undefined;
    let reconnecting: Promise<void> | undefined;
    async function reconnect() {
        let client;
        try {
            client = await connect();
            if (!client) return;
            await replayGuard.syncToValkey({ valkey: client });
            queueValkeyRef.current = client;
            clearInterval(retry);
            log.info(
                { event: "queue_recovered", valkeyAvailable: true },
                "Queue Valkey recovered and replay tokens synchronized",
            );
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "application_error",
                    failure: "replayMigration",
                },
                error,
            });
            client?.close();
        } finally {
            reconnecting = undefined;
        }
    }

    if (!queueValkeyRef.current) {
        if (config.NODE_ENV === "production") {
            log.warn("[API] Signed requests paused until Valkey is available");
        } else if (valkeyUrl === undefined) {
            log.warn(
                "[API] Valkey not configured; replay protection is local to this instance",
            );
        } else {
            log.warn(
                "[API] Queue Valkey unavailable; using local replay protection while retrying",
            );
        }
        if (valkeyUrl !== undefined) {
            retry = setInterval(() => {
                if (reconnecting || queueValkeyRef.current) return;
                reconnecting = reconnect();
            }, 5000);
            retry.unref();
        }
    }
    server.addHook("onClose", async () => {
        clearInterval(retry);
        await reconnecting;
        replayGuard.shutdown();
        queueValkeyRef.current?.close();
    });
    return { queueValkeyRef, replayGuard };
}
