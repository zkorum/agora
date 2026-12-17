import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { identifyFailure } from "@/shared-backend/dependencyDiagnostics.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import {
    buildNotification,
    type NotificationContent,
} from "./notificationDto.js";
import { zodImportWorkerEvent } from "./importQueueContract.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import type { ValkeyRef } from "./valkeyRef.js";

export interface ImportWorkerEventBridge {
    shutdown: () => void;
}

interface CreateImportWorkerEventBridgeParams {
    valkeyRef: ValkeyRef;
    realtimeSSEManager: RealtimeSSEManager;
    pollIntervalMs: number;
    maxBatchSize: number;
}

export function createImportWorkerEventBridge({
    valkeyRef,
    realtimeSSEManager,
    pollIntervalMs,
    maxBatchSize,
}: CreateImportWorkerEventBridgeParams): ImportWorkerEventBridge {
    let pollTimer: NodeJS.Timeout | undefined;
    let pollInProgress = false;
    let failedPolls = 0;
    let nextReport = 0;

    function processEvent(rawItem: unknown): void {
        const parsed = zodImportWorkerEvent.safeParse(rawItem);
        if (!parsed.success) {
            log.warn("[ImportWorkerEventBridge] Skipping invalid event");
            return;
        }

        const event = parsed.data;
        const record = {
            slugId: event.notificationSlugId,
            createdAt: new Date(event.notificationCreatedAt),
            isRead: event.notificationIsRead,
        };
        const content: NotificationContent =
            event.failureReason !== undefined
                ? {
                      type: "import_failed",
                      routeTarget: {
                          type: "import",
                          importSlugId: event.importSlugId,
                      },
                      failureReason: event.failureReason,
                  }
                : event.conversationSlugId !== undefined
                  ? {
                        type: "import_completed",
                        routeTarget: {
                            type: "import",
                            importSlugId: event.importSlugId,
                            conversationSlugId: event.conversationSlugId,
                        },
                        conversationTitle: event.conversationTitle,
                    }
                  : {
                        type: "import_started",
                        routeTarget: {
                            type: "import",
                            importSlugId: event.importSlugId,
                        },
                    };
        realtimeSSEManager.broadcastToUser(
            event.userId,
            buildNotification({ content, record }),
        );

        if (event.broadcastNewConversation) {
            realtimeSSEManager.broadcastToAllExcept({
                event: "new_conversation",
                data: { timestamp: Date.now() },
                excludeUserId: event.userId,
            });
        }
    }

    async function poll(): Promise<void> {
        if (maxBatchSize <= 0) {
            return;
        }

        const valkey = valkeyRef.current;
        if (valkey === undefined) {
            return;
        }

        const items = await valkey.lpopCount(
            VALKEY_QUEUE_KEYS.IMPORT_EVENTS,
            maxBatchSize,
        );
        if (failedPolls > 0) {
            log.info(
                { count: failedPolls },
                "[ImportWorkerEventBridge] Polling recovered",
            );
            failedPolls = 0;
        }
        if (items === null || items.length === 0) {
            return;
        }

        for (const item of items) {
            try {
                const parsedItem: unknown = JSON.parse(String(item));
                processEvent(parsedItem);
            } catch (error) {
                logApiError({
                    logger: log,
                    level: "error",
                    event: { event: "import_event_failed" },
                    error,
                });
            }
        }
    }

    async function tick(): Promise<void> {
        if (pollInProgress) return;
        pollInProgress = true;
        try {
            await poll();
        } catch (error) {
            failedPolls++;
            if (failedPolls === 1 || Date.now() >= nextReport) {
                nextReport = Date.now() + 60_000;
                logApiError({
                    logger: log,
                    level: "error",
                    event: {
                        event: "dependency_failed",
                        attemptCount: failedPolls,
                        retryDelayMs: pollIntervalMs,
                    },
                    error: identifyFailure({
                        error,
                        dependency: "valkey",
                        purpose: "queue",
                        operation: "PollImportEvents",
                    }),
                });
            }
        } finally {
            pollInProgress = false;
        }
    }
    pollTimer = setInterval(() => void tick(), pollIntervalMs);
    pollTimer.unref();

    function shutdown(): void {
        if (pollTimer !== undefined) {
            clearInterval(pollTimer);
            pollTimer = undefined;
        }
    }

    return { shutdown };
}
