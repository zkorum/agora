import {
    and,
    count,
    getColumns,
    eq,
    exists,
    gt,
    inArray,
    isNotNull,
    isNull,
    lte,
    sql,
    type SQLWrapper,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type pino from "pino";
import { z } from "zod";
import type { SharedConfigSchema } from "@/shared-backend/config.js";
import {
    createPostgresClient,
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    gatheringResponseTable,
    conversationViewSnapshotCheckpointReasonTable,
    conversationViewSnapshotTable,
    analysisSnapshotResultTable,
    opinionGroupCandidateAssessmentTable,
    opinionGroupCandidateTable,
    opinionGroupVariantTable,
    opinionTable,
    realtimeEventOutboxTable,
    realtimeEventOutboxTopicTable,
} from "@/shared-backend/schema.js";
import { getAnalysisEligibleOpinionVotes } from "./opinionVoteEligibility.js";
import type { SSEEventDataByType } from "@/shared/types/dto.js";
import {
    zodSSEEventDataByType,
    zodSSEContentTranslationUpdatedData,
    zodSSEConversationAnalysisUpdatedData,
    zodSSEConversationRankingStatsUpdatedData,
    zodSSEConversationSettingsUpdatedData,
    zodSSEConversationSurveyUpdatedData,
} from "@/shared/types/sse.js";
import {
    buildContentTranslationTopic,
    buildProjectContentTranslationTopic,
    buildRealtimeConversationTopic,
    type RealtimeSSEManager,
    type RealtimeSubscriptionRequest,
} from "./realtimeSSE.js";
import { authStateChangedPayload } from "./authSession.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import {
    latestConversationDisplaySnapshot,
    snapshotCountFields,
} from "./conversationDisplayCounts.js";
import { getCommunityResultsRestriction } from "./communityResultsRestriction.js";
import { readWithinRealtimeReplayWindow } from "./realtimeReplayWindow.js";
import { fetchExportNotificationEvents } from "./conversationExport/notifications.js";
import { inboxRefreshRecipients } from "./inboxRealtime.js";
import { createProjectRealtime } from "./projectRealtime.js";
import { logApiError } from "@/logging/privacy.js";
import {
    fetchRealtimeDispatchProgress,
    initializeRealtimeDispatch,
} from "./realtimeEventDispatch.js";
import { formatRealtimeCursor } from "@/shared/utils/realtimeCursor.js";

const REALTIME_EVENT_OUTBOX_CHANNEL = "realtime_event_outbox";
const exportNotificationPayload = z.object({
    notificationId: z.int().positive(),
});
const EVENT_CATCHUP_INTERVAL_MS = 30 * 1000;
const DISPATCH_RETRY_MS = 100;
const EVENT_CATCHUP_BATCH_SIZE = 1_000;
const SOURCE_INVALIDATION_TOPIC = "global:source-invalidation";

const zodConversationCommentStatsUpdatedData = z.object({
    conversationSlugId: z.string().min(1),
    conversationViewSnapshotId: z.number().int().positive(),
    opinionCount: z.number().int().nonnegative(),
    voteCount: z.number().int().nonnegative(),
    participantCount: z.number().int().nonnegative(),
    totalOpinionCount: z.number().int().nonnegative(),
    totalVoteCount: z.number().int().nonnegative(),
    totalParticipantCount: z.number().int().nonnegative(),
    moderatedOpinionCount: z.number().int().nonnegative(),
    hiddenOpinionCount: z.number().int().nonnegative(),
    isClosed: z.boolean(),
    opinionVoteCounts: z
        .array(
            z
                .object({
                    opinionSlugId: z.string().min(1),
                    numParticipants: z.number().int().nonnegative(),
                    numAgrees: z.number().int().nonnegative(),
                    numDisagrees: z.number().int().nonnegative(),
                    numPasses: z.number().int().nonnegative(),
                })
                .strict(),
        )
        .default([]),
    timestamp: z.number().int().nonnegative(),
});

const zodRealtimeEventOutboxNotification = z.union([
    z.object({ id: z.number().int().positive() }),
    z.object({ deliveryAssigned: z.literal(true) }),
]);

const zodLegacyContentTranslationUpdatedData = z
    .object({
        subject: z.record(z.string(), z.unknown()),
        targetLanguageCode: z.string(),
        status: z.enum(["completed", "failed"]),
        sourceVersion: z.uuid(),
        timestamp: z.number(),
    })
    .strict();

interface RealtimeEventOutboxBridge {
    start: () => Promise<void>;
    shutdown: () => Promise<void>;
}

type ListenerClient = Awaited<ReturnType<typeof createPostgresClient>>;
type ListenerSubscription = Awaited<ReturnType<ListenerClient["listen"]>>;

interface CatchupRequestQueue {
    request: () => void;
    waitForIdle: () => Promise<void>;
}

export function createCatchupRequestQueue({
    task,
    onError,
}: {
    task: () => Promise<void>;
    onError: (error: unknown) => void;
}): CatchupRequestQueue {
    let isRequested = false;
    let runningTask: Promise<void> | undefined;

    const run = async (): Promise<void> => {
        try {
            while (isRequested) {
                isRequested = false;
                try {
                    await task();
                } catch (error: unknown) {
                    isRequested = false;
                    onError(error);
                    return;
                }
            }
        } finally {
            runningTask = undefined;
        }
    };

    const request = (): void => {
        isRequested = true;
        if (runningTask !== undefined) {
            return;
        }
        runningTask = run();
        void runningTask;
    };

    return {
        request,
        waitForIdle: async (): Promise<void> => {
            while (runningTask !== undefined) {
                await runningTask;
            }
        },
    };
}

function parseContentTranslationUpdatedData(payload: unknown) {
    const current = zodSSEContentTranslationUpdatedData.safeParse(payload);
    if (current.success) {
        return current.data;
    }

    const legacy = zodLegacyContentTranslationUpdatedData.safeParse(payload);
    if (!legacy.success) {
        return undefined;
    }
    const normalized = zodSSEContentTranslationUpdatedData.safeParse({
        subject: {
            ...legacy.data.subject,
            sourceVersion: legacy.data.sourceVersion,
        },
        targetLanguageCode: legacy.data.targetLanguageCode,
        status: legacy.data.status,
        timestamp: legacy.data.timestamp,
    });
    return normalized.success ? normalized.data : undefined;
}

