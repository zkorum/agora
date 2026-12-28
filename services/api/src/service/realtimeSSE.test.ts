import type { FastifyReply, FastifyRequest } from "fastify";
import { EventEmitter } from "node:events";
import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
import type { SSEEvent } from "@/shared/types/sse.js";

vi.mock("@/app.js", () => ({
    log: {
        error: vi.fn(),
    },
}));

import {
    buildRealtimeConversationTopic,
    createRealtimeRequestClosePromise,
    getRealtimeStreamAccess,
    parseRealtimeSubscriptionRequest,
    RealtimeSSEManager,
    type RealtimeStreamAccess,
} from "./realtimeSSE.js";

const zodEvent = z.object({
    event: z.string(),
    id: z.string().optional(),
    data: z.unknown(),
});
const zodFastifyReply = z.custom<FastifyReply>(
    (value) => typeof value === "object" && value !== null && "sse" in value,
);
const zodFastifyRequestRaw = z.custom<FastifyRequest["raw"]>(
    (value) => value instanceof EventEmitter,
);
const credentials = { email: null, phone: null, rarimo: null };

function registeredAccess({
    userId,
    sessionExpiry,
}: {
    userId: string;
    sessionExpiry: Date;
}): Extract<RealtimeStreamAccess, { kind: "registered" }> {
    return { kind: "registered", userId, sessionExpiry };
}

function createReply({
    failAtSend,
    hangAtSend,
    lastEventId = null,
    writableNeedDrain = false,
}: {
    failAtSend?: number;
    hangAtSend?: number;
    lastEventId?: string | null;
    writableNeedDrain?: boolean;
} = {}): {
    reply: FastifyReply;
    close: ReturnType<typeof vi.fn>;
    events: string[];
    frames: z.infer<typeof zodEvent>[];
    drain: () => void;
    triggerPeerClose: () => void;
} {
    const events: string[] = [];
    const frames: z.infer<typeof zodEvent>[] = [];
    const close = vi.fn();
    let release: (() => void) | undefined;
    let peerCloseHandler: (() => void) | undefined;
    let sendCount = 0;
    const reply = zodFastifyReply.parse({
        raw: { writableNeedDrain, destroy: vi.fn() },
        sse: {
            lastEventId,
            close,
            onClose: (handler: () => void): void => {
                peerCloseHandler = handler;
            },
            send: (source: unknown): Promise<void> => {
                sendCount += 1;
                const frame = zodEvent.parse(source);
                frames.push(frame);
                events.push(frame.event);
                if (sendCount === failAtSend) {
                    return Promise.reject(new Error("send failed"));
                }
                if (sendCount === hangAtSend) {
                    return new Promise<void>((resolve) => {
                        release = resolve;
                    });
                }
                return Promise.resolve();
            },
        },
    });

    return {
        reply,
        close,
        events,
        frames,
        drain: () => {
            release?.();
        },
        triggerPeerClose: (): void => {
            peerCloseHandler?.();
        },
    };
}

function surveyUpdate(
    id: number | undefined,
): SSEEvent<"conversation_survey_updated"> & { id: number | undefined } {
    return {
        id,
        event: "conversation_survey_updated",
        data: {
            conversationSlugId: "abcdefgh",
            configChanged: true,
            timestamp: id ?? 0,
        },
    };
}

