import { writeFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";

export async function listen(server: FastifyInstance) {
    try {
        await server.ready();
        if (config.NODE_ENV === "development" && !config.AGORA_SIMULATION_ID) {
            await writeFile(
                "./openapi-zkorum.json",
                JSON.stringify(server.swagger(), null, 4),
            );
        }
        const host =
            config.AGORA_SIMULATION_ID || config.AGORA_OTP_INBOX
                ? "127.0.0.1"
                : config.NODE_ENV === "development" &&
                    config.MODE === "capacitor"
                  ? "192.168.1.96"
                  : "0.0.0.0";
        await server.listen({ port: config.PORT, host });
        log.info({ event: "server_ready" }, "API server ready");
    } catch (error) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "server_start_failed" },
            error,
        });
        process.exit(1);
    }

    let closing = false;
    async function shutdown() {
        if (closing) return;
        closing = true;
        log.info({ event: "server_stopping" }, "API server stopping");
        try {
            await server.close();
            log.info({ event: "server_stopped" }, "[API] Server closed");
            process.exit(0);
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "server_shutdown_failed" },
                error,
            });
            process.exit(1);
        }
    }
    process.on("SIGTERM", () => void shutdown());
    process.on("SIGINT", () => void shutdown());
}