type ResultsChangeEvent =
    | "conversation_results_visibility_updated"
    | "gathering_responses_updated";

export type RealtimeReplayEvent =
    | {
          id: number;
          event: ResultsChangeEvent;
          data: SSEEventDataByType[ResultsChangeEvent];
      }
    | {
          id: number;
          event: "comparison_items_updated";
          data: SSEEventDataByType["comparison_items_updated"];
      }
    | {
          id: number;
          event: "conversation_qv_calculation_updated";
          data: SSEEventDataByType["conversation_qv_calculation_updated"];
      }
    | {
          id: number;
          event: "conversation_qv_stats_updated";
          data: SSEEventDataByType["conversation_qv_stats_updated"];
      }
    | {
          id: number;
          event: "resync_required";
          data: SSEEventDataByType["resync_required"];
      }
    | {
          id: number;
          event: "opinion_redacted";
          data: SSEEventDataByType["opinion_redacted"];
      }
    | {
          id: number;
          event: "opinion_vote_counts_updated";
          data: SSEEventDataByType["opinion_vote_counts_updated"];
      }
    | {
          id: number;
          event: "opinion_source_changed";
          data: SSEEventDataByType["opinion_source_changed"];
      }
    | {
          id: number;
          event: "conversation_analysis_updated";
          data: SSEEventDataByType["conversation_analysis_updated"];
      }
    | {
          id: number;
          event: "conversation_comment_stats_updated";
          data: SSEEventDataByType["conversation_comment_stats_updated"];
      }
    | {
          id: number;
          event: "conversation_ranking_stats_updated";
          data: SSEEventDataByType["conversation_ranking_stats_updated"];
      }
    | {
          id: number;
          event: "conversation_settings_updated";
          data: SSEEventDataByType["conversation_settings_updated"];
      }
    | {
          id: number;
          event: "conversation_survey_updated";
          data: SSEEventDataByType["conversation_survey_updated"];
      }
    | {
          id: number;
          event: "content_translation_updated";
          data: SSEEventDataByType["content_translation_updated"];
      };

type ParsedRealtimeOutboxEvent =
    | RealtimeReplayEvent
    | {
          id: number;
          event: "auth_state_changed";
          data: z.infer<typeof authStateChangedPayload>;
      };

function isRealtimeReplayEvent(
    event: ParsedRealtimeOutboxEvent,
): event is RealtimeReplayEvent {
    return event.event !== "auth_state_changed";
}

async function fetchDisplayableGroupCountsByViewSnapshotId({
    db,
    conversationViewSnapshotIds,
}: {
    db: PostgresJsDatabase;
    conversationViewSnapshotIds: number[];
}): Promise<Map<number, number[]>> {
    const uniqueViewSnapshotIds = Array.from(
        new Set(conversationViewSnapshotIds),
    );
    if (uniqueViewSnapshotIds.length === 0) {
        return new Map();
    }

    const rows = await db
        .select({
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            groupCount: opinionGroupVariantTable.groupCount,
        })
        .from(conversationViewSnapshotTable)
        .innerJoin(
            analysisSnapshotResultTable,
            and(
                eq(
                    analysisSnapshotResultTable.analysisSnapshotId,
                    conversationViewSnapshotTable.analysisSnapshotId,
                ),
                eq(
                    analysisSnapshotResultTable.opinionGroupSpecId,
                    conversationViewSnapshotTable.opinionGroupSpecId,
                ),
            ),
        )
        .innerJoin(
            opinionGroupCandidateTable,
            eq(
                opinionGroupCandidateTable.snapshotResultId,
                analysisSnapshotResultTable.id,
            ),
        )
        .innerJoin(
            opinionGroupVariantTable,
            eq(
                opinionGroupVariantTable.id,
                opinionGroupCandidateTable.opinionGroupVariantId,
            ),
        )
        .innerJoin(
            opinionGroupCandidateAssessmentTable,
            eq(
                opinionGroupCandidateAssessmentTable.candidateId,
                opinionGroupCandidateTable.id,
            ),
        )
        .where(
            and(
                inArray(
                    conversationViewSnapshotTable.id,
                    uniqueViewSnapshotIds,
                ),
                eq(analysisSnapshotResultTable.outcome, "success"),
                eq(opinionGroupCandidateTable.outcome, "success"),
                isNull(opinionGroupCandidateAssessmentTable.hiddenReason),
                isNotNull(opinionGroupCandidateAssessmentTable.selectionScore),
            ),
        )
        .orderBy(
            conversationViewSnapshotTable.id,
            opinionGroupVariantTable.groupCount,
        );

    const groupCountsByViewSnapshotId = new Map<number, number[]>();
    for (const row of rows) {
        const groupCounts =
            groupCountsByViewSnapshotId.get(row.conversationViewSnapshotId) ??
            [];
        groupCounts.push(row.groupCount);
        groupCountsByViewSnapshotId.set(
            row.conversationViewSnapshotId,
            groupCounts,
        );
    }
    return groupCountsByViewSnapshotId;
}

interface QueueConversationAnalysisUpdatedEventsForViewSnapshotsProps {
    db: PostgresJsDatabase;
    conversationViewSnapshotIds: number[];
}

interface QueueConversationCommentStatsUpdatedEventsForViewSnapshotsProps {
    db: PostgresJsDatabase;
    conversationViewSnapshotIds: number[];
    changedOpinionIds?: number[];
}

interface QueueConversationSettingsUpdatedEventProps {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    settings: SSEEventDataByType["conversation_settings_updated"]["settings"];
}

interface QueueConversationSurveyUpdatedEventProps {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    configChanged: boolean;
}

type LiveOpinionVoteCount =
    SSEEventDataByType["conversation_comment_stats_updated"]["opinionVoteCounts"][number];

const voteVisibilityFields = {
    visibility: conversationTable.communityResultsVisibility,
    isClosed: conversationTable.isClosed,
};

