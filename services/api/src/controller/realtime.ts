import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { logApiError } from "@/logging/privacy.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { getDeviceStatus } from "@/service/authUtil.js";
import {
    createRealtimeRequestClosePromise,
    getRealtimeStreamAccess,
    parseRealtimeSubscriptionRequest,
    type RealtimeSSEManager,
    type RealtimeSubscriptionRequest,
} from "@/service/realtimeSSE.js";
import { replayRealtimeSubscription } from "@/service/realtimeSubscriptionReplay.js";
import { UcanReplayStoreUnavailable } from "@/service/ucanReplayGuard.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface RealtimeOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthenticator, "optionalDevice">;
    streams: RealtimeSSEManager;
}

export const realtimeRoutes: FastifyPluginCallbackZod<RealtimeOptions> = (
    server,
    { db, auth, streams },
    done,
) => {
    server.route({
        method: "GET",
        url: "/realtime/stream",
        sse: true,
        handler: async (request, reply) => {
            const closed = createRealtimeRequestClosePromise({
                requestRaw: request.raw,
            });
            let subscription: RealtimeSubscriptionRequest;
            try {
                subscription = parseRealtimeSubscriptionRequest(request.query);
            } catch {
                server.log.warn("Invalid realtime stream query");
                return reply.code(400).send("Invalid realtime stream query");
            }
            let reader;
            try {
                reader = await auth.optionalDevice(request);
            } catch (error) {
                if (error instanceof UcanReplayStoreUnavailable) {
                    logApiError({
                        logger: request.log,
                        level: "error",
                        event: { event: "dependency_failed" },
                        error,
                    });
                    return reply.code(503).send("Service Unavailable");
                }
                if (
                    error instanceof Error &&
                    "statusCode" in error &&
                    (error.statusCode === 401 || error.statusCode === 403)
                )
                    return reply.code(401).send("Authentication failed");
                server.log.error(
                    error,
                    "Realtime stream authentication failed",
                );
                return reply.code(500).send("Internal Server Error");
            }

            const access = getRealtimeStreamAccess(reader.deviceStatus);
            if (access.kind === "retired_registered")
                return reply.code(401).send("Authentication failed");
            const { didWrite } = reader;
            const connection = { reply, subscribedTopics: subscription.topics };
            try {
                reply.sse.keepAlive();
                streams.beginReplay(reply);
                if (didWrite !== undefined && access.kind !== "anonymous") {
                    await streams.connect({
                        ...connection,
                        access,
                        inbox: request.headers["x-agora-inbox"] === "1",
                    });
                } else {
                    await streams.connectAnonymous(connection);
                }
                await replayRealtimeSubscription({
                    db,
                    log: server.log,
                    subscription,
                    cursor: reply.sse.lastEventId,
                    send: (event) =>
                        streams.sendToConnection({ reply, ...event }),
                });
                // Replay contains only public events. Recheck after the last
                // network wait, before releasing buffered personal broadcasts.
                if (didWrite !== undefined && access.kind !== "anonymous") {
                    const current = getRealtimeStreamAccess(
                        await getDeviceStatus({
                            db: getPrimaryDatabase(db),
                            didWrite,
                            now: new Date(),
                        }),
                    );
                    if (
                        current.kind !== access.kind ||
                        current.userId !== access.userId ||
                        (current.kind === "registered" &&
                            current.sessionExpiry.getTime() <= Date.now())
                    )
                        return;
                }
                await streams.finishReplay(reply);
                await closed;
            } catch (error) {
                server.log.error(
                    error,
                    access.kind === "anonymous"
                        ? "Error during anonymous realtime stream connection"
                        : "Error during authenticated realtime stream connection",
                );
            } finally {
                streams.close(reply);
            }
        },
    });
    done();
};
