import type { FastifyReply, FastifyRequest } from "fastify";
import type { DeviceLoginStatusInternal } from "@/service/authUtil.js";
import type { RegularNotificationItem } from "@/shared/types/zod.js";
import { zodSlugId } from "@/shared/types/zod.js";
import { projectTopicPrefix } from "@/shared/types/sse.js";
import type {
    SSEConnectedData,
    SSEShutdownData,
    SSEEventDataByType,
    SSEEventType,
} from "@/shared/types/dto.js";
import {
    buildContentTranslationTopic,
    buildProjectContentTranslationTopic,
    buildRealtimeConversationTopic,
} from "@/shared/types/dto.js";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { z } from "zod";
import { createRealtimeSSEWriter, realtimeFrame } from "./realtimeSSEWriter.js";

export {
    buildContentTranslationTopic,
    buildProjectContentTranslationTopic,
    buildRealtimeConversationTopic,
};

const zodRealtimeStreamQuery = z
    .object({
        conversationSlugId: zodSlugId.min(1).optional(),
        topic: z
            .union([z.string().min(1), z.array(z.string().min(1))])
            .optional(),
    })
    .loose();

export interface RealtimeSubscriptionRequest {
    conversationSlugId: string | undefined;
    topics: string[];
}

export type RealtimeStreamAccess =
    | { kind: "anonymous" }
    | { kind: "guest"; userId: string }
    | { kind: "registered"; userId: string; sessionExpiry: Date }
    | { kind: "retired_registered" };

type AuthenticatedRealtimeStreamAccess = Extract<
    RealtimeStreamAccess,
    { kind: "guest" | "registered" }
>;

export function getRealtimeStreamAccess(
    deviceStatus: DeviceLoginStatusInternal,
): RealtimeStreamAccess {
    if (!deviceStatus.isKnown) {
        return { kind: "anonymous" };
    }
    if (!deviceStatus.isRegistered) {
        return { kind: "guest", userId: deviceStatus.userId };
    }
    if (!deviceStatus.isLoggedIn) {
        return { kind: "retired_registered" };
    }
    return {
        kind: "registered",
        userId: deviceStatus.userId,
        sessionExpiry: deviceStatus.sessionExpiry,
    };
}

export function createRealtimeRequestClosePromise({
    requestRaw,
}: {
    requestRaw: FastifyRequest["raw"];
}): Promise<void> {
    return new Promise<void>((resolve) => {
        const handleClose = (): void => {
            resolve();
        };

        requestRaw.once("close", handleClose);
        if (requestRaw.closed || requestRaw.destroyed) {
            requestRaw.removeListener("close", handleClose);
            resolve();
        }
    });
}

export function parseRealtimeSubscriptionRequest(
    rawQuery: unknown,
): RealtimeSubscriptionRequest {
    const query = zodRealtimeStreamQuery.parse(rawQuery);
    const explicitTopics =
        query.topic === undefined
            ? []
            : Array.isArray(query.topic)
              ? query.topic
              : [query.topic];
    const topics = new Set(explicitTopics);
    for (const topic of topics) {
        if (!topic.startsWith(projectTopicPrefix)) continue;
        if (topics.size !== 1 || query.conversationSlugId !== undefined)
            throw new Error("Expected one project topic");
        z.uuid().parse(topic.slice(projectTopicPrefix.length));
    }
    if (query.conversationSlugId !== undefined) {
        topics.add(
            buildRealtimeConversationTopic({
                conversationSlugId: query.conversationSlugId,
            }),
        );
    }

    return {
        conversationSlugId: query.conversationSlugId,
        topics: Array.from(topics),
    };
}