// Outbox rows can predate a visibility change or reopening. Authorize the
// freshly parsed batch on the primary, never the historical payload's isClosed.
// Keep each delivery (including its cursor and any public activity totals).
async function redactRestrictedVoteCounts({
    db,
    events,
}: {
    db: PostgresJsDatabase;
    events: readonly (ParsedRealtimeOutboxEvent | undefined)[];
}): Promise<void> {
    const breakdowns = new Map<
        string,
        { opinionVoteCounts: LiveOpinionVoteCount[] }[]
    >();
    for (const event of events) {
        if (
            (event?.event !== "opinion_vote_counts_updated" &&
                event?.event !== "conversation_comment_stats_updated") ||
            event.data.opinionVoteCounts.length === 0
        )
            continue;
        const { conversationSlugId } = event.data;
        const items = breakdowns.get(conversationSlugId) ?? [];
        items.push(event.data);
        breakdowns.set(conversationSlugId, items);
    }
    if (breakdowns.size === 0) return;

    const primary = getPrimaryDatabase(db);
    const conversations = await primary
        .select({ slugId: conversationTable.slugId, ...voteVisibilityFields })
        .from(conversationTable)
        .where(
            and(
                inArray(conversationTable.slugId, [...breakdowns.keys()]),
                readableAnalysisConversationCondition(primary),
            ),
        );
    for (const conversation of conversations) {
        if (getCommunityResultsRestriction(conversation) === undefined)
            breakdowns.delete(conversation.slugId);
    }
    // Missing or no longer readable activities also fail closed.
    for (const items of breakdowns.values()) {
        for (const item of items) item.opinionVoteCounts = [];
    }
}

async function fetchEligibleOpinionVoteCounts({
    db,
    conversationSlugId,
    opinionIds,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    opinionIds: number[];
}): Promise<LiveOpinionVoteCount[]> {
    const uniqueOpinionIds = Array.from(new Set(opinionIds));
    if (uniqueOpinionIds.length === 0) {
        return [];
    }

    const opinions = await db
        .select({
            id: opinionTable.id,
            opinionSlugId: opinionTable.slugId,
            conversationId: opinionTable.conversationId,
            ...voteVisibilityFields,
        })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(db),
                inArray(opinionTable.id, uniqueOpinionIds),
                isNotNull(opinionTable.currentContentId),
            ),
        );
    const firstOpinion = opinions.at(0);
    if (
        firstOpinion === undefined ||
        getCommunityResultsRestriction(firstOpinion) !== undefined
    )
        return [];
    const countsByOpinionId = new Map(
        opinions.map((opinion) => [
            opinion.id,
            {
                opinionSlugId: opinion.opinionSlugId,
                numParticipants: 0,
                numAgrees: 0,
                numDisagrees: 0,
                numPasses: 0,
            },
        ]),
    );
    const eligibleVotes = await getAnalysisEligibleOpinionVotes({
        db,
        conversationId: firstOpinion.conversationId,
        opinionIds: opinions.map((opinion) => opinion.id),
    });
    const votes = await db
        .select({
            opinionId: eligibleVotes.opinionId,
            vote: eligibleVotes.vote,
            count: count(),
        })
        .from(eligibleVotes)
        .groupBy(eligibleVotes.opinionId, eligibleVotes.vote);
    for (const vote of votes) {
        const counts = countsByOpinionId.get(vote.opinionId);
        if (counts === undefined) continue;
        counts.numParticipants += vote.count;
        switch (vote.vote) {
            case "agree":
                counts.numAgrees += vote.count;
                break;
            case "disagree":
                counts.numDisagrees += vote.count;
                break;
            case "pass":
                counts.numPasses += vote.count;
                break;
        }
    }
    return [...countsByOpinionId.values()];
}

export async function queueResultsChangeEvent({
    db,
    conversationSlugId,
    eventType,
}: {
    db: PostgresTransaction;
    conversationSlugId: string;
    eventType: ResultsChangeEvent;
}): Promise<void> {
    const event = (
        await db
            .insert(realtimeEventOutboxTable)
            .values({
                eventType,
                payload: {
                    conversationSlugId,
                    timestamp: Date.now(),
                } satisfies SSEEventDataByType[ResultsChangeEvent],
            })
            .returning({ id: realtimeEventOutboxTable.id })
    ).at(0);
    if (event === undefined) throw new Error("Missing results change event");
    await db.insert(realtimeEventOutboxTopicTable).values({
        eventId: event.id,
        topic: buildRealtimeConversationTopic({ conversationSlugId }),
    });
}

export async function queueConversationSettingsUpdatedEvent({
    db,
    conversationSlugId,
    settings,
}: QueueConversationSettingsUpdatedEventProps): Promise<void> {
    const primaryDb = getPrimaryDatabase(db);
    const payload: SSEEventDataByType["conversation_settings_updated"] = {
        conversationSlugId,
        settings,
        timestamp: Date.now(),
    };

    await primaryDb.insert(realtimeEventOutboxTable).values({
        eventType: "conversation_settings_updated",
        payload,
    });
}

