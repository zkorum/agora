import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { config, log } from "@/app.js";
import * as feedService from "@/service/feed.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import { createVoteBuffer } from "@/service/voteBuffer.js";
import { createImportBuffer } from "@/service/importBuffer.js";
import { createImportWorkerEventBridge } from "@/service/importWorkerEventBridge.js";
import { createRealtimeEventOutboxBridge } from "@/service/realtimeEventOutbox.js";
import { RealtimeSSEManager } from "@/service/realtimeSSE.js";
import type { FastifyInstance } from "fastify";
import { startRankingResourceLogging } from "@/utils/rankingPerformance.js";
import {
    logActiveConversationBodyLimits,
    logConversationBodyLimitCompatibility,
} from "@/service/conversationTextMaintenance.js";

export async function startBackgroundServices({
    server,
    db,
    queueValkeyRef,
}: {
    server: FastifyInstance;
    db: PostgresDatabase;
    queueValkeyRef: ValkeyRef;
}) {
    logActiveConversationBodyLimits();
    void logConversationBodyLimitCompatibility({ db });
    log.info(
        "AGORA_LOAD_EVENT %s",
        JSON.stringify({
            schemaVersion: 1,
            timestamp: new Date().toISOString(),
            scenario: "solidago-ranking",
            phase: "api",
            action: "logging_configured",
            outcome: "info",
            metadata: {
                logLevel: config.API_LOG_LEVEL,
                pid: process.pid,
                sqlQueries: config.API_LOG_SQL_QUERIES,
                performanceEnabled: config.API_RANKING_PERFORMANCE_ENABLED,
            },
        }),
    );
    if (config.API_RANKING_PERFORMANCE_ENABLED) {
        const stopResourceLogging = startRankingResourceLogging(log);
        server.addHook("onClose", (_server, done) => {
            stopResourceLogging();
            done();
        });
    }
    const getQueuePersistenceMode = (): string => {
        if (queueValkeyRef.current !== undefined) {
            return "Valkey";
        }

        if (config.QUEUE_VALKEY_URL !== undefined) {
            return "unavailable until Valkey reconnects";
        }

        return "unavailable (Valkey not configured)";
    };
    // Initialize Notification SSE Manager for real-time notifications
    const realtimeSSEManager = new RealtimeSSEManager();
    realtimeSSEManager.initialize();

    const realtimeEventOutboxBridge = createRealtimeEventOutboxBridge({
        db,
        config,
        log,
        realtimeSSEManager,
    });
    try {
        await realtimeEventOutboxBridge.start();
    } catch (error) {
        log.error(
            error,
            "[RealtimeOutbox] Failed to start realtime DB listener",
        );
        throw error;
    }

    // Periodic engagement ranking check for "Following" tab.
    // Every 60s, computes top 10 engagement slug IDs and broadcasts
    // "popular_conversation" to all clients if the ranking changed.
    let cachedTopEngagementSlugIds: string[] = [];
    const popularConversationCheckInterval = setInterval(() => {
        void (async () => {
            try {
                const { topConversationSlugIdList: topSlugIds } =
                    await feedService.fetchFeedHead({
                        db,
                        sortAlgorithm: "following",
                    });
                const changed =
                    topSlugIds.length !== cachedTopEngagementSlugIds.length ||
                    topSlugIds.some(
                        (id, i) => id !== cachedTopEngagementSlugIds[i],
                    );
                if (changed) {
                    cachedTopEngagementSlugIds = topSlugIds;
                    realtimeSSEManager.broadcastToAll({
                        event: "popular_conversation",
                        data: { topConversationSlugIdList: topSlugIds },
                    });
                }
            } catch (error) {
                log.error(error, "[API] Popular conversation check failed");
            }
        })();
    }, 60_000);
    popularConversationCheckInterval.unref();

    // Initialize VoteBuffer (batches votes to reduce DB contention)
    const voteBuffer = createVoteBuffer({
        db,
        valkeyRef: queueValkeyRef,
        flushIntervalMs: config.VOTE_BUFFER_FLUSH_INTERVAL_MS,
        valkeyBatchLimit: config.VOTE_BUFFER_VALKEY_BATCH_LIMIT,
        stallWarningMs: config.VOTE_BUFFER_STALL_WARNING_MS,
        realtimeSSEManager,
    });
    log.info(
        `[API] Vote buffer initialized (flush interval: ${String(config.VOTE_BUFFER_FLUSH_INTERVAL_MS)}ms, batch limit: ${String(config.VOTE_BUFFER_VALKEY_BATCH_LIMIT)}, persistence: ${getQueuePersistenceMode()})`,
    );

    // Initialize import queue producer. Import consumption runs in services/import-worker.
    const importBuffer = createImportBuffer({
        valkeyRef: queueValkeyRef,
    });
    log.info(
        `[API] Import queue producer initialized (persistence: ${getQueuePersistenceMode()})`,
    );

    const importWorkerEventBridge = createImportWorkerEventBridge({
        valkeyRef: queueValkeyRef,
        realtimeSSEManager,
        pollIntervalMs: config.IMPORT_BUFFER_FLUSH_INTERVAL_MS,
        maxBatchSize: config.IMPORT_BUFFER_MAX_BATCH_SIZE,
    });
    log.info("[API] Import worker event bridge initialized");

    // Close streams before Fastify waits for long-lived requests to finish.
    server.addHook("preClose", async () => {
        clearInterval(popularConversationCheckInterval);
        await realtimeEventOutboxBridge.shutdown();
        await realtimeSSEManager.shutdown();
    });
    server.addHook("onClose", async () => {
        await voteBuffer.shutdown();
        await importBuffer.shutdown();
        importWorkerEventBridge.shutdown();
    });
    return { voteBuffer, importBuffer, realtimeSSEManager };
}