type ConversationSubscriptionEvent =
    | {
          id: number | undefined;
          event: "conversation_qv_calculation_updated";
          data: SSEEventDataByType["conversation_qv_calculation_updated"];
      }
    | {
          id: number | undefined;
          event: "conversation_qv_stats_updated";
          data: SSEEventDataByType["conversation_qv_stats_updated"];
      }
    | {
          id: number | undefined;
          event: "opinion_source_changed";
          data: SSEEventDataByType["opinion_source_changed"];
      }
    | {
          id: number | undefined;
          event: "opinion_vote_counts_updated";
          data: SSEEventDataByType["opinion_vote_counts_updated"];
      }
    | {
          id: number | undefined;
          event: "opinion_updated";
          data: SSEEventDataByType["opinion_updated"];
      }
    | {
          id: number | undefined;
          event: "opinion_redacted";
          data: SSEEventDataByType["opinion_redacted"];
      }
    | {
          id: number | undefined;
          event: "conversation_analysis_updated";
          data: SSEEventDataByType["conversation_analysis_updated"];
      }
    | {
          id: number | undefined;
          event: "conversation_comment_stats_updated";
          data: SSEEventDataByType["conversation_comment_stats_updated"];
      }
    | {
          id: number | undefined;
          event: "conversation_ranking_stats_updated";
          data: SSEEventDataByType["conversation_ranking_stats_updated"];
      }
    | {
          id: number | undefined;
          event: "conversation_settings_updated";
          data: SSEEventDataByType["conversation_settings_updated"];
      }
    | {
          event: "comparison_items_updated";
          data: SSEEventDataByType["comparison_items_updated"];
          id?: number;
      }
    | {
          id: number | undefined;
          event: "conversation_survey_updated";
          data: SSEEventDataByType["conversation_survey_updated"];
      }
    | {
          id: number;
          event:
              | "conversation_results_visibility_updated"
              | "gathering_responses_updated";
          data: SSEEventDataByType[
              | "conversation_results_visibility_updated"
              | "gathering_responses_updated"];
      }
    | {
          id: number | undefined;
          event: "new_opinion";
          data: SSEEventDataByType["new_opinion"];
      };

interface RealtimeConnectionOptions {
    subscribedTopics: readonly string[];
}

type InitialConnection =
    | {
          kind: "authenticated";
          reply: FastifyReply;
          subscribedTopics: readonly string[];
          userId: string;
      }
    | {
          kind: "anonymous";
          reply: FastifyReply;
          subscribedTopics: readonly string[];
      };

/**
 * Server-Sent Events (SSE) Connection Manager for real-time events.
 * Manages both authenticated (by userId) and anonymous SSE connections.
 * Broadcasts personal notifications to specific users, and global events
 * (e.g. new_conversation) to all connected clients.
 */
export class RealtimeSSEManager {
    private connections: Map<string, Set<FastifyReply>>;
    private authenticatedConnectionUserIds: Map<FastifyReply, string>;
    private readonly inboxStreams = new Set<FastifyReply>();
    // Anonymous connections (no userId)
    private anonymousConnections: Set<FastifyReply>;
    private authenticatedConnectionExpiryTimers: Map<
        FastifyReply,
        NodeJS.Timeout
    >;
    private readonly topicSubscribers = new Map<string, Set<FastifyReply>>();
    private readonly projects = new Set<string>();
    private readonly awaitingProjectStats = new WeakSet<FastifyReply>();
    public onProjectSubscribe: ((sourceVersion: string) => void) | undefined;

    public get hasProjectConnections() {
        return this.projects.size > 0;
    }

    public projectVersions() {
        return [...this.projects];
    }
    private readonly writers = new Map<
        FastifyReply,
        {
            writer: ReturnType<typeof createRealtimeSSEWriter>;
            topics: readonly string[];
            connectedAt: number;
        }
    >();
    private readonly replayRequests = new WeakSet<FastifyReply>();
    private cleanupInterval: NodeJS.Timeout | null;
    private isShuttingDown: boolean;
    private readonly CONNECTION_TIMEOUT_MS = 3600000; // 1 hour
    private readonly SHUTDOWN_SEND_TIMEOUT_MS = 1000;

    constructor() {
        this.connections = new Map();
        this.authenticatedConnectionUserIds = new Map();
        this.anonymousConnections = new Set();
        this.authenticatedConnectionExpiryTimers = new Map();
        this.cleanupInterval = null;
        this.isShuttingDown = false;
    }

    /**
     * Initialize periodic realtime connection cleanup.
     */
    public initialize(): void {
        // Cleanup stale connections every 5 minutes
        this.cleanupInterval = setInterval(() => {
            this.cleanupStaleConnections();
        }, 300000);

        // Prevent intervals from keeping process alive during shutdown
        this.cleanupInterval.unref();
    }

    /** Call before connect/connectAnonymous to hold fanout beyond the handshake. */
    public beginReplay(reply: FastifyReply): void {
        this.replayRequests.add(reply);
    }

    /** Only release buffered live events after authorization and replay succeed. */
    public async finishReplay(reply: FastifyReply): Promise<void> {
        await this.writers.get(reply)?.writer.finishReplay();
    }