export async function queueComparisonItemsUpdatedEvent({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<void> {
    await db.insert(realtimeEventOutboxTable).values({
        eventType: "comparison_items_updated",
        payload: {
            conversationSlugId,
            timestamp: Date.now(),
        } satisfies SSEEventDataByType["comparison_items_updated"],
    });
}

export async function queueOpinionVoteCountsUpdatedEvent({
    db,
    conversationSlugId,
    opinionIds,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    opinionIds: number[];
}): Promise<void> {
    const primary = getPrimaryDatabase(db);
    const opinionVoteCounts = await fetchEligibleOpinionVoteCounts({
        db: primary,
        conversationSlugId,
        opinionIds,
    });
    if (opinionVoteCounts.length === 0) return;
    const payload: SSEEventDataByType["opinion_vote_counts_updated"] = {
        conversationSlugId,
        opinionVoteCounts,
        timestamp: Date.now(),
    };
    await primary.insert(realtimeEventOutboxTable).values({
        eventType: "opinion_vote_counts_updated",
        payload,
    });
}

function surveyUpdatedEvent({
    conversationSlugId,
    configChanged,
}: Omit<QueueConversationSurveyUpdatedEventProps, "db">) {
    const payload: SSEEventDataByType["conversation_survey_updated"] = {
        conversationSlugId,
        configChanged,
        timestamp: Date.now(),
    };
    return { eventType: "conversation_survey_updated", payload };
}

export async function queueConversationSurveyUpdatedEvent({
    db,
    ...change
}: QueueConversationSurveyUpdatedEventProps): Promise<void> {
    await db
        .insert(realtimeEventOutboxTable)
        .values(surveyUpdatedEvent(change));
}

export async function queueProjectSurveyUpdatedEvents({
    db,
    projectId,
    userId,
}: {
    db: PostgresTransaction;
    projectId: number;
    userId?: string;
}): Promise<void> {
    const activities = await db
        .select({ conversationSlugId: conversationTable.slugId })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                userId === undefined
                    ? undefined
                    : and(
                          eq(conversationTable.conversationType, "gathering"),
                          exists(
                              db
                                  .select({ id: gatheringResponseTable.id })
                                  .from(gatheringResponseTable)
                                  .where(
                                      and(
                                          eq(
                                              gatheringResponseTable.conversationId,
                                              conversationTable.id,
                                          ),
                                          eq(
                                              gatheringResponseTable.authorId,
                                              userId,
                                          ),
                                          isNull(
                                              gatheringResponseTable.moderation,
                                          ),
                                      ),
                                  ),
                          ),
                      ),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                eq(conversationTable.isImporting, false),
            ),
        );
    if (activities.length === 0) return;
    await db.insert(realtimeEventOutboxTable).values(
        activities.map(({ conversationSlugId }) =>
            surveyUpdatedEvent({
                conversationSlugId,
                configChanged: userId === undefined,
            }),
        ),
    );
}

export async function queueOpinionRedactedEvent({
    db,
    conversationSlugId,
    opinions,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    opinions: SSEEventDataByType["opinion_redacted"]["opinions"];
}): Promise<void> {
    for (let offset = 0; offset < opinions.length; offset += 100) {
        const payload: SSEEventDataByType["opinion_redacted"] = {
            conversationSlugId,
            opinions: opinions.slice(offset, offset + 100),
            timestamp: Date.now(),
        };
        await db
            .insert(realtimeEventOutboxTable)
            .values({ eventType: "opinion_redacted", payload });
    }
}

export async function queueOpinionSourceChangedEvent({
    db,
    data,
}: {
    db: PostgresJsDatabase;
    data: SSEEventDataByType["opinion_source_changed"];
}): Promise<void> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const events = await tx
            .insert(realtimeEventOutboxTable)
            .values({ eventType: "opinion_source_changed", payload: data })
            .returning({ id: realtimeEventOutboxTable.id });
        for (const event of events)
            await tx
                .insert(realtimeEventOutboxTopicTable)
                .values({
                    eventId: event.id,
                    topic: buildRealtimeConversationTopic({
                        conversationSlugId: data.conversationSlugId,
                    }),
                })
                .onConflictDoNothing();
    });
}

/** One content-free event invalidates cached descendants without enumerating them. */
export async function queueSourceInvalidationEvent(
    db: PostgresJsDatabase,
): Promise<void> {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const events = await tx
            .insert(realtimeEventOutboxTable)
            .values({ eventType: "sources_invalidated", payload: {} })
            .returning({ id: realtimeEventOutboxTable.id });
        for (const event of events)
            await tx.insert(realtimeEventOutboxTopicTable).values({
                eventId: event.id,
                topic: SOURCE_INVALIDATION_TOPIC,
            });
    });
}

const snapshotStatsFields = {
    conversationSlugId: conversationTable.slugId,
    ...snapshotCountFields,
    isClosed: conversationTable.isClosed,
};

function hasCheckpoint({
    db,
    viewId,
}: {
    db: PostgresJsDatabase;
    viewId: SQLWrapper;
}) {
    const reason = conversationViewSnapshotCheckpointReasonTable;
    return exists(
        db
            .select({ id: reason.id })
            .from(reason)
            .where(eq(reason.conversationViewSnapshotId, viewId)),
    ).mapWith((value: unknown) => value === true);
}

export async function queueConversationAnalysisUpdatedEventsForViewSnapshots({
    db,
    conversationViewSnapshotIds,
}: QueueConversationAnalysisUpdatedEventsForViewSnapshotsProps): Promise<void> {
    if (conversationViewSnapshotIds.length === 0) {
        return;
    }

    const primaryDb = getPrimaryDatabase(db);
    const rows = await primaryDb
        .select({
            ...snapshotStatsFields,
            analysisSnapshotId:
                conversationViewSnapshotTable.analysisSnapshotId,
            checkpointChanged: hasCheckpoint({
                db: primaryDb,
                viewId: conversationViewSnapshotTable.id,
            }),
        })
        .from(conversationViewSnapshotTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationViewSnapshotTable.conversationId,
            ),
        )
        .where(
            and(
                inArray(
                    conversationViewSnapshotTable.id,
                    conversationViewSnapshotIds,
                ),
                isNotNull(conversationViewSnapshotTable.activatedAt),
                isNotNull(conversationViewSnapshotTable.analysisSnapshotId),
            ),
        );

    const displayableGroupCountsByViewSnapshotId =
        await fetchDisplayableGroupCountsByViewSnapshotId({
            db: primaryDb,
            conversationViewSnapshotIds: rows.map(
                (row) => row.conversationViewSnapshotId,
            ),
        });

    const timestamp = Date.now();
    const values: (typeof realtimeEventOutboxTable.$inferInsert)[] = [];
    for (const row of rows) {
        if (row.analysisSnapshotId === null) {
            continue;
        }
        const payload: SSEEventDataByType["conversation_analysis_updated"] = {
            ...row,
            analysisSnapshotId: row.analysisSnapshotId,
            changeKind: "snapshot",
            displayableGroupCounts:
                displayableGroupCountsByViewSnapshotId.get(
                    row.conversationViewSnapshotId,
                ) ?? [],
            timestamp,
        };
        values.push({ eventType: "conversation_analysis_updated", payload });
    }

    if (values.length > 0) {
        await primaryDb.insert(realtimeEventOutboxTable).values(values);
    }
}

