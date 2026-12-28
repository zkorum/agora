import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { projectTopic, type SSEEventDataByType } from "@/shared/types/sse.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationContentTable as content,
    conversationTable as activity,
    projectContentTable as version,
    projectTable as project,
} from "@/shared-backend/schema.js";
import { projectActivityCounts } from "./conversationDisplayCounts.js";
import { projectListedForDiscovery } from "./conversationDiscovery.js";
import { anyIdIn } from "./moderationBatches.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";

type Stats = SSEEventDataByType["project_stats_updated"];

export async function readProjectUpdates({
    db,
    subscribed,
    initial,
    changed,
}: {
    db: PostgresJsDatabase;
    subscribed: string[];
    initial: Set<string>;
    changed: Set<string>;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const affected = tx
                .select({ id: activity.projectId })
                .from(activity)
                .innerJoin(project, eq(project.id, activity.projectId))
                .where(
                    and(
                        eq(
                            activity.slugId,
                            sql`ANY(${sql.param([...changed])}::text[])`,
                        ),
                        eq(activity.isIndexed, true),
                        publishedConversation,
                    ),
                );
            const projects = await tx
                .select({ id: project.id, sourceVersion: version.publicId })
                .from(project)
                .innerJoin(version, activeProjectContent)
                .where(
                    and(
                        projectListedForDiscovery(),
                        eq(
                            version.publicId,
                            sql`ANY(${sql.param(subscribed)}::uuid[])`,
                        ),
                        or(
                            eq(
                                version.publicId,
                                sql`ANY(${sql.param([...initial])}::uuid[])`,
                            ),
                            changed.size
                                ? inArray(project.id, affected)
                                : undefined,
                        ),
                    ),
                );
            const updates = new Map<number, Stats & { initialOnly: boolean }>();
            for (const { id, sourceVersion } of projects)
                updates.set(id, {
                    sourceVersion,
                    initialOnly: true,
                    participationCount: 0,
                    voteCount: 0,
                    conversationCount: 0,
                    cards: [],
                });
            if (!updates.size) return [];
            const projectIds = [...updates.keys()];
            const rows = await tx
                .select({
                    id: activity.id,
                    projectId: activity.projectId,
                    slug: activity.slugId,
                    indexed: activity.isIndexed,
                    type: activity.conversationType,
                    contentVersion: content.publicId,
                })
                .from(activity)
                .innerJoin(project, eq(project.id, activity.projectId))
                .leftJoin(content, eq(content.id, activity.currentContentId))
                .where(
                    and(
                        eq(activity.projectId, anyIdIn(projectIds)),
                        publishedConversation,
                    ),
                );
            const totals = await projectActivityCounts({ db: tx, projectIds });
            const byId = new Map(totals.map((row) => [row.id, row]));
            for (const row of rows) {
                const update = updates.get(row.projectId);
                if (!update) continue;
                update.conversationCount++;
                const notify = row.indexed && changed.has(row.slug);
                if (notify) update.initialOnly = false;
                const count = byId.get(row.id);
                if (!count) continue;
                update.participationCount += count.participants;
                update.voteCount += count.votes;
                if (notify && row.type === "polis" && row.contentVersion)
                    update.cards.push({
                        contentVersion: row.contentVersion,
                        participantCount: count.participants,
                        opinionCount: count.opinions,
                    });
            }
            return [...updates.values()];
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

const structuralChange = z.strictObject({ sourceVersion: z.uuid() });
const statsEvents = new Set([
    "conversation_comment_stats_updated",
    "conversation_analysis_updated",
    "conversation_ranking_stats_updated",
    "conversation_qv_stats_updated",
    "conversation_results_visibility_updated",
    "gathering_responses_updated",
]);
const activityChange = z.object({ conversationSlugId: z.string().min(1) });

export function createProjectRealtime({
    db,
    streams,
    onError,
}: {
    db: PostgresJsDatabase;
    streams: RealtimeSSEManager;
    onError: (error: unknown) => void;
}) {
    let initial = new Set<string>();
    let changed = new Set<string>();
    let structural = new Set<string>();
    let timer: NodeJS.Timeout | undefined;
    let running: Promise<void> | undefined;
    let stopped = false;

    function schedule() {
        if (
            stopped ||
            timer ||
            running ||
            !(initial.size || changed.size || structural.size)
        )
            return;
        timer = setTimeout(() => {
            timer = undefined;
            running = flushAndSchedule();
        }, 1500);
        timer.unref();
    }

    async function flushAndSchedule() {
        try {
            await flush();
        } catch (error) {
            onError(error);
            for (const sourceVersion of streams.projectVersions())
                structural.add(sourceVersion);
        } finally {
            running = undefined;
            schedule();
        }
    }

    async function flush() {
        const batch = { initial, changed, structural };
        initial = new Set();
        changed = new Set();
        structural = new Set();
        const subscribed = streams
            .projectVersions()
            .filter((v) => !batch.structural.has(v));
        for (const sourceVersion of batch.structural)
            streams.broadcastToTopicSubscribers({
                topic: projectTopic(sourceVersion),
                id: undefined,
                event: "project_changed",
                data: { sourceVersion },
            });
        if (!subscribed.length || !(batch.changed.size || batch.initial.size))
            return;
        const updates = await readProjectUpdates({
            db,
            subscribed,
            ...batch,
        });
        if (stopped) return;
        for (const { initialOnly, ...update } of updates) {
            batch.initial.delete(update.sourceVersion);
            const topic = projectTopic(update.sourceVersion);
            if (structural.has(update.sourceVersion)) continue;
            for (
                let start = 0;
                start < Math.max(1, update.cards.length);
                start += 100
            )
                streams.broadcastToTopicSubscribers({
                    topic,
                    id: undefined,
                    event: "project_stats_updated",
                    initialOnly,
                    data: {
                        ...update,
                        cards: update.cards.slice(start, start + 100),
                    },
                });
        }
        for (const sourceVersion of batch.initial)
            streams.broadcastToTopicSubscribers({
                topic: projectTopic(sourceVersion),
                id: undefined,
                event: "project_changed",
                initialOnly: true,
                data: { sourceVersion },
            });
    }

    streams.onProjectSubscribe = (sourceVersion) => {
        initial.add(sourceVersion);
        schedule();
    };
    return {
        receive(rows: readonly { eventType: string; payload: unknown }[]) {
            if (stopped || !streams.hasProjectConnections) return;
            for (const row of rows) {
                if (row.eventType === "project_changed") {
                    const ref = structuralChange.safeParse(row.payload).data;
                    if (ref) structural.add(ref.sourceVersion);
                } else if (statsEvents.has(row.eventType)) {
                    const ref = activityChange.safeParse(row.payload).data;
                    if (ref) changed.add(ref.conversationSlugId);
                }
            }
            schedule();
        },
        async shutdown() {
            stopped = true;
            streams.onProjectSubscribe = undefined;
            clearTimeout(timer);
            await running;
        },
    };
}