    public async connect({
        access,
        reply,
        subscribedTopics,
        inbox = false,
    }: {
        access: AuthenticatedRealtimeStreamAccess;
        reply: FastifyReply;
        inbox?: boolean;
    } & RealtimeConnectionOptions): Promise<void> {
        if (this.isShuttingDown) {
            reply.code(503).send({ error: "Server is shutting down" });
            return;
        }

        const userConnections =
            this.connections.get(access.userId) ?? new Set();
        userConnections.add(reply);
        if (inbox) this.inboxStreams.add(reply);
        this.connections.set(access.userId, userConnections);
        this.authenticatedConnectionUserIds.set(reply, access.userId);
        if (access.kind === "registered") {
            const expiryTimer = setTimeout(
                () => {
                    this.close(reply);
                },
                Math.max(
                    0,
                    Math.min(
                        access.sessionExpiry.getTime() - Date.now(),
                        this.CONNECTION_TIMEOUT_MS,
                    ),
                ),
            );
            expiryTimer.unref();
            this.authenticatedConnectionExpiryTimers.set(reply, expiryTimer);
        }
        // Setup cleanup on connection close using @fastify/sse plugin's onClose method
        reply.sse.onClose(() => {
            this.disconnect(reply);
        });

        await this.sendInitialConnectionEvents({
            kind: "authenticated",
            reply,
            subscribedTopics,
            userId: access.userId,
        });
    }

    /**
     * Register a new anonymous SSE connection (no userId)
     */
    public async connectAnonymous({
        reply,
        subscribedTopics,
    }: {
        reply: FastifyReply;
    } & RealtimeConnectionOptions): Promise<void> {
        if (this.isShuttingDown) {
            reply.code(503).send({ error: "Server is shutting down" });
            return;
        }

        this.anonymousConnections.add(reply);
        reply.sse.onClose(() => {
            this.disconnect(reply);
        });

        await this.sendInitialConnectionEvents({
            kind: "anonymous",
            reply,
            subscribedTopics,
        });
    }

    /** Unregister either kind of peer without closing its transport again. */
    public disconnect(reply: FastifyReply): void {
        const userId = this.authenticatedConnectionUserIds.get(reply);
        if (userId !== undefined) {
            const userConnections = this.connections.get(userId);
            if (userConnections !== undefined) {
                userConnections.delete(reply);
                if (userConnections.size === 0) {
                    this.connections.delete(userId);
                }
            }
        }
        this.authenticatedConnectionUserIds.delete(reply);
        this.inboxStreams.delete(reply);
        const expiryTimer = this.authenticatedConnectionExpiryTimers.get(reply);
        if (expiryTimer !== undefined) {
            clearTimeout(expiryTimer);
            this.authenticatedConnectionExpiryTimers.delete(reply);
        }
        this.anonymousConnections.delete(reply);
        this.removeWriter(reply);
    }

    public closeUsers({ userIds }: { userIds: readonly string[] }): void {
        const replies = new Set<FastifyReply>();
        for (const userId of userIds) {
            for (const reply of this.connections.get(userId) ?? []) {
                replies.add(reply);
            }
        }
        for (const reply of replies) {
            this.close(reply);
        }
    }

    public close(reply: FastifyReply): void {
        if (!this.writers.has(reply)) return;
        this.disconnect(reply);
        this.closeStream(reply);
    }

    private removeWriter(reply: FastifyReply): void {
        const connection = this.writers.get(reply);
        if (connection === undefined) return;
        this.writers.delete(reply);
        connection.writer.dispose();
        for (const topic of connection.topics) {
            const subscribers = this.topicSubscribers.get(topic);
            subscribers?.delete(reply);
            if (subscribers?.size === 0) {
                this.topicSubscribers.delete(topic);
                if (topic.startsWith(projectTopicPrefix))
                    this.projects.delete(
                        topic.slice(projectTopicPrefix.length),
                    );
            }
        }
    }

    public async sendToConnection<TEvent extends SSEEventType>({
        reply,
        id,
        event,
        data,
    }: {
        reply: FastifyReply;
        id: number | undefined;
        event: TEvent;
        data: SSEEventDataByType[TEvent];
    }): Promise<void> {
        const writer = this.writers.get(reply)?.writer;
        if (writer === undefined) throw new Error("SSE connection closed");
        await writer.send(realtimeFrame({ id, event, data }));
    }

