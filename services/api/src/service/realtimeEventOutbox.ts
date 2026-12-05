import {
    and,
    count,
    desc,
    eq,
    gt,
    inArray,
    isNotNull,
    isNull,
    lte,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type pino from "pino";
import { z } from "zod";
import type { SharedConfigSchema } from "@/shared-backend/config.js";
import {
    createPostgresClient,
    getPrimaryDatabase,
} from "@/shared-backend/db.js";
import {
    conversationTable,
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
} from "./realtimeSSE.js";
import { authStateChangedPayload } from "./authSession.js";
import { readWithinRealtimeReplayWindow } from "./realtimeReplayWindow.js";
import { fetchExportNotificationEvents } from "./conversationExport/notifications.js";
import {
    fetchDeliveredEventUpperBound,
    initializeRealtimeDispatch,
} from "./realtimeEventDispatch.js";
import { formatRealtimeCursor } from "@/shared/utils/realtimeCursor.js";

const REALTIME_EVENT_OUTBOX_CHANNEL = "realtime_event_outbox";
const exportNotificationPayload = z.object({
    notificationId: z.int().positive(),
});
const EVENT_CATCHUP_INTERVAL_MS = 30 * 1000;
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

type RealtimeReplayEvent =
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

interface QueueConversationAnalysisUpdatedEventsForLatestViewSnapshotsProps {
    db: PostgresJsDatabase;
    conversationIds: number[];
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
        })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                inArray(opinionTable.id, uniqueOpinionIds),
                isNotNull(opinionTable.currentContentId),
            ),
        );
    const firstOpinion = opinions.at(0);
    if (firstOpinion === undefined) return [];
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
    const opinionVoteCounts = await fetchEligibleOpinionVoteCounts({
        db,
        conversationSlugId,
        opinionIds,
    });
    if (opinionVoteCounts.length === 0) return;
    const payload: SSEEventDataByType["opinion_vote_counts_updated"] = {
        conversationSlugId,
        opinionVoteCounts,
        timestamp: Date.now(),
    };
    await db.insert(realtimeEventOutboxTable).values({
        eventType: "opinion_vote_counts_updated",
        payload,
    });
}

