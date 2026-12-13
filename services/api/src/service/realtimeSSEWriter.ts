import type { FastifyReply } from "fastify";
import type { SSEEvent } from "@/shared/types/sse.js";
import {
    formatRealtimeCursor,
    parseRealtimeCursor,
} from "@/shared/utils/realtimeCursor.js";

// Allow a whole synchronous outbox catch-up batch (1,000 rows), but also
// bound large payloads and readers that never drain even a single write.
const MAX_PENDING_EVENTS = 1_024;
const MAX_PENDING_BYTES = 1_048_576;
const WRITE_TIMEOUT_MS = 10_000;

interface Frame extends SSEEvent {
    id: number | undefined;
    cursor: number | undefined;
    replacesResumePoint: boolean;
    bytes: number;
}

interface PreparedFrame extends Frame {
    deferred?: Frame;
}

/** Share both the byte budget and any redacted projection across subscribers. */
export function realtimeFrame({
    id,
    event,
    data,
}: SSEEvent & { id?: number }): PreparedFrame {
    // A replay cap or source invalidation can move the client's cursor via
    // data alone. Keep the actual SSE id absent on those control frames.
    const resync =
        event === "resync_required" && "cursor" in data ? data : undefined;
    const frame: PreparedFrame = {
        event,
        data,
        id,
        cursor: id ?? parseRealtimeCursor(resync?.cursor ?? null),
        replacesResumePoint:
            id === undefined && resync?.reason === "cursor_expired",
        bytes: Buffer.byteLength(JSON.stringify(data)),
    };
    // The outbox authorizes live breakdowns at fanout time. Visibility can
    // change before a replay, a held broadcast or a queued write reaches SSE.
    if ("opinionVoteCounts" in data && data.opinionVoteCounts.length > 0) {
        const aggregate = { ...data, opinionVoteCounts: [] };
        frame.deferred = {
            ...frame,
            data: aggregate,
            bytes: Buffer.byteLength(JSON.stringify(aggregate)),
        };
    }
    return frame;
}

interface PendingFrame extends Frame {
    complete?: (error?: Error) => void;
}