    public broadcastToConversationSubscribers({
        conversationSlugId,
        id,
        event,
        data,
    }: ConversationSubscriptionEvent & {
        conversationSlugId: string;
    }): void {
        this.broadcastToTopicSubscribers({
            topic: buildRealtimeConversationTopic({ conversationSlugId }),
            id,
            event,
            data,
        });
    }

    public broadcastToTopicSubscribers<TEvent extends SSEEventType>({
        topic,
        id,
        event,
        data,
        initialOnly,
    }: {
        topic: string;
        id: number | undefined;
        event: TEvent;
        data: SSEEventDataByType[TEvent];
        initialOnly?: boolean;
    }): void {
        this.broadcast({
            topic,
            initialOnly,
            frame: realtimeFrame({ id, event, data }),
        });
    }

    public broadcastToConversationSubscribersExcept({
        conversationSlugId,
        id,
        event,
        data,
        excludeUserId,
    }: ConversationSubscriptionEvent & {
        conversationSlugId: string;
        excludeUserId: string;
    }): void {
        this.broadcast({
            topic: buildRealtimeConversationTopic({ conversationSlugId }),
            excludeUserId,
            frame: realtimeFrame({ id, event, data }),
        });
    }

    public broadcastToUser(
        userId: string,
        notification: RegularNotificationItem,
    ): void {
        this.sendUserFrame({
            userId,
            inbox: false,
            frame: realtimeFrame({
                event: "notification",
                data: { notification },
            }),
        });
    }

    public get hasInboxConnections(): boolean {
        return this.inboxStreams.size > 0;
    }

    public refreshInboxes({
        recipients,
        management,
    }: {
        recipients: ReadonlySet<string>;
        management: ReadonlySet<string>;
    }): void {
        if (!recipients.size) return;
        const timestamp = Date.now();
        const personal = realtimeFrame({
            event: "inbox_changed",
            data: { timestamp, management: false },
        });
        const review = realtimeFrame({
            event: "inbox_changed",
            data: { timestamp, management: true },
        });
        for (const userId of recipients)
            this.sendUserFrame({
                userId,
                frame: management.has(userId) ? review : personal,
                inbox: true,
            });
    }

    private sendUserFrame({
        userId,
        frame,
        inbox,
    }: {
        userId: string;
        frame: ReturnType<typeof realtimeFrame>;
        inbox: boolean;
    }): void {
        for (const reply of this.connections.get(userId) ?? []) {
            if (this.inboxStreams.has(reply) !== inbox) continue;
            this.writers.get(reply)?.writer.broadcast(frame);
        }
    }

    public closeAllForResync(): void {
        // Reconnect rechecks authorization, including auth events lost to pruning.
        for (const reply of this.writers.keys()) this.close(reply);
    }

    public broadcastToAll<TEvent extends SSEEventType>({
        event,
        data,
    }: {
        event: TEvent;
        data: SSEEventDataByType[TEvent];
    }): void {
        this.broadcast({ frame: realtimeFrame({ event, data }) });
    }

    /**
     * Broadcast a global event to all connected clients except the specified user
     */
    public broadcastToAllExcept<TEvent extends SSEEventType>({
        event,
        data,
        excludeUserId,
    }: {
        event: TEvent;
        data: SSEEventDataByType[TEvent];
        excludeUserId: string;
    }): void {
        this.broadcast({
            excludeUserId,
            frame: realtimeFrame({ event, data }),
        });
    }

    private broadcast({
        frame,
        topic,
        excludeUserId,
        initialOnly,
    }: {
        frame: ReturnType<typeof realtimeFrame>;
        topic?: string;
        excludeUserId?: string;
        initialOnly?: boolean;
    }): void {
        const subscribers =
            topic === undefined
                ? this.writers.keys()
                : this.topicSubscribers.get(topic);
        if (subscribers === undefined) return;
        for (const reply of subscribers) {
            if (
                frame.event === "project_stats_updated" ||
                frame.event === "project_changed"
            ) {
                if (!this.awaitingProjectStats.delete(reply) && initialOnly)
                    continue;
            }
            if (
                excludeUserId !== undefined &&
                this.authenticatedConnectionUserIds.get(reply) === excludeUserId
            )
                continue;
            this.writers.get(reply)?.writer.broadcast(frame);
        }
    }

