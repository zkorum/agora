import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type pino from "pino";
import { logApiError } from "@/logging/privacy.js";
import type { SSEEvent, SSEEventDataByType } from "@/shared/types/sse.js";
import {
    formatRealtimeCursor,
    parseRealtimeCursor,
} from "@/shared/utils/realtimeCursor.js";
import {
    fetchConversationAnalysisUpdatedEventForLatestViewSnapshot,
    fetchRealtimeSubscriptionReplay,
    type RealtimeReplayEvent,
} from "./realtimeEventOutbox.js";
import type { RealtimeSubscriptionRequest } from "./realtimeSSE.js";

type SubscriptionEvent =
    | RealtimeReplayEvent
    | (SSEEvent<"resync_required"> & { id: undefined })
    | (SSEEvent<"conversation_analysis_updated"> & { id: undefined });

export async function replayRealtimeSubscription({
    db,
    log,
    subscription,
    cursor,
    send,
}: {
    db: PostgresJsDatabase;
    log: Pick<pino.BaseLogger, "error" | "warn">;
    subscription: RealtimeSubscriptionRequest;
    cursor: string | null;
    send: (event: SubscriptionEvent) => Promise<void>;
}): Promise<void> {
    const reportError = (error: unknown): void => {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error", failure: "streamReplay" },
            error,
        });
    };
    const resync = (
        data: SSEEventDataByType["resync_required"],
    ): Promise<void> => send({ id: undefined, event: "resync_required", data });
    const lastEventId = parseRealtimeCursor(cursor);
    if (lastEventId !== undefined) {
        try {
            const replay = await fetchRealtimeSubscriptionReplay({
                db,
                lastEventId,
                subscription,
            });
            if ("events" in replay) {
                for (const event of replay.events) {
                    await send(event);
                }
            } else {
                const { upperBound, reason } = replay;
                await resync({
                    cursor:
                        upperBound === 0
                            ? ""
                            : (formatRealtimeCursor(upperBound) ?? ""),
                    reason,
                });
            }
        } catch (error) {
            await resync({ cursor: "", reason: "replay_failed" });
            reportError(error);
        }
    } else if (cursor) {
        await resync({ cursor: "", reason: "cursor_expired" });
    }

    // The latest analysis is independent of replay and never advances the cursor.
    const { conversationSlugId } = subscription;
    if (conversationSlugId === undefined) return;
    try {
        const data =
            await fetchConversationAnalysisUpdatedEventForLatestViewSnapshot({
                db,
                conversationSlugId,
            });
        if (data !== undefined) {
            await send({
                id: undefined,
                event: "conversation_analysis_updated",
                data,
            });
        }
    } catch (error) {
        reportError(error);
    }
}