export async function queueConversationSurveyUpdatedEvent({
    db,
    conversationSlugId,
    configChanged,
}: QueueConversationSurveyUpdatedEventProps): Promise<void> {
    const payload: SSEEventDataByType["conversation_survey_updated"] = {
        conversationSlugId,
        configChanged,
        timestamp: Date.now(),
    };

    await db.insert(realtimeEventOutboxTable).values({
        eventType: "conversation_survey_updated",
        payload,
    });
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
            conversationSlugId: conversationTable.slugId,
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            analysisSnapshotId:
                conversationViewSnapshotTable.analysisSnapshotId,
            opinionCount: conversationViewSnapshotTable.opinionCount,
            voteCount: conversationViewSnapshotTable.voteCount,
            participantCount: conversationViewSnapshotTable.participantCount,
            totalOpinionCount: conversationViewSnapshotTable.totalOpinionCount,
            totalVoteCount: conversationViewSnapshotTable.totalVoteCount,
            totalParticipantCount:
                conversationViewSnapshotTable.totalParticipantCount,
            moderatedOpinionCount:
                conversationViewSnapshotTable.moderatedOpinionCount,
            hiddenOpinionCount:
                conversationViewSnapshotTable.hiddenOpinionCount,
            isClosed: conversationViewSnapshotTable.isClosed,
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

    const checkpointRows = await primaryDb
        .select({
            conversationViewSnapshotId:
                conversationViewSnapshotCheckpointReasonTable.conversationViewSnapshotId,
        })
        .from(conversationViewSnapshotCheckpointReasonTable)
        .where(
            inArray(
                conversationViewSnapshotCheckpointReasonTable.conversationViewSnapshotId,
                conversationViewSnapshotIds,
            ),
        );
    const checkpointViewSnapshotIds = new Set(
        checkpointRows.map((row) => row.conversationViewSnapshotId),
    );
    const displayableGroupCountsByViewSnapshotId =
        await fetchDisplayableGroupCountsByViewSnapshotId({
            db: primaryDb,
            conversationViewSnapshotIds,
        });

    const timestamp = Date.now();
    const values: (typeof realtimeEventOutboxTable.$inferInsert)[] = [];
    for (const row of rows) {
        if (row.analysisSnapshotId === null) {
            continue;
        }
        const payload: SSEEventDataByType["conversation_analysis_updated"] = {
            conversationSlugId: row.conversationSlugId,
            conversationViewSnapshotId: row.conversationViewSnapshotId,
            analysisSnapshotId: row.analysisSnapshotId,
            changeKind: "snapshot",
            checkpointChanged: checkpointViewSnapshotIds.has(
                row.conversationViewSnapshotId,
            ),
            displayableGroupCounts:
                displayableGroupCountsByViewSnapshotId.get(
                    row.conversationViewSnapshotId,
                ) ?? [],
            opinionCount: row.opinionCount,
            voteCount: row.voteCount,
            participantCount: row.participantCount,
            totalOpinionCount: row.totalOpinionCount,
            totalVoteCount: row.totalVoteCount,
            totalParticipantCount: row.totalParticipantCount,
            moderatedOpinionCount: row.moderatedOpinionCount,
            hiddenOpinionCount: row.hiddenOpinionCount,
            isClosed: row.isClosed,
            timestamp,
        };
        values.push({ eventType: "conversation_analysis_updated", payload });
    }

    if (values.length === 0) {
        return;
    }

    await primaryDb.insert(realtimeEventOutboxTable).values(values);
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
        .select({
            conversationSlugId: conversationTable.slugId,
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            opinionCount: conversationViewSnapshotTable.opinionCount,
            voteCount: conversationViewSnapshotTable.voteCount,
            participantCount: conversationViewSnapshotTable.participantCount,
            totalOpinionCount: conversationViewSnapshotTable.totalOpinionCount,
            totalVoteCount: conversationViewSnapshotTable.totalVoteCount,
            totalParticipantCount:
                conversationViewSnapshotTable.totalParticipantCount,
            moderatedOpinionCount:
                conversationViewSnapshotTable.moderatedOpinionCount,
            hiddenOpinionCount:
                conversationViewSnapshotTable.hiddenOpinionCount,
            isClosed: conversationViewSnapshotTable.isClosed,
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
            inArray(
                conversationViewSnapshotTable.id,
                conversationViewSnapshotIds,
            ),
        );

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
                conversationSlugId: row.conversationSlugId,
                conversationViewSnapshotId: row.conversationViewSnapshotId,
                opinionCount: row.opinionCount,
                voteCount: row.voteCount,
                participantCount: row.participantCount,
                totalOpinionCount: row.totalOpinionCount,
                totalVoteCount: row.totalVoteCount,
                totalParticipantCount: row.totalParticipantCount,
                moderatedOpinionCount: row.moderatedOpinionCount,
                hiddenOpinionCount: row.hiddenOpinionCount,
                isClosed: row.isClosed,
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

export async function queueConversationAnalysisUpdatedEventsForLatestViewSnapshots({
    db,
    conversationIds,
}: QueueConversationAnalysisUpdatedEventsForLatestViewSnapshotsProps): Promise<void> {
    const uniqueConversationIds = Array.from(new Set(conversationIds));
    if (uniqueConversationIds.length === 0) {
        return;
    }

    const primaryDb = getPrimaryDatabase(db);
    const rows = await primaryDb
        .selectDistinctOn([conversationViewSnapshotTable.conversationId], {
            conversationSlugId: conversationTable.slugId,
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            analysisSnapshotId:
                conversationViewSnapshotTable.analysisSnapshotId,
            opinionCount: conversationViewSnapshotTable.opinionCount,
            voteCount: conversationViewSnapshotTable.voteCount,
            participantCount: conversationViewSnapshotTable.participantCount,
            totalOpinionCount: conversationViewSnapshotTable.totalOpinionCount,
            totalVoteCount: conversationViewSnapshotTable.totalVoteCount,
            totalParticipantCount:
                conversationViewSnapshotTable.totalParticipantCount,
            moderatedOpinionCount:
                conversationViewSnapshotTable.moderatedOpinionCount,
            hiddenOpinionCount:
                conversationViewSnapshotTable.hiddenOpinionCount,
            isClosed: conversationViewSnapshotTable.isClosed,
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
                    conversationViewSnapshotTable.conversationId,
                    uniqueConversationIds,
                ),
                isNotNull(conversationViewSnapshotTable.activatedAt),
                isNotNull(conversationViewSnapshotTable.analysisSnapshotId),
            ),
        )
        .orderBy(
            conversationViewSnapshotTable.conversationId,
            desc(conversationViewSnapshotTable.createdAt),
            desc(conversationViewSnapshotTable.id),
        );

    const timestamp = Date.now();
    const values: (typeof realtimeEventOutboxTable.$inferInsert)[] = [];
    const displayableGroupCountsByViewSnapshotId =
        await fetchDisplayableGroupCountsByViewSnapshotId({
            db: primaryDb,
            conversationViewSnapshotIds: rows.map(
                (row) => row.conversationViewSnapshotId,
            ),
        });
    for (const row of rows) {
        if (row.analysisSnapshotId === null) {
            continue;
        }
        const payload: SSEEventDataByType["conversation_analysis_updated"] = {
            conversationSlugId: row.conversationSlugId,
            conversationViewSnapshotId: row.conversationViewSnapshotId,
            analysisSnapshotId: row.analysisSnapshotId,
            changeKind: "snapshot",
            checkpointChanged: false,
            displayableGroupCounts:
                displayableGroupCountsByViewSnapshotId.get(
                    row.conversationViewSnapshotId,
                ) ?? [],
            opinionCount: row.opinionCount,
            voteCount: row.voteCount,
            participantCount: row.participantCount,
            totalOpinionCount: row.totalOpinionCount,
            totalVoteCount: row.totalVoteCount,
            totalParticipantCount: row.totalParticipantCount,
            moderatedOpinionCount: row.moderatedOpinionCount,
            hiddenOpinionCount: row.hiddenOpinionCount,
            isClosed: row.isClosed,
            timestamp,
        };
        values.push({ eventType: "conversation_analysis_updated", payload });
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
    const rows = await primaryDb
        .selectDistinctOn([conversationViewSnapshotTable.conversationId], {
            conversationSlugId: conversationTable.slugId,
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            analysisSnapshotId:
                conversationViewSnapshotTable.analysisSnapshotId,
            opinionCount: conversationViewSnapshotTable.opinionCount,
            voteCount: conversationViewSnapshotTable.voteCount,
            participantCount: conversationViewSnapshotTable.participantCount,
            totalOpinionCount: conversationViewSnapshotTable.totalOpinionCount,
            totalVoteCount: conversationViewSnapshotTable.totalVoteCount,
            totalParticipantCount:
                conversationViewSnapshotTable.totalParticipantCount,
            moderatedOpinionCount:
                conversationViewSnapshotTable.moderatedOpinionCount,
            hiddenOpinionCount:
                conversationViewSnapshotTable.hiddenOpinionCount,
            isClosed: conversationViewSnapshotTable.isClosed,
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
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                isNotNull(conversationViewSnapshotTable.activatedAt),
                isNotNull(conversationViewSnapshotTable.analysisSnapshotId),
            ),
        )
        .orderBy(
            conversationViewSnapshotTable.conversationId,
            desc(conversationViewSnapshotTable.createdAt),
            desc(conversationViewSnapshotTable.id),
        )
        .limit(1);

    const row = rows.at(0);
    if (
        row?.analysisSnapshotId === undefined ||
        row.analysisSnapshotId === null
    ) {
        return undefined;
    }

    const checkpointRows = await primaryDb
        .select({
            conversationViewSnapshotId:
                conversationViewSnapshotCheckpointReasonTable.conversationViewSnapshotId,
        })
        .from(conversationViewSnapshotCheckpointReasonTable)
        .where(
            eq(
                conversationViewSnapshotCheckpointReasonTable.conversationViewSnapshotId,
                row.conversationViewSnapshotId,
            ),
        )
        .limit(1);
    const displayableGroupCountsByViewSnapshotId =
        await fetchDisplayableGroupCountsByViewSnapshotId({
            db: primaryDb,
            conversationViewSnapshotIds: [row.conversationViewSnapshotId],
        });

    return {
        conversationSlugId: row.conversationSlugId,
        conversationViewSnapshotId: row.conversationViewSnapshotId,
        analysisSnapshotId: row.analysisSnapshotId,
        changeKind: "latest_state",
        checkpointChanged: checkpointRows.length > 0,
        displayableGroupCounts:
            displayableGroupCountsByViewSnapshotId.get(
                row.conversationViewSnapshotId,
            ) ?? [],
        opinionCount: row.opinionCount,
        voteCount: row.voteCount,
        participantCount: row.participantCount,
        totalOpinionCount: row.totalOpinionCount,
        totalVoteCount: row.totalVoteCount,
        totalParticipantCount: row.totalParticipantCount,
        moderatedOpinionCount: row.moderatedOpinionCount,
        hiddenOpinionCount: row.hiddenOpinionCount,
        isClosed: row.isClosed,
        timestamp: Date.now(),
    };
}

export function parseRealtimeEventOutboxRow({
    id,
    eventType,
    payload,
}: {
    id: number | null;
    eventType: string;
    payload: unknown;
}): ParsedRealtimeOutboxEvent | undefined {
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
        case "comparison_items_updated": {
            const result =
                zodSSEEventDataByType.comparison_items_updated.safeParse(
                    payload,
                );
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

export async function fetchConversationRealtimeEventsAfterId({
    db,
    conversationSlugId,
    lastEventId,
    upperBound,
    limit,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    lastEventId: number;
    upperBound: number;
    limit: number;
}): Promise<RealtimeReplayEvent[]> {
    const primaryDb = getPrimaryDatabase(db);
    const rows = await primaryDb
        .select({
            id: realtimeEventOutboxTable.deliveryId,
            eventType: realtimeEventOutboxTable.eventType,
            payload: realtimeEventOutboxTable.payload,
        })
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

    const events: RealtimeReplayEvent[] = [];
    for (const row of rows) {
        const event = parseRealtimeEventOutboxRow(row);
        if (event === undefined || !isRealtimeReplayEvent(event))
            throw new Error("Realtime replay row could not be projected");
        events.push(event);
    }
    return events;
}

export async function fetchRealtimeTopicEventsAfterId({
    db,
    topics,
    lastEventId,
    upperBound,
    limit,
}: {
    db: PostgresJsDatabase;
    topics: string[];
    lastEventId: number;
    upperBound: number;
    limit: number;
}): Promise<RealtimeReplayEvent[]> {
    const primaryDb = getPrimaryDatabase(db);
    const rows = await primaryDb
        .selectDistinctOn([realtimeEventOutboxTable.deliveryId], {
            id: realtimeEventOutboxTable.deliveryId,
            eventType: realtimeEventOutboxTable.eventType,
            payload: realtimeEventOutboxTable.payload,
        })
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

    const events: RealtimeReplayEvent[] = [];
    for (const row of rows) {
        const event = parseRealtimeEventOutboxRow(row);
        if (event === undefined || !isRealtimeReplayEvent(event))
            throw new Error("Realtime replay row could not be projected");
        events.push(event);
    }
    return events;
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
    let lastCaughtUpOutboxId = 0;
    const primaryDb = getPrimaryDatabase(db);

    const broadcastOutboxRow = ({
        id,
        eventType,
        payload,
    }: {
        id: number | null;
        eventType: string;
        payload: unknown;
    }): void => {
        const realtimeEvent = parseRealtimeEventOutboxRow({
            id,
            eventType,
            payload,
        });
        if (realtimeEvent === undefined) {
            realtimeSSEManager.closeAllForResync();
            log.warn(
                `[RealtimeOutbox] Ignoring unsupported event type ${eventType}`,
            );
            return;
        }

        switch (realtimeEvent.event) {
            case "resync_required":
                realtimeSSEManager.broadcastToAll({
                    event: "resync_required",
                    data: realtimeEvent.data,
                });
                break;
            case "opinion_vote_counts_updated": {
                realtimeSSEManager.broadcastToConversationSubscribers({
                    conversationSlugId: realtimeEvent.data.conversationSlugId,
                    id: realtimeEvent.id,
                    event: realtimeEvent.event,
                    data: realtimeEvent.data,
                });
                break;
            }
            case "conversation_analysis_updated": {
                realtimeSSEManager.broadcastToConversationSubscribers({
                    conversationSlugId: realtimeEvent.data.conversationSlugId,
                    id: realtimeEvent.id,
                    event: realtimeEvent.event,
                    data: realtimeEvent.data,
                });
                break;
            }
            case "conversation_comment_stats_updated": {
                realtimeSSEManager.broadcastToConversationSubscribers({
                    conversationSlugId: realtimeEvent.data.conversationSlugId,
                    id: realtimeEvent.id,
                    event: realtimeEvent.event,
                    data: realtimeEvent.data,
                });
                break;
            }
            case "conversation_ranking_stats_updated": {
                realtimeSSEManager.broadcastToConversationSubscribers({
                    conversationSlugId: realtimeEvent.data.conversationSlugId,
                    id: realtimeEvent.id,
                    event: realtimeEvent.event,
                    data: realtimeEvent.data,
                });
                break;
            }
            case "conversation_settings_updated": {
                realtimeSSEManager.broadcastToConversationSubscribers({
                    conversationSlugId: realtimeEvent.data.conversationSlugId,
                    id: realtimeEvent.id,
                    event: realtimeEvent.event,
                    data: realtimeEvent.data,
                });
                break;
            }
            case "conversation_qv_stats_updated":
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

    const processPendingEvents = async (): Promise<void> => {
        const safeUpperBound = await fetchDeliveredEventUpperBound(primaryDb);

        do {
            const replay = await readWithinRealtimeReplayWindow({
                db: primaryDb,
                lastEventId: lastCaughtUpOutboxId,
                read: async ({ db: tx }) =>
                    await tx
                        .select({
                            id: realtimeEventOutboxTable.deliveryId,
                            eventType: realtimeEventOutboxTable.eventType,
                            payload: realtimeEventOutboxTable.payload,
                        })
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
            for (const row of rows) {
                if (row.id === null) continue;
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
                    } else {
                        broadcastOutboxRow(row);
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
                lastCaughtUpOutboxId =
                    await fetchDeliveredEventUpperBound(primaryDb);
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