    /**
     * Cleanup stale connections that exceed timeout
     */
    private cleanupStaleConnections(): void {
        const now = Date.now();
        for (const [reply, { connectedAt }] of this.writers) {
            if (now - connectedAt > this.CONNECTION_TIMEOUT_MS)
                this.close(reply);
        }
    }

    /**
     * Get connection statistics
     */
    public getStats(): {
        totalUsers: number;
        totalConnections: number;
        anonymousConnections: number;
        userConnections: Record<string, number>;
    } {
        const userConnections: Record<string, number> = {};
        let totalConnections = 0;

        for (const [userId, connections] of this.connections.entries()) {
            userConnections[userId] = connections.size;
            totalConnections += connections.size;
        }

        totalConnections += this.anonymousConnections.size;

        return {
            totalUsers: this.connections.size,
            totalConnections,
            anonymousConnections: this.anonymousConnections.size,
            userConnections,
        };
    }

    /**
     * Gracefully shutdown the SSE manager
     */
    public async shutdown(): Promise<void> {
        this.isShuttingDown = true;

        // Stop cleanup interval
        if (this.cleanupInterval) {
            clearInterval(this.cleanupInterval);
            this.cleanupInterval = null;
        }

        await Promise.allSettled(
            Array.from(this.writers, async ([reply, { writer }]) => {
                // A shutdown notice must never create a second drain waiter.
                if (writer.isWriting()) {
                    this.close(reply);
                    return;
                }
                this.disconnect(reply);
                await this.sendShutdownAndClose(reply);
            }),
        );
    }

    private async sendInitialConnectionEvents(
        connection: InitialConnection,
    ): Promise<void> {
        const { reply, subscribedTopics } = connection;
        const replayRequested = this.replayRequests.delete(reply);
        const writer = createRealtimeSSEWriter({
            reply,
            close: () => {
                this.close(reply);
            },
        });
        const topics = [...subscribedTopics];
        const connectedAt = Date.now();
        this.writers.set(reply, { writer, topics, connectedAt });
        for (const topic of topics) {
            const subscribers =
                this.topicSubscribers.get(topic) ?? new Set<FastifyReply>();
            subscribers.add(reply);
            this.topicSubscribers.set(topic, subscribers);
            if (topic.startsWith(projectTopicPrefix)) {
                const sourceVersion = topic.slice(projectTopicPrefix.length);
                this.projects.add(sourceVersion);
                this.awaitingProjectStats.add(reply);
                this.onProjectSubscribe?.(sourceVersion);
            }
        }
        const connectedData: SSEConnectedData = {
            timestamp: connectedAt,
            ...(connection.kind === "authenticated"
                ? { userId: connection.userId }
                : {}),
        };

        try {
            await writer.send(
                realtimeFrame({
                    event: "connected",
                    data: connectedData,
                }),
            );
            await writer.send(
                realtimeFrame({
                    event: "subscription_ready",
                    data: { topics, timestamp: Date.now() },
                }),
            );
            if (!replayRequested) await writer.finishReplay();
        } catch (error: unknown) {
            this.close(reply);
            throw error;
        }
    }

    private async sendShutdownAndClose(reply: FastifyReply): Promise<void> {
        let timeout: NodeJS.Timeout | undefined;
        const shutdownData: SSEShutdownData = {
            message: "Server is shutting down",
        };

        try {
            await Promise.race([
                reply.sse.send({
                    event: "shutdown",
                    data: shutdownData,
                }),
                new Promise<void>((resolve) => {
                    timeout = setTimeout(
                        resolve,
                        this.SHUTDOWN_SEND_TIMEOUT_MS,
                    );
                    timeout.unref();
                }),
            ]);
        } catch (_error: unknown) {
            // Closing the stream is the required shutdown fallback.
        } finally {
            if (timeout !== undefined) {
                clearTimeout(timeout);
            }
            this.closeStream(reply);
        }
    }

    private closeStream(reply: FastifyReply): void {
        try {
            // The plugin calls end(), which can itself wait indefinitely
            // for a stalled socket. Abort that socket on forced closure.
            try {
                if (reply.raw.writableNeedDrain) reply.raw.destroy();
            } finally {
                reply.sse.close();
            }
        } catch (error: unknown) {
            logApiError({
                logger: log,
                event: { event: "application_error", failure: "streamClose" },
                error,
                level: "error",
            });
        }
    }
}