export async function queueConversationCommentStatsUpdatedEventsForViewSnapshots({
    db,
    conversationViewSnapshotIds,
    changedOpinionIds = [],
}: QueueConversationCommentStatsUpdatedEventsForViewSnapshotsProps): Promise<void> {
    if (conversationViewSnapshotIds.length === 0) {
        return;
    }

    const primaryDb = getPrimaryDatabase(db);
    const rows = await primaryDb
        .select(snapshotStatsFields)
        .from(conversationViewSnapshotTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationViewSnapshotTable.conversationId,
            ),
        )
        .where(
            and(
                isNotNull(conversationViewSnapshotTable.activatedAt),
                inArray(
                    conversationViewSnapshotTable.id,
                    conversationViewSnapshotIds,
                ),
            ),
        );

    await queueConversationCommentStatsUpdatedEvents({
        db: primaryDb,
        rows,
        changedOpinionIds,
    });
}

export async function queueConversationCommentStatsUpdatedEvents({
    db,
    rows,
    changedOpinionIds,
}: {
    db: PostgresJsDatabase;
    rows: readonly Omit<
        SSEEventDataByType["conversation_comment_stats_updated"],
        "opinionVoteCounts" | "timestamp"
    >[];
    changedOpinionIds: number[];
}): Promise<void> {
    const primaryDb = getPrimaryDatabase(db);
    const timestamp = Date.now();
    const values: (typeof realtimeEventOutboxTable.$inferInsert)[] = [];
    const countsByConversation = new Map<string, LiveOpinionVoteCount[]>();
    for (const row of rows) {
        let opinionVoteCounts = countsByConversation.get(
            row.conversationSlugId,
        );
        if (opinionVoteCounts === undefined) {
            opinionVoteCounts = await fetchEligibleOpinionVoteCounts({
                db: primaryDb,
                conversationSlugId: row.conversationSlugId,
                opinionIds: changedOpinionIds,
            });
            countsByConversation.set(row.conversationSlugId, opinionVoteCounts);
        }
        const payload: SSEEventDataByType["conversation_comment_stats_updated"] =
            {
                ...row,
                opinionVoteCounts,
                timestamp,
            };
        values.push({
            eventType: "conversation_comment_stats_updated",
            payload,
        });
    }

    if (values.length === 0) {
        return;
    }

    await primaryDb.insert(realtimeEventOutboxTable).values(values);
}

export async function fetchConversationAnalysisUpdatedEventForLatestViewSnapshot({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<SSEEventDataByType["conversation_analysis_updated"] | undefined> {
    const primaryDb = getPrimaryDatabase(db);
    const served = latestConversationDisplaySnapshot(primaryDb);
    const rows = await primaryDb
        .select({
            ...getColumns(served),
            conversationSlugId: conversationTable.slugId,
            isClosed: conversationTable.isClosed,
            checkpointChanged: hasCheckpoint({
                db: primaryDb,
                viewId: served.conversationViewSnapshotId,
            }),
        })
        .from(conversationTable)
        .innerJoinLateral(served, sql`true`)
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(primaryDb),
            ),
        )
        .limit(1);

    const row = rows.at(0);
    if (
        row?.analysisSnapshotId === undefined ||
        row.analysisSnapshotId === null
    ) {
        return undefined;
    }

    const displayableGroupCountsByViewSnapshotId =
        await fetchDisplayableGroupCountsByViewSnapshotId({
            db: primaryDb,
            conversationViewSnapshotIds: [row.conversationViewSnapshotId],
        });

    return {
        ...row,
        analysisSnapshotId: row.analysisSnapshotId,
        changeKind: "latest_state",
        displayableGroupCounts:
            displayableGroupCountsByViewSnapshotId.get(
                row.conversationViewSnapshotId,
            ) ?? [],
        timestamp: Date.now(),
    };
}

const deliveredEventFields = {
    id: realtimeEventOutboxTable.deliveryId,
    eventType: realtimeEventOutboxTable.eventType,
    payload: realtimeEventOutboxTable.payload,
};

interface RealtimeOutboxRow {
    id: number | null;
    eventType: string;
    payload: unknown;
}

export function parseRealtimeEventOutboxRow({
    id,
    eventType,
    payload,
}: RealtimeOutboxRow): ParsedRealtimeOutboxEvent | undefined {
    if (id === null) return undefined;
    switch (eventType) {
        case "sources_invalidated":
            return {
                id,
                event: "resync_required",
                data: {
                    cursor: formatRealtimeCursor(id) ?? "",
                    reason: "sources_changed",
                },
            };
        case "opinion_vote_counts_updated": {
            const result =
                zodSSEEventDataByType.opinion_vote_counts_updated.safeParse(
                    payload,
                );
            return result.success
                ? { id, event: eventType, data: result.data }
                : undefined;
        }
        case "opinion_updated": {
            const result =
                zodSSEEventDataByType.opinion_updated.safeParse(payload);
            if (!result.success) return undefined;
            // Never replay/broadcast a historical text copy after its source has
            // become private. Clients refetch the current authorized projection.
            const {
                conversationSlugId,
                opinionSlugId,
                previousSourceVersion,
                sourceVersion,
                timestamp,
            } = result.data;
            return {
                id,
                event: "opinion_source_changed",
                data: {
                    conversationSlugId,
                    opinionSlugId,
                    previousSourceVersion,
                    sourceVersion,
                    timestamp,
                },
            };
        }
        case "opinion_source_changed": {
            const result =
                zodSSEEventDataByType.opinion_source_changed.safeParse(payload);
            return result.success
                ? { id, event: eventType, data: result.data }
                : undefined;
        }
        case "opinion_redacted": {
            const parsed =
                zodSSEEventDataByType.opinion_redacted.safeParse(payload);
            return parsed.success
                ? { id, event: eventType, data: parsed.data }
                : undefined;
        }
        case "conversation_analysis_updated": {
            try {
                return {
                    id,
                    event: eventType,
                    data: zodSSEConversationAnalysisUpdatedData.parse(payload),
                };
            } catch {
                return undefined;
            }
        }
        case "conversation_comment_stats_updated": {
            const result =
                zodConversationCommentStatsUpdatedData.safeParse(payload);
            if (!result.success) {
                return undefined;
            }
            return {
                id,
                event: eventType,
                data: result.data,
            };
        }
        case "conversation_ranking_stats_updated": {
            const result =
                zodSSEConversationRankingStatsUpdatedData.safeParse(payload);
            if (!result.success) {
                return undefined;
            }
            return {
                id,
                event: eventType,
                data: result.data,
            };
        }
        case "conversation_qv_stats_updated": {
            const result =
                zodSSEEventDataByType.conversation_qv_stats_updated.safeParse(
                    payload,
                );
            return result.success
                ? { id, event: eventType, data: result.data }
                : undefined;
        }
        case "conversation_qv_calculation_updated": {
            const result =
                zodSSEEventDataByType.conversation_qv_calculation_updated.safeParse(
                    payload,
                );
            return result.success
                ? { id, event: eventType, data: result.data }
                : undefined;
        }
        case "conversation_results_visibility_updated":
        case "gathering_responses_updated":
        case "comparison_items_updated": {
            const result = zodSSEEventDataByType[eventType].safeParse(payload);
            return result.success
                ? { id, event: eventType, data: result.data }
                : undefined;
        }
        case "conversation_settings_updated": {
            const result =
                zodSSEConversationSettingsUpdatedData.safeParse(payload);
            if (!result.success) {
                return undefined;
            }
            return {
                id,
                event: eventType,
                data: result.data,
            };
        }
        case "conversation_survey_updated": {
            const result =
                zodSSEConversationSurveyUpdatedData.safeParse(payload);
            if (!result.success) {
                return undefined;
            }
            return {
                id,
                event: eventType,
                data: result.data,
            };
        }
        case "content_translation_updated": {
            const data = parseContentTranslationUpdatedData(payload);
            if (data === undefined) {
                return undefined;
            }
            return {
                id,
                event: eventType,
                data,
            };
        }
        case "auth_state_changed": {
            const result = authStateChangedPayload.safeParse(payload);
            if (!result.success) {
                return undefined;
            }
            return {
                id,
                event: eventType,
                data: result.data,
            };
        }
        default: {
            return undefined;
        }
    }
}

