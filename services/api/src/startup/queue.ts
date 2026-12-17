import type { FastifyInstance } from "fastify";
import { config, log } from "@/app.js";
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

    // Keep unsigned reads available during startup outages. Production signed
    // requests fail closed until the replay store is ready.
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
            client?.close();
            log.error(
                error,
                "[API] Queue Valkey reconnected but replay token migration failed",
            );
        } finally {
            reconnecting = undefined;
        }
    }

    if (!queueValkeyRef.current) {
        if (config.NODE_ENV === "production") {
            log.warn(
                valkeyUrl === undefined
                    ? "[API] Signed requests disabled: QUEUE_VALKEY_URL is missing"
                    : "[API] Signed requests paused until Valkey is available",
            );
        } else if (valkeyUrl === undefined) {
            log.warn(
                "[API] Valkey not configured — UCAN replay protection uses in-memory store. This provides single-instance protection only. Set QUEUE_VALKEY_URL for cross-instance replay prevention.",
            );
        } else {
            log.warn(
                "[API] Queue Valkey unavailable on startup — using in-memory fallback temporarily and retrying in background",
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