describe("realtime SSE delivery", () => {
    const voteUpdate = {
        conversationSlugId: "abcdefgh",
        opinionVoteCounts: [
            {
                opinionSlugId: "ijklmnop",
                numParticipants: 4,
                numAgrees: 3,
                numDisagrees: 1,
                numPasses: 0,
            },
        ],
        timestamp: 123,
    };

    it.each([
        {
            event: "opinion_vote_counts_updated",
            data: voteUpdate,
        } satisfies SSEEvent<"opinion_vote_counts_updated">,
        {
            event: "conversation_comment_stats_updated",
            data: {
                ...voteUpdate,
                conversationViewSnapshotId: 7,
                opinionCount: 2,
                voteCount: 6,
                participantCount: 5,
                totalOpinionCount: 2,
                totalVoteCount: 6,
                totalParticipantCount: 5,
                moderatedOpinionCount: 0,
                hiddenOpinionCount: 0,
                isClosed: false,
            },
        } satisfies SSEEvent<"conversation_comment_stats_updated">,
    ])(
        "only sends $event breakdowns on immediate live writes",
        async ({ event, data }) => {
            const manager = new RealtimeSSEManager();
            const replay = createReply();
            const queued = createReply({ hangAtSend: 3 });
            const backpressured = createReply({ writableNeedDrain: true });
            const live = createReply();
            const topic = buildRealtimeConversationTopic(data);
            manager.beginReplay(replay.reply);
            for (const { reply } of [replay, queued, backpressured, live]) {
                await manager.connectAnonymous({
                    reply,
                    subscribedTopics: [topic],
                });
            }
            manager.broadcastToTopicSubscribers({ topic, id: 1, event, data });
            await manager.sendToConnection({
                reply: replay.reply,
                id: 1,
                event,
                data,
            });
            manager.broadcastToTopicSubscribers({ topic, id: 2, event, data });
            expect(live.frames.at(-1)).toEqual({
                event,
                id: "delivery:2",
                data,
            });
            expect(queued.frames).toHaveLength(3);
            expect(data.opinionVoteCounts).toHaveLength(1);

            queued.drain();
            await manager.finishReplay(replay.reply);
            const safeData = { ...data, opinionVoteCounts: [] };
            for (const { frames } of [backpressured, replay]) {
                expect(frames.slice(2)).toEqual([
                    { event, id: "delivery:1", data: safeData },
                    { event, id: "delivery:2", data: safeData },
                ]);
            }
            expect(queued.frames.slice(2)).toEqual([
                { event, id: "delivery:1", data },
                { event, id: "delivery:2", data: safeData },
            ]);
            manager.closeAllForResync();
        },
    );

    it("sends catch-up totals only to newly subscribed project viewers", async () => {
        const manager = new RealtimeSSEManager();
        const sourceVersion = "0581fb22-f0a0-4790-9722-28a77c118851";
        const topic = `project:${sourceVersion}`;
        const { topics } = parseRealtimeSubscriptionRequest({ topic });
        expect(() =>
            parseRealtimeSubscriptionRequest({
                topic,
                conversationSlugId: "activity",
            }),
        ).toThrow();
        const snapshot = {
            topic,
            id: undefined,
            event: "project_stats_updated" as const,
            data: {
                sourceVersion,
                participationCount: 2,
                voteCount: 10,
                conversationCount: 1,
                cards: [],
            },
        };
        const first = createReply();
        const second = createReply();
        await manager.connectAnonymous({
            reply: first.reply,
            subscribedTopics: topics,
        });
        manager.broadcastToTopicSubscribers({ ...snapshot, initialOnly: true });
        await manager.connectAnonymous({
            reply: second.reply,
            subscribedTopics: topics,
        });
        manager.broadcastToTopicSubscribers({ ...snapshot, initialOnly: true });
        expect(first.events.slice(2)).toEqual(["project_stats_updated"]);
        expect(second.events.slice(2)).toEqual(["project_stats_updated"]);
        manager.broadcastToTopicSubscribers(snapshot);
        await vi.waitFor(() => {
            expect(second.events.slice(2)).toHaveLength(2);
        });
        expect(first.events.slice(2)).toHaveLength(2);
        manager.closeAllForResync();
        expect(manager.hasProjectConnections).toBe(false);
    });

    it("holds personal notifications during reauthorization and scopes excluded broadcasts to the right recipients", async () => {
        const manager = new RealtimeSSEManager();
        const conversationSlugId = "abcdefgh";
        const topic = buildRealtimeConversationTopic({ conversationSlugId });
        const guest = createReply();
        const inbox = createReply();
        const subscriber = createReply();
        const other = createReply();
        manager.beginReplay(guest.reply);
        await manager.connect({
            access: { kind: "guest", userId: "guest-a" },
            reply: guest.reply,
            subscribedTopics: [topic],
        });
        expect(manager.hasInboxConnections).toBe(false);
        await manager.connect({
            access: { kind: "guest", userId: "guest-a" },
            reply: inbox.reply,
            subscribedTopics: [],
            inbox: true,
        });
        expect(manager.hasInboxConnections).toBe(true);
        await manager.connectAnonymous({
            reply: subscriber.reply,
            subscribedTopics: [topic],
        });
        await manager.connectAnonymous({
            reply: other.reply,
            subscribedTopics: [],
        });
        manager.broadcastToUser("guest-a", {
            type: "import_started",
            routeTarget: { type: "import", importSlugId: "abcdefgh" },
            slugId: "ijklmnop",
            isRead: false,
            createdAt: new Date(),
        });
        manager.refreshInboxes({
            recipients: new Set(["guest-a"]),
            management: new Set(),
        });
        manager.broadcastToConversationSubscribersExcept({
            conversationSlugId,
            excludeUserId: "guest-a",
            ...surveyUpdate(3),
        });
        manager.broadcastToAllExcept({
            excludeUserId: "guest-a",
            ...surveyUpdate(undefined),
        });
        expect(guest.events).toEqual(["connected", "subscription_ready"]);
        await manager.finishReplay(guest.reply);
        expect(guest.events.slice(2)).toEqual(["notification"]);
        expect(inbox.events.slice(2)).toEqual(["inbox_changed"]);
        expect(subscriber.frames.slice(2).map(({ id }) => id)).toEqual([
            "delivery:3",
            undefined,
        ]);
        expect(other.events.slice(2)).toEqual(["conversation_survey_updated"]);
        manager.closeAllForResync();
        expect(manager.hasInboxConnections).toBe(false);
        expect(manager.getStats().totalConnections).toBe(0);
    });

    it("holds fanout from connect through replay and drains distinct IDs in order across cursorless events", async () => {
        const manager = new RealtimeSSEManager();
        const { reply, frames, events } = createReply({
            lastEventId: "delivery:1",
        });
        const live = (id: number | undefined): void => {
            manager.broadcastToTopicSubscribers({
                topic: "a",
                ...surveyUpdate(id),
            });
        };
        manager.beginReplay(reply);
        const connecting = manager.connectAnonymous({
            reply,
            subscribedTopics: ["a"],
        });
        live(1002);
        live(undefined);
        live(1001);
        live(1001);
        live(10);
        await connecting;
        expect(events).toEqual(["connected", "subscription_ready"]);

        for (let id = 2; id <= 1000; id++) {
            await manager.sendToConnection({ reply, ...surveyUpdate(id) });
        }
        await manager.sendToConnection({ reply, ...surveyUpdate(undefined) });
        const finishing = manager.finishReplay(reply);
        live(1003);
        await finishing;
        live(900);
        await manager.sendToConnection({ reply, ...surveyUpdate(1004) });

        expect(frames.slice(2, 1001).map(({ id }) => id)).toEqual(
            Array.from({ length: 999 }, (_, i) => `delivery:${String(i + 2)}`),
        );
        expect(frames.slice(1001).map(({ id }) => id)).toEqual([
            undefined,
            undefined,
            "delivery:1001",
            "delivery:1002",
            "delivery:1003",
            "delivery:1004",
        ]);
        manager.close(reply);
    });

    it.each<SSEEvent<"resync_required">["data"] & { lastEventId: string }>([
        {
            reason: "replay_limit",
            lastEventId: "delivery:1",
            cursor: "delivery:10",
        },
        {
            reason: "cursor_expired",
            lastEventId: "delivery:999",
            cursor: "delivery:10",
        },
        { reason: "replay_failed", lastEventId: "delivery:10", cursor: "" },
    ])(
        "honors the $reason cursor even without a wire ID",
        async ({ reason, lastEventId, cursor }) => {
            const manager = new RealtimeSSEManager();
            const { reply, frames } = createReply({ lastEventId });
            manager.beginReplay(reply);
            await manager.connectAnonymous({ reply, subscribedTopics: ["a"] });
            for (const id of [8, 10, 11]) {
                manager.broadcastToTopicSubscribers({
                    topic: "a",
                    ...surveyUpdate(id),
                });
            }
            manager.broadcastToAll({
                event: "resync_required",
                data: { reason: "sources_changed", cursor: "delivery:9" },
            });
            await manager.sendToConnection({
                reply,
                id: undefined,
                event: "resync_required",
                data: { cursor, reason },
            });
            await manager.finishReplay(reply);
            expect(frames.slice(2)).toEqual([
                {
                    event: "resync_required",
                    data: { cursor, reason },
                    id: undefined,
                },
                {
                    event: "conversation_survey_updated",
                    data: surveyUpdate(11).data,
                    id: "delivery:11",
                },
            ]);
            manager.close(reply);
        },
    );

    it("isolates a stalled subscriber and resyncs instead of skipping an overflowing backlog", async () => {
        const manager = new RealtimeSSEManager();
        const slow = createReply({ hangAtSend: 3 });
        const healthy = createReply();
        await manager.connectAnonymous({
            reply: slow.reply,
            subscribedTopics: ["a", "b"],
        });
        await manager.connectAnonymous({
            reply: healthy.reply,
            subscribedTopics: ["a"],
        });
        for (let id = 1; id <= 1000; id++) {
            manager.broadcastToTopicSubscribers({
                topic: "a",
                ...surveyUpdate(id),
            });
        }
        await vi.waitFor(() => {
            expect(healthy.frames.at(-1)?.id).toBe("delivery:1000");
        });
        expect(slow.frames).toHaveLength(3);
        for (let id = 1001; id <= 2000; id++) {
            manager.broadcastToTopicSubscribers({
                topic: "b",
                ...surveyUpdate(id),
            });
        }
        expect(slow.frames).toHaveLength(3);
        slow.drain();
        await vi.waitFor(() => {
            expect(slow.close).toHaveBeenCalledOnce();
        });
        expect(slow.frames.slice(3)).toEqual([
            {
                event: "resync_required",
                data: { reason: "replay_limit", cursor: "" },
                id: undefined,
            },
        ]);
        expect(manager.getStats().totalConnections).toBe(1);
        expect(healthy.close).not.toHaveBeenCalled();
        manager.close(healthy.reply);
    });

    it("bounds the bytes held behind the replay barrier and drops the whole backlog", async () => {
        const manager = new RealtimeSSEManager();
        const { reply, events, close } = createReply();
        manager.beginReplay(reply);
        await manager.connectAnonymous({ reply, subscribedTopics: ["a"] });
        const opinion = "x".repeat(300_000);
        for (let id = 1; id <= 5; id++) {
            manager.broadcastToTopicSubscribers({
                topic: "a",
                id,
                event: "opinion_updated",
                data: {
                    opinion,
                    conversationSlugId: "abcdefgh",
                    opinionSlugId: "ijklmnop",
                    previousSourceVersion:
                        "00000000-0000-4000-8000-000000000001",
                    sourceVersion: "00000000-0000-4000-8000-000000000002",
                    sourceLanguageCode: null,
                    timestamp: id,
                },
            });
        }
        await manager.finishReplay(reply);
        expect(events).toEqual([
            "connected",
            "subscription_ready",
            "resync_required",
        ]);
        expect(close).toHaveBeenCalledOnce();
        expect(manager.getStats().totalConnections).toBe(0);
    });

    it("revokes immediately during a blocked replay and cannot revive queued or later sends", async () => {
        const manager = new RealtimeSSEManager();
        const { reply, frames, close, drain } = createReply({ hangAtSend: 3 });
        manager.beginReplay(reply);
        await manager.connect({
            access: { kind: "guest", userId: "guest-a" },
            reply,
            subscribedTopics: ["a"],
        });
        const replay = manager.sendToConnection({ reply, ...surveyUpdate(1) });
        manager.broadcastToTopicSubscribers({ topic: "a", ...surveyUpdate(2) });
        manager.broadcastToAll(surveyUpdate(undefined));
        manager.closeUsers({ userIds: ["guest-a"] });
        expect(close).toHaveBeenCalledOnce();
        expect(manager.getStats().totalConnections).toBe(0);
        await expect(replay).rejects.toThrow();
        drain();
        await manager.finishReplay(reply);
        await expect(
            manager.sendToConnection({ reply, ...surveyUpdate(3) }),
        ).rejects.toThrow();
        expect(frames).toHaveLength(3);
    });

    it("closes a reader that never drains and releases the pending route", async () => {
        vi.useFakeTimers();
        try {
            const manager = new RealtimeSSEManager();
            const { reply, close } = createReply({ hangAtSend: 1 });
            const failed = expect(
                manager.connectAnonymous({ reply, subscribedTopics: [] }),
            ).rejects.toThrow();
            await vi.advanceTimersByTimeAsync(10_000);
            await failed;
            expect(close).toHaveBeenCalledOnce();
            expect(manager.getStats().totalConnections).toBe(0);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not start a parallel shutdown send or drain queued events after close", async () => {
        const manager = new RealtimeSSEManager();
        const { reply, close, events, drain } = createReply({ hangAtSend: 3 });
        await manager.connectAnonymous({ reply, subscribedTopics: ["a"] });
        manager.broadcastToTopicSubscribers({ topic: "a", ...surveyUpdate(1) });
        manager.broadcastToAll(surveyUpdate(undefined));
        await manager.shutdown();
        drain();
        await Promise.resolve();
        expect(events).toEqual([
            "connected",
            "subscription_ready",
            "conversation_survey_updated",
        ]);
        expect(close).toHaveBeenCalledOnce();
    });
});

describe("realtime SSE connection lifecycle", () => {
    it("observes a request close registered before SSE setup", async () => {
        const requestRaw = zodFastifyRequestRaw.parse(
            Object.assign(new EventEmitter(), {
                closed: false,
                destroyed: false,
            }),
        );
        const closePromise = createRealtimeRequestClosePromise({ requestRaw });

        expect(requestRaw.listenerCount("close")).toBe(1);
        requestRaw.emit("close");
        await closePromise;

        expect(requestRaw.listenerCount("close")).toBe(0);
    });

    it("resolves immediately without retaining a listener when already closed", async () => {
        const requestRaw = zodFastifyRequestRaw.parse(
            Object.assign(new EventEmitter(), {
                closed: true,
                destroyed: false,
            }),
        );

        await expect(
            createRealtimeRequestClosePromise({ requestRaw }),
        ).resolves.toBeUndefined();
        expect(requestRaw.listenerCount("close")).toBe(0);
    });

    it.each([
        { connectionKind: "authenticated", failAtSend: 1 },
        { connectionKind: "authenticated", failAtSend: 2 },
        { connectionKind: "anonymous", failAtSend: 1 },
        { connectionKind: "anonymous", failAtSend: 2 },
    ])(
        "cleans a $connectionKind connection when initial send $failAtSend fails",
        async ({ connectionKind, failAtSend }) => {
            const manager = new RealtimeSSEManager();
            const { reply, close } = createReply({
                failAtSend,
                hangAtSend: undefined,
            });

            if (connectionKind === "authenticated") {
                await expect(
                    manager.connect({
                        access: registeredAccess({
                            userId: "user-a",
                            sessionExpiry: new Date(Date.now() + 60_000),
                        }),
                        reply,
                        subscribedTopics: ["topic-a"],
                    }),
                ).rejects.toBeDefined();
            } else {
                await expect(
                    manager.connectAnonymous({
                        reply,
                        subscribedTopics: ["topic-a"],
                    }),
                ).rejects.toBeDefined();
            }

            await vi.waitFor(() => {
                expect(close).toHaveBeenCalledOnce();
            });
            expect(manager.getStats()).toEqual({
                totalUsers: 0,
                totalConnections: 0,
                anonymousConnections: 0,
                userConnections: {},
            });

            manager.closeUsers({ userIds: ["user-a"] });
            manager.broadcastToTopicSubscribers({
                topic: "topic-a",
                id: 1,
                event: "content_translation_updated",
                data: {
                    subject: {
                        kind: "conversation",
                        conversationSlugId: "conversation-a",
                        sourceVersion: "00000000-0000-4000-8000-000000000000",
                    },
                    targetLanguageCode: "en",
                    status: "completed",
                    timestamp: 1,
                },
            });
            expect(close).toHaveBeenCalledOnce();
        },
    );

    it("removes all authenticated indexes when the peer disconnects", async () => {
        const manager = new RealtimeSSEManager();
        const { reply, close, events, triggerPeerClose } = createReply({
            failAtSend: undefined,
            hangAtSend: undefined,
        });
        await manager.connect({
            access: registeredAccess({
                userId: "user-a",
                sessionExpiry: new Date(Date.now() + 60_000),
            }),
            reply,
            subscribedTopics: ["topic-a"],
        });
        await vi.waitFor(() => {
            expect(events).toEqual(["connected", "subscription_ready"]);
        });

        triggerPeerClose();
        manager.closeUsers({ userIds: ["user-a"] });
        manager.broadcastToTopicSubscribers({
            topic: "topic-a",
            id: undefined,
            event: "conversation_survey_updated",
            data: {
                conversationSlugId: "conversation-a",
                configChanged: true,
                timestamp: 1,
            },
        });

        expect(manager.getStats().totalConnections).toBe(0);
        expect(events).toEqual(["connected", "subscription_ready"]);
        expect(close).not.toHaveBeenCalled();
    });

    it("closes an authenticated stream when its observed session expires", async () => {
        vi.useFakeTimers();
        try {
            const manager = new RealtimeSSEManager();
            const connection = createReply({
                failAtSend: undefined,
                hangAtSend: undefined,
            });
            await manager.connect({
                access: registeredAccess({
                    userId: "user-a",
                    sessionExpiry: new Date(Date.now() + 1000),
                }),
                reply: connection.reply,
                subscribedTopics: [],
            });

            await vi.advanceTimersByTimeAsync(1000);

            expect(connection.close).toHaveBeenCalledOnce();
            expect(manager.getStats().totalConnections).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not retire an authenticated guest connection", async () => {
        vi.useFakeTimers();
        try {
            const manager = new RealtimeSSEManager();
            const connection = createReply({
                failAtSend: undefined,
                hangAtSend: undefined,
            });
            await manager.connect({
                access: { kind: "guest", userId: "guest-a" },
                reply: connection.reply,
                subscribedTopics: [],
            });

            await vi.advanceTimersByTimeAsync(60_000);

            expect(connection.close).not.toHaveBeenCalled();
            expect(manager.getStats().userConnections).toEqual({
                "guest-a": 1,
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it("shuts clients down concurrently and bounds a backpressured send", async () => {
        vi.useFakeTimers();
        try {
            const manager = new RealtimeSSEManager();
            const backpressured = createReply({
                failAtSend: undefined,
                hangAtSend: 3,
            });
            const responsive = createReply({
                failAtSend: undefined,
                hangAtSend: undefined,
            });
            await manager.connect({
                access: registeredAccess({
                    userId: "user-a",
                    sessionExpiry: new Date(Date.now() + 60_000),
                }),
                reply: backpressured.reply,
                subscribedTopics: ["topic-a"],
            });
            await manager.connectAnonymous({
                reply: responsive.reply,
                subscribedTopics: ["topic-a"],
            });
            await vi.advanceTimersByTimeAsync(0);

            const shutdown = manager.shutdown();
            await vi.advanceTimersByTimeAsync(0);

            expect(responsive.close).toHaveBeenCalledOnce();
            expect(backpressured.close).not.toHaveBeenCalled();
            expect(manager.getStats().totalConnections).toBe(0);

            await vi.advanceTimersByTimeAsync(1000);
            await shutdown;

            expect(backpressured.close).toHaveBeenCalledOnce();
            manager.closeUsers({ userIds: ["user-a"] });
            expect(backpressured.close).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it("closes every connection for affected users only", async () => {
        const manager = new RealtimeSSEManager();
        const affected = createReply({
            failAtSend: undefined,
            hangAtSend: undefined,
        });
        const unaffected = createReply({
            failAtSend: undefined,
            hangAtSend: undefined,
        });
        await manager.connect({
            access: registeredAccess({
                userId: "user-a",
                sessionExpiry: new Date(Date.now() + 60_000),
            }),
            reply: affected.reply,
            subscribedTopics: [],
        });
        await manager.connect({
            access: registeredAccess({
                userId: "user-b",
                sessionExpiry: new Date(Date.now() + 60_000),
            }),
            reply: unaffected.reply,
            subscribedTopics: [],
        });

        manager.closeUsers({ userIds: ["user-a"] });
        expect(affected.close).toHaveBeenCalledOnce();
        expect(unaffected.close).not.toHaveBeenCalled();
        expect(manager.getStats().userConnections).toEqual({ "user-b": 1 });
    });

    it("closes multiple connections for one affected user", async () => {
        const manager = new RealtimeSSEManager();
        const first = createReply({
            failAtSend: undefined,
            hangAtSend: undefined,
        });
        const second = createReply({
            failAtSend: undefined,
            hangAtSend: undefined,
        });
        await manager.connect({
            access: registeredAccess({
                userId: "user-a",
                sessionExpiry: new Date(Date.now() + 60_000),
            }),
            reply: first.reply,
            subscribedTopics: [],
        });
        await manager.connect({
            access: registeredAccess({
                userId: "user-a",
                sessionExpiry: new Date(Date.now() + 60_000),
            }),
            reply: second.reply,
            subscribedTopics: [],
        });

        manager.closeUsers({ userIds: ["user-a", "user-a"] });

        expect(first.close).toHaveBeenCalledOnce();
        expect(second.close).toHaveBeenCalledOnce();
        expect(manager.getStats().totalConnections).toBe(0);
    });
});

describe("realtime stream access", () => {
    it("keeps known guests authenticated regardless of historical expiry", () => {
        expect(
            getRealtimeStreamAccess({
                isKnown: true,
                isRegistered: false,
                isLoggedIn: false,
                userId: "guest-a",
                credentials,
                sessionExpiry: new Date("2020-01-01T00:00:00.000Z"),
            }),
        ).toEqual({ kind: "guest", userId: "guest-a" });
    });

    it("preserves registered session retirement", () => {
        const sessionExpiry = new Date("2026-09-01T00:00:00.000Z");
        expect(
            getRealtimeStreamAccess({
                isKnown: true,
                isRegistered: true,
                isLoggedIn: true,
                userId: "user-a",
                credentials,
                sessionExpiry,
            }),
        ).toEqual({ kind: "registered", userId: "user-a", sessionExpiry });
        expect(
            getRealtimeStreamAccess({
                isKnown: true,
                isRegistered: true,
                isLoggedIn: false,
                userId: "user-a",
                credentials,
                sessionExpiry: new Date("2020-01-01T00:00:00.000Z"),
            }),
        ).toEqual({ kind: "retired_registered" });
    });

    it("keeps unknown devices anonymous", () => {
        expect(
            getRealtimeStreamAccess({
                isKnown: false,
                isRegistered: false,
                isLoggedIn: false,
                credentials,
            }),
        ).toEqual({ kind: "anonymous" });
    });
});