async function projectReplayEvents({
    db,
    rows,
}: {
    db: PostgresJsDatabase;
    rows: RealtimeOutboxRow[];
}): Promise<RealtimeReplayEvent[]> {
    const events = rows.map((row) => {
        const event = parseRealtimeEventOutboxRow(row);
        if (event === undefined || !isRealtimeReplayEvent(event)) {
            throw new Error("Realtime replay row could not be projected");
        }
        return event;
    });
    await redactRestrictedVoteCounts({ db, events });
    return events;
}

interface ReplayPage {
    db: PostgresJsDatabase;
    lastEventId: number;
    upperBound: number;
    limit: number;
}

export async function fetchConversationRealtimeEventsAfterId(
    params: ReplayPage & { conversationSlugId: string },
): Promise<RealtimeReplayEvent[]> {
    const rows = await fetchConversationReplayRows(params);
    return await projectReplayEvents({ db: params.db, rows });
}

async function fetchConversationReplayRows({
    db,
    conversationSlugId,
    lastEventId,
    upperBound,
    limit,
}: ReplayPage & { conversationSlugId: string }): Promise<RealtimeOutboxRow[]> {
    return await getPrimaryDatabase(db)
        .select(deliveredEventFields)
        .from(realtimeEventOutboxTable)
        .where(
            and(
                gt(realtimeEventOutboxTable.deliveryId, lastEventId),
                lte(realtimeEventOutboxTable.deliveryId, upperBound),
                inArray(realtimeEventOutboxTable.eventType, [
                    "opinion_vote_counts_updated",
                    "conversation_analysis_updated",
                    "conversation_ranking_stats_updated",
                    "conversation_qv_stats_updated",
                    "conversation_qv_calculation_updated",
                    "conversation_settings_updated",
                    "comparison_items_updated",
                    "conversation_survey_updated",
                    "opinion_updated",
                    "opinion_source_changed",
                    "opinion_redacted",
                ]),
                eq(
                    sql<string>`${realtimeEventOutboxTable.payload}->>'conversationSlugId'`,
                    conversationSlugId,
                ),
            ),
        )
        .orderBy(realtimeEventOutboxTable.deliveryId)
        .limit(limit);
}

export async function fetchRealtimeTopicEventsAfterId(
    params: ReplayPage & { topics: string[] },
): Promise<RealtimeReplayEvent[]> {
    const rows = await fetchTopicReplayRows(params);
    return await projectReplayEvents({ db: params.db, rows });
}

async function fetchTopicReplayRows({
    db,
    topics,
    lastEventId,
    upperBound,
    limit,
}: ReplayPage & { topics: string[] }): Promise<RealtimeOutboxRow[]> {
    return await getPrimaryDatabase(db)
        .selectDistinctOn(
            [realtimeEventOutboxTable.deliveryId],
            deliveredEventFields,
        )
        .from(realtimeEventOutboxTopicTable)
        .innerJoin(
            realtimeEventOutboxTable,
            eq(
                realtimeEventOutboxTable.id,
                realtimeEventOutboxTopicTable.eventId,
            ),
        )
        .where(
            and(
                gt(realtimeEventOutboxTable.deliveryId, lastEventId),
                lte(realtimeEventOutboxTable.deliveryId, upperBound),
                inArray(realtimeEventOutboxTopicTable.topic, [
                    ...topics,
                    SOURCE_INVALIDATION_TOPIC,
                ]),
            ),
        )
        .orderBy(realtimeEventOutboxTable.deliveryId)
        .limit(limit);
}

const REPLAY_PAGE_SIZE = 100;
const REPLAY_LIMIT = 1_000;

export async function fetchRealtimeSubscriptionReplay({
    db,
    subscription: { conversationSlugId, topics },
    lastEventId,
}: {
    db: PostgresJsDatabase;
    subscription: RealtimeSubscriptionRequest;
    lastEventId: number;
}): Promise<
    | { events: RealtimeReplayEvent[] }
    | { reason: "cursor_expired" | "replay_limit"; upperBound: number }