export function createRealtimeSSEWriter({
    reply,
    close,
}: {
    reply: FastifyReply;
    close: () => void;
}) {
    const queue: PendingFrame[] = [];
    // Hold all fanout, including personal messages, through the handshake,
    // authorization recheck and replay. Only explicit sends bypass the gate.
    let held: Frame[] | undefined = [];
    const heldIds = new Set<number>();
    let pendingBytes = 0;
    let active: PendingFrame | undefined;
    let deadline: NodeJS.Timeout | undefined;
    let closed = false;
    let overflowing = false;
    let resumeAfter = parseRealtimeCursor(reply.sse.lastEventId) ?? 0;
    let lastSent = 0;

    function discardPending(): void {
        held = undefined;
        heldIds.clear();
        pendingBytes = 0;
        for (const frame of queue) frame.complete?.(new Error("SSE closed"));
        queue.length = 0;
    }

    function dispose(): void {
        closed = true;
        clearTimeout(deadline);
        discardPending();
        // The plugin waits for drain/error, neither of which is guaranteed
        // after a peer close. Release the route's waiter synchronously.
        active?.complete?.(new Error("SSE closed"));
        active = undefined;
    }

    async function drain(immediate?: PendingFrame): Promise<void> {
        while (true) {
            const frame = immediate ?? queue.shift();
            immediate = undefined;
            if (frame === undefined) return;
            pendingBytes -= frame.bytes;
            if (frame.replacesResumePoint) {
                // The old Last-Event-ID may even be ahead of the server.
                // Replace that untrusted floor, never a cursor sent here.
                resumeAfter = frame.cursor ?? 0;
            } else if (
                frame.cursor !== undefined &&
                frame.cursor <= Math.max(lastSent, resumeAfter)
            ) {
                frame.complete?.();
                continue;
            }
            lastSent = Math.max(lastSent, frame.cursor ?? 0);
            active = frame;
            deadline = setTimeout(close, WRITE_TIMEOUT_MS);
            deadline.unref();
            try {
                await reply.sse.send({
                    id: formatRealtimeCursor(frame.id),
                    event: frame.event,
                    data: frame.data,
                });
            } catch (error) {
                active = undefined;
                frame.complete?.(
                    error instanceof Error
                        ? error
                        : new Error("SSE send failed"),
                );
                close();
                return;
            } finally {
                clearTimeout(deadline);
                active = undefined;
            }
            frame.complete?.();
            if (overflowing && queue.length === 0) {
                close();
                return;
            }
        }
    }

    function enqueue(frame: PendingFrame): void {
        queue.push(frame);
        if (active === undefined) void drain();
    }

    function reserve(frame: Frame): boolean {
        if (closed || overflowing) return false;
        if (
            queue.length + (held?.length ?? 0) < MAX_PENDING_EVENTS &&
            pendingBytes + frame.bytes <= MAX_PENDING_BYTES
        ) {
            pendingBytes += frame.bytes;
            return true;
        }

        // Never skip over a possibly lost privacy event. Make one best-effort
        // reset behind the in-flight write, then force a fresh subscription.
        overflowing = true;
        discardPending();
        const reset = realtimeFrame({
            event: "resync_required",
            data: { cursor: "", reason: "replay_limit" },
        });
        pendingBytes = reset.bytes;
        enqueue(reset);
        return false;
    }

    function writeAndWait(frame: Frame): Promise<void> {
        return new Promise((resolve, reject) => {
            enqueue({
                ...frame,
                complete: (error) => {
                    if (error === undefined) resolve();
                    else reject(error);
                },
            });
        });
    }

    async function send(prepared: PreparedFrame): Promise<void> {
        const frame = prepared.deferred ?? prepared;
        if (!reserve(frame)) throw new Error("SSE unavailable");
        await writeAndWait(frame);
    }

    function broadcast(prepared: PreparedFrame): void {
        const frame = prepared.deferred ?? prepared;
        if (frame.cursor !== undefined) {
            if (frame.cursor <= lastSent || heldIds.has(frame.cursor)) return;
            // Until replay validates Last-Event-ID, it could be in the future.
            if (held === undefined && frame.cursor <= resumeAfter) return;
        }
        // Only a synchronous handoff to an idle, writable transport may use
        // the original breakdown. Never put it in either pending collection.
        if (
            prepared.deferred !== undefined &&
            held === undefined &&
            active === undefined &&
            queue.length === 0 &&
            !reply.raw.writableNeedDrain
        ) {
            if (reserve(prepared)) void drain(prepared);
            return;
        }
        if (!reserve(frame)) return;
        if (held === undefined) {
            enqueue(frame);
            return;
        }
        if (frame.cursor !== undefined) heldIds.add(frame.cursor);
        held.push(frame);
    }

    async function finishReplay(): Promise<void> {
        if (held === undefined) return;
        const buffered = held;
        held = undefined;
        heldIds.clear();
        // Sort only durable slots. Cursorless frames retain their position
        // and never act as a comparator tie between two different IDs.
        const ordered = buffered
            .filter((frame) => frame.cursor !== undefined)
            .sort((a, b) => (a.cursor ?? 0) - (b.cursor ?? 0));
        // Install the entire batch before starting I/O so later fanout
        // cannot overtake it. Wait only through the end of this batch.
        let next = 0;
        for (const [index, frame] of buffered.entries()) {
            const item = frame.cursor === undefined ? frame : ordered[next++];
            if (index === buffered.length - 1) {
                await writeAndWait(item);
            } else {
                queue.push(item);
            }
        }
    }

    return {
        broadcast,
        send,
        finishReplay,
        dispose,
        isWriting: () => active !== undefined,
    };
}