> {
    const replay = await readWithinRealtimeReplayWindow({
        db,
        lastEventId,
        read: async ({ db: tx, window }) => {
            const collected: RealtimeOutboxRow[] = [];
            let cursor = lastEventId;
            while (collected.length < REPLAY_LIMIT) {
                const page = {
                    db: tx,
                    lastEventId: cursor,
                    upperBound: window.upperBound,
                    limit: REPLAY_PAGE_SIZE,
                };
                const [conversationRows, topicRows] = await Promise.all([
                    conversationSlugId === undefined
                        ? []
                        : fetchConversationReplayRows({
                              ...page,
                              conversationSlugId,
                          }),
                    fetchTopicReplayRows({ ...page, topics }),
                ]);
                // Advance only through the first merged page so neither source
                // skips the other's deliveries, including redacted ones.
                const byId = new Map<number, RealtimeOutboxRow>();
                for (const row of [...conversationRows, ...topicRows]) {
                    if (row.id === null)
                        throw new Error("Missing replay delivery ID");
                    byId.set(row.id, row);
                }
                const entries = [...byId]
                    .sort(([a], [b]) => a - b)
                    .slice(0, REPLAY_PAGE_SIZE);
                for (const [id, row] of entries) {
                    collected.push(row);
                    cursor = id;
                }
                if (entries.length < REPLAY_PAGE_SIZE) break;
            }
            return collected;
        },
    });
    const { upperBound } = replay.window;
    if (replay.status === "resync_required") {
        return { reason: "cursor_expired", upperBound };
    }
    if (replay.value.length >= REPLAY_LIMIT) {
        return { reason: "replay_limit", upperBound };
    }
    // Release the retention lock before parsing, authorizing the full bounded
    // batch against current visibility, or writing to a client.
    return { events: await projectReplayEvents({ db, rows: replay.value }) };
}

export function createRealtimeEventOutboxBridge({
    db,
    config,
    log,
    realtimeSSEManager,
}: {
    db: PostgresJsDatabase;
    config: SharedConfigSchema;
    log: Pick<pino.BaseLogger, "info" | "warn" | "error">;
    realtimeSSEManager: RealtimeSSEManager;
}): RealtimeEventOutboxBridge {
    let listenerClient: ListenerClient | undefined;
    let listenerSubscription: ListenerSubscription | undefined;
    let isStarted = false;
    let isAcceptingNotifications = false;
    let isCatchupInitialized = false;
    let catchupRequestedDuringInitialization = false;
    let catchupInterval: NodeJS.Timeout | undefined;
    let dispatchRetry: NodeJS.Timeout | undefined;
    let lastCaughtUpOutboxId = 0;
    const primaryDb = getPrimaryDatabase(db);
    const projects = createProjectRealtime({
        db: primaryDb,
        streams: realtimeSSEManager,
        onError: (error) => {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "application_error", failure: "projectStats" },
                error,
            });
        },
    });

    const broadcastOutboxEvent = (
        realtimeEvent: ParsedRealtimeOutboxEvent,
    ): void => {
        switch (realtimeEvent.event) {
            case "resync_required":
                realtimeSSEManager.broadcastToAll({
                    event: "resync_required",
                    data: realtimeEvent.data,
                });
                break;
            case "opinion_vote_counts_updated":
            case "conversation_analysis_updated":
            case "conversation_comment_stats_updated":
            case "conversation_ranking_stats_updated":
            case "conversation_settings_updated":
            case "conversation_qv_stats_updated":
            case "conversation_results_visibility_updated":
            case "gathering_responses_updated":
            case "comparison_items_updated":
            case "conversation_qv_calculation_updated":
            case "opinion_source_changed":
            case "opinion_redacted":
            case "conversation_survey_updated": {
                realtimeSSEManager.broadcastToConversationSubscribers({
                    ...realtimeEvent,
                    conversationSlugId: realtimeEvent.data.conversationSlugId,
                });
                break;
            }
            case "content_translation_updated": {
                if (realtimeEvent.data.subject.kind === "project") {
                    realtimeSSEManager.broadcastToTopicSubscribers({
                        topic: buildProjectContentTranslationTopic({
                            projectSlug: realtimeEvent.data.subject.projectSlug,
                            targetLanguageCode:
                                realtimeEvent.data.targetLanguageCode,
                        }),
                        id: realtimeEvent.id,
                        event: realtimeEvent.event,
                        data: realtimeEvent.data,
                    });
                    break;
                }
                realtimeSSEManager.broadcastToTopicSubscribers({
                    topic: buildContentTranslationTopic({
                        conversationSlugId:
                            realtimeEvent.data.subject.conversationSlugId,
                        targetLanguageCode:
                            realtimeEvent.data.targetLanguageCode,
                    }),
                    id: realtimeEvent.id,
                    event: realtimeEvent.event,
                    data: realtimeEvent.data,
                });
                break;
            }
            case "auth_state_changed": {
                realtimeSSEManager.closeUsers({
                    userIds: realtimeEvent.data.userIds,
                });
                break;
            }
        }
    };

    const validateNotification = ({
        payload,
    }: {
        payload: string;
    }): boolean => {
        try {
            const parsedJson: unknown = JSON.parse(payload);
            const parsedPayload =
                zodRealtimeEventOutboxNotification.safeParse(parsedJson);
            if (parsedPayload.success) {
                return true;
            }
        } catch (_error: unknown) {
            // Invalid notifications are untrusted wake-up hints, not events.
        }

        log.warn("[RealtimeOutbox] Ignoring invalid notification payload");
        return false;
    };

    const cancelDispatchRetry = (): void => {
        clearTimeout(dispatchRetry);
        dispatchRetry = undefined;
    };

    const dispatchAndReadUpperBound = async (): Promise<number> => {
        const { upperBound, contended } =
            await fetchRealtimeDispatchProgress(primaryDb);
        if (!contended) {
            cancelDispatchRetry();
        } else if (isAcceptingNotifications && dispatchRetry === undefined) {
            // Retry through the same single-flight queue, without keeping a
            // transaction open or synchronizing all API instances on one tick.
            dispatchRetry = setTimeout(
                () => {
                    dispatchRetry = undefined;
                    requestPeriodicCatchup();
                },
                DISPATCH_RETRY_MS * (1 + Math.random()),
            );
            dispatchRetry.unref();
        }
        return upperBound;
    };

    const processPendingEvents = async (): Promise<void> => {
        const safeUpperBound = await dispatchAndReadUpperBound();
        if (lastCaughtUpOutboxId === safeUpperBound) return;

        do {
            const replay = await readWithinRealtimeReplayWindow({
                db: primaryDb,
                lastEventId: lastCaughtUpOutboxId,
                read: async ({ db: tx }) =>
                    await tx
                        .select(deliveredEventFields)
                        .from(realtimeEventOutboxTable)
                        .where(
                            and(
                                gt(
                                    realtimeEventOutboxTable.deliveryId,
                                    lastCaughtUpOutboxId,
                                ),
                                lte(
                                    realtimeEventOutboxTable.deliveryId,
                                    safeUpperBound,
                                ),
                            ),
                        )
                        .orderBy(realtimeEventOutboxTable.deliveryId)
                        .limit(EVENT_CATCHUP_BATCH_SIZE),
            });
            if (replay.status === "resync_required") {
                realtimeSSEManager.closeAllForResync();
                lastCaughtUpOutboxId = replay.window.upperBound;
                return;
            }
            const rows = replay.value;

            if (rows.length === 0) {
                // Delivery assignments and their upper bound commit together;
                // late business commits receive a later delivery ID.
                lastCaughtUpOutboxId = safeUpperBound;
                return;
            }

            projects.receive(rows);
            const notificationIds = new Map<number, number>();
            for (const row of rows) {
                if (
                    row.id === null ||
                    row.eventType !== "native_export_notification"
                )
                    continue;
                const event = exportNotificationPayload.safeParse(row.payload);
                if (event.success)
                    notificationIds.set(row.id, event.data.notificationId);
            }
            const exportEvents = await fetchExportNotificationEvents({
                db: primaryDb,
                notificationIds: [...notificationIds.values()],
            });
            if (realtimeSSEManager.hasInboxConnections) {
                const { recipients, management } = await inboxRefreshRecipients(
                    {
                        db: primaryDb,
                        rows,
                    },
                );
                for (const event of exportEvents.values())
                    recipients.add(event.userId);
                realtimeSSEManager.refreshInboxes({ recipients, management });
            }
            const events = rows.map(parseRealtimeEventOutboxRow);
            await redactRestrictedVoteCounts({ db: primaryDb, events });
            for (const [index, row] of rows.entries()) {
                if (row.id === null) continue;
                const event = events[index];
                try {
                    if (row.eventType === "native_export_notification") {
                        const notificationId = notificationIds.get(row.id);
                        const event =
                            notificationId === undefined
                                ? undefined
                                : exportEvents.get(notificationId);
                        if (event)
                            realtimeSSEManager.broadcastToUser(
                                event.userId,
                                event.notification,
                            );
                    } else if (event !== undefined) {
                        broadcastOutboxEvent(event);
                    } else if (
                        row.eventType !== "inbox_changed" &&
                        row.eventType !== "project_changed"
                    ) {
                        realtimeSSEManager.closeAllForResync();
                        log.warn(
                            "[RealtimeOutbox] Ignoring unsupported event type",
                        );
                    }
                } catch (error: unknown) {
                    throw new Error(
                        `[RealtimeOutbox] Failed to process catch-up row ${String(row.id)}`,
                        { cause: error },
                    );
                }
                lastCaughtUpOutboxId = row.id;
            }
        } while (lastCaughtUpOutboxId < safeUpperBound);
    };

    const catchupRequestQueue = createCatchupRequestQueue({
        task: processPendingEvents,
        onError: (error): void => {
            log.error(error, "[RealtimeOutbox] Failed to catch up events");
        },
    });

    const requestCatchupForNotification = ({
        payload,
    }: {
        payload: string;
    }): void => {
        if (!validateNotification({ payload })) {
            return;
        }
        if (!isCatchupInitialized) {
            catchupRequestedDuringInitialization = true;
            return;
        }
        catchupRequestQueue.request();
    };

    const requestPeriodicCatchup = (): void => {
        if (!isCatchupInitialized) {
            return;
        }
        catchupRequestQueue.request();
    };

    return {
        start: async (): Promise<void> => {
            if (isStarted) {
                return;
            }

            listenerClient = await createPostgresClient(config, log, false);
            isAcceptingNotifications = true;
            try {
                await initializeRealtimeDispatch(primaryDb);
                listenerSubscription = await listenerClient.listen(
                    REALTIME_EVENT_OUTBOX_CHANNEL,
                    (payload) => {
                        if (!isAcceptingNotifications) {
                            return;
                        }
                        requestCatchupForNotification({ payload });
                    },
                );
                lastCaughtUpOutboxId = await dispatchAndReadUpperBound();
                isCatchupInitialized = true;
                isStarted = true;
                if (catchupRequestedDuringInitialization) {
                    catchupRequestedDuringInitialization = false;
                    catchupRequestQueue.request();
                }
                catchupInterval = setInterval(() => {
                    requestPeriodicCatchup();
                }, EVENT_CATCHUP_INTERVAL_MS);
                catchupInterval.unref();
                log.info("[RealtimeOutbox] Listening for realtime DB events");
            } catch (error: unknown) {
                isAcceptingNotifications = false;
                cancelDispatchRetry();
                isCatchupInitialized = false;
                catchupRequestedDuringInitialization = false;
                if (listenerSubscription !== undefined) {
                    await listenerSubscription.unlisten();
                    listenerSubscription = undefined;
                }
                await listenerClient.end({ timeout: 5 });
                listenerClient = undefined;
                throw error;
            }
        },
        shutdown: async (): Promise<void> => {
            isAcceptingNotifications = false;
            cancelDispatchRetry();
            isCatchupInitialized = false;
            catchupRequestedDuringInitialization = false;
            if (catchupInterval !== undefined) {
                clearInterval(catchupInterval);
                catchupInterval = undefined;
            }

            if (listenerSubscription !== undefined) {
                try {
                    await listenerSubscription.unlisten();
                } catch (error: unknown) {
                    log.error(
                        error,
                        "[RealtimeOutbox] Failed to stop realtime DB intake",
                    );
                }
                listenerSubscription = undefined;
            }

            await catchupRequestQueue.waitForIdle();
            await projects.shutdown();

            const client = listenerClient;
            try {
                if (client !== undefined) {
                    await client.end({ timeout: 5 });
                }
            } finally {
                listenerClient = undefined;
                isStarted = false;
            }
        },
    };
}
