import {
    and,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    ne,
    or,
    sql,
    sum,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getReplicaDatabase,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import type { SqlExpression } from "@/utils/sqlExpression.js";
import {
    fetchGatheringDisplayCounts,
    gatheringDisplayCountsQuery,
} from "./gatheringDisplayCounts.js";
import {
    comparisonAnalysisCloseTable,
    conversationAnalysisCloseTable,
    conversationTable,
    conversationViewSnapshotTable,
    projectTable,
    rankingConversationConfigTable,
    qvConfigTable,
    qvLiveStatsTable,
    qvCalculationStateTable,
    qvCalculationTable,
} from "@/shared-backend/schema.js";
import { currentAnalysisCloseCondition } from "./closedAnalysisQueries.js";
import { servedPolisViewQueries } from "./opinionGroupAnalysis.js";
import { projectListedForDiscovery } from "./conversationDiscovery.js";
import { anyIdIn } from "./moderationBatches.js";
import { discoverableProjectConversation } from "./explore/activity.js";
import { servedComparisonStatsSnapshot } from "./comparisonSnapshots.js";
import type { z } from "zod";
import type { zodComparisonCloseSelectionVersion } from "@/shared/types/zod.js";

export interface ConversationDisplayCounts {
    gatheringResponseCount?: number;
    conversationId: number;
    isClosed: boolean;
    isClosingFinalized: boolean;
    conversationViewSnapshotId: number | undefined;
    rankingStatsSnapshotId: number | undefined;
    comparisonCloseSelectionVersion?: z.infer<
        typeof zodComparisonCloseSelectionVersion
    >;
    qvStatsRevision: number | undefined;
    qvLifecycle:
        | {
              generation: number;
              calculationStatus:
                  | "queued"
                  | "running"
                  | "ready"
                  | "failed"
                  | undefined;
          }
        | undefined;
    opinionCount: number;
    voteCount: number;
    participantCount: number;
    totalOpinionCount: number;
    totalVoteCount: number;
    totalParticipantCount: number;
    moderatedOpinionCount: number;
    hiddenOpinionCount: number;
}

export function conversationDisplayCount({
    rankingCount,
    snapshotCount,
    qvCount,
}: {
    rankingCount: SqlExpression<number>;
    snapshotCount: SqlExpression<number>;
    qvCount?: SqlExpression<number>;
}) {
    // PostgreSQL CASE/greatest have no Drizzle helpers. Imported ranking counts
    // retain the snapshot baseline only until the first completed scoring pass.
    return sql<number>`case when ${conversationTable.conversationType} = 'gathering' then 0
        when ${conversationTable.prioritizationType} = 'comparisons' then
        case when ${rankingConversationConfigTable.processedScoringInputRevision} >= 0
            then ${rankingCount} else greatest(${rankingCount}, ${snapshotCount}) end
        when ${conversationTable.prioritizationType} = 'qv' then ${qvCount ?? sql`0`}
        else ${snapshotCount} end`.mapWith(Number);
}

export const snapshotCountFields = {
    conversationViewSnapshotId: conversationViewSnapshotTable.id,
    opinionCount: conversationViewSnapshotTable.opinionCount,
    voteCount: conversationViewSnapshotTable.voteCount,
    participantCount: conversationViewSnapshotTable.participantCount,
    totalOpinionCount: conversationViewSnapshotTable.totalOpinionCount,
    totalVoteCount: conversationViewSnapshotTable.totalVoteCount,
    totalParticipantCount: conversationViewSnapshotTable.totalParticipantCount,
    moderatedOpinionCount: conversationViewSnapshotTable.moderatedOpinionCount,
    hiddenOpinionCount: conversationViewSnapshotTable.hiddenOpinionCount,
};

export function latestConversationDisplaySnapshot(db: ReplicaDatabase) {
    const view = conversationViewSnapshotTable;
    const fields = {
        ...snapshotCountFields,
        analysisSnapshotId: view.analysisSnapshotId,
    };
    const { ordinaryFilter, closedFilter } = servedPolisViewQueries({
        db,
        selector: "outer",
    });
    const sameConversation = eq(view.conversationId, conversationTable.id);
    // Keep the indexed lookup for open activities and pre-analysis baselines.
    // A finalized Mapping instead reads the exact view served by its report.
    const ordinary = db
        .select(fields)
        .from(view)
        .where(and(sameConversation, ordinaryFilter))
        .orderBy(desc(view.createdAt), desc(view.id))
        .limit(1);
    const closed = db
        .select(fields)
        .from(view)
        .where(and(sameConversation, closedFilter));
    return ordinary.unionAll(closed).as("latest_conversation_display_snapshot");
}

function buildConversationDisplayCountsQuery({
    db,
    scope,
}: {
    db: ReplicaDatabase;
    scope:
        | "directory"
        | { conversationIds: readonly number[] }
        | { projectIds: readonly number[] };
}) {
    const latestSnapshot = latestConversationDisplaySnapshot(db);
    const ranking = servedComparisonStatsSnapshot(db);
    const source = db
        .select({
            conversationId: sql<number>`${conversationTable.id}`.as(
                "display_conversation_id",
            ),
            projectId: conversationTable.projectId,
            conversationType: conversationTable.conversationType,
            isClosed: conversationTable.isClosed,
            closedFinalizedAt: conversationTable.closedFinalizedAt,
            conversationViewSnapshotId:
                latestSnapshot.conversationViewSnapshotId,
            rankingStatsSnapshotId: ranking.id,
            comparisonCloseId: comparisonAnalysisCloseTable.closeId,
            servedResultRevision:
                conversationAnalysisCloseTable.servedResultRevision,
            qvStatsRevision: qvLiveStatsTable.revision,
            qvCalculationStatus: qvCalculationTable.status,
            qvGeneration: qvCalculationStateTable.generation,
            opinionCount: conversationDisplayCount({
                rankingCount: sql<number>`coalesce(${ranking.itemCount}, ${rankingConversationConfigTable.itemCount})`,
                snapshotCount: latestSnapshot.opinionCount,
                qvCount: qvConfigTable.itemCount,
            }).as("display_opinion_count"),
            voteCount: conversationDisplayCount({
                rankingCount: sql<number>`coalesce(${ranking.voteCount}, ${rankingConversationConfigTable.voteCount})`,
                snapshotCount: latestSnapshot.voteCount,
            }).as("display_vote_count"),
            participantCount: conversationDisplayCount({
                rankingCount: sql<number>`coalesce(${ranking.participantCount}, ${rankingConversationConfigTable.participantCount})`,
                snapshotCount: latestSnapshot.participantCount,
                qvCount:
                    sql<number>`coalesce(${qvLiveStatsTable.participantCount}, 0)`.mapWith(
                        Number,
                    ),
            }).as("display_participant_count"),
            totalOpinionCount: conversationDisplayCount({
                rankingCount: sql<number>`coalesce(${ranking.totalItemCount}, ${rankingConversationConfigTable.totalItemCount})`,
                snapshotCount: latestSnapshot.totalOpinionCount,
                qvCount: qvConfigTable.itemCount,
            }),
            totalVoteCount: conversationDisplayCount({
                rankingCount: sql<number>`coalesce(${ranking.totalVoteCount}, ${rankingConversationConfigTable.totalVoteCount})`,
                snapshotCount: latestSnapshot.totalVoteCount,
            }),
            totalParticipantCount: conversationDisplayCount({
                rankingCount: sql<number>`coalesce(${ranking.totalParticipantCount}, ${rankingConversationConfigTable.totalParticipantCount})`,
                snapshotCount: latestSnapshot.totalParticipantCount,
                qvCount:
                    sql<number>`coalesce(${qvLiveStatsTable.participantCount}, 0)`.mapWith(
                        Number,
                    ),
            }),
            moderatedOpinionCount:
                sql<number>`case when ${conversationTable.conversationType} = 'polis' then ${latestSnapshot.moderatedOpinionCount} else 0 end`.mapWith(
                    Number,
                ),
            hiddenOpinionCount:
                sql<number>`case when ${conversationTable.conversationType} = 'polis' then ${latestSnapshot.hiddenOpinionCount} else 0 end`.mapWith(
                    Number,
                ),
        })
        .from(conversationTable);
    const conversations =
        scope === "directory"
            ? source.innerJoin(
                  projectTable,
                  and(
                      eq(projectTable.id, conversationTable.projectId),
                      projectListedForDiscovery(),
                  ),
              )
            : source;
    return conversations
        .leftJoinLateral(latestSnapshot, sql`true`)
        .leftJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
            ),
        )
        .leftJoin(
            conversationAnalysisCloseTable,
            and(
                eq(conversationTable.prioritizationType, "comparisons"),
                currentAnalysisCloseCondition(),
            ),
        )
        .leftJoin(
            comparisonAnalysisCloseTable,
            eq(
                comparisonAnalysisCloseTable.closeId,
                conversationAnalysisCloseTable.id,
            ),
        )
        .leftJoinLateral(ranking, sql`true`)
        .leftJoin(
            qvCalculationStateTable,
            and(
                eq(
                    qvCalculationStateTable.conversationId,
                    conversationTable.id,
                ),
                eq(conversationTable.prioritizationType, "qv"),
            ),
        )
        .leftJoin(
            qvCalculationTable,
            and(
                eq(qvCalculationTable.conversationId, conversationTable.id),
                eq(
                    qvCalculationTable.generation,
                    qvCalculationStateTable.generation,
                ),
            ),
        )
        .leftJoin(
            qvLiveStatsTable,
            eq(qvLiveStatsTable.conversationId, conversationTable.id),
        )
        .leftJoin(
            qvConfigTable,
            eq(qvConfigTable.id, conversationTable.creditVotingConfigId),
        )
        .where(
            and(
                scope === "directory"
                    ? and(
                          discoverableProjectConversation(db),
                          ne(conversationTable.conversationType, "gathering"),
                      )
                    : "projectIds" in scope
                      ? and(
                            eq(
                                conversationTable.projectId,
                                anyIdIn(scope.projectIds),
                            ),
                            ne(conversationTable.conversationType, "gathering"),
                            isNull(conversationTable.deletedAt),
                            isNotNull(conversationTable.currentContentId),
                            eq(conversationTable.isImporting, false),
                        )
                      : inArray(conversationTable.id, scope.conversationIds),
                or(
                    eq(conversationTable.conversationType, "gathering"),
                    isNotNull(latestSnapshot.conversationViewSnapshotId),
                ),
            ),
        );
}

export function projectActivityCounts({
    db,
    projectIds,
}: {
    db: ReplicaDatabase;
    projectIds: number[];
}) {
    const published = buildConversationDisplayCountsQuery({
        db,
        scope: { projectIds },
    }).as("published");
    const gathering = gatheringDisplayCountsQuery({
        reader: db,
        scope: eq(conversationTable.projectId, anyIdIn(projectIds)),
        userId: undefined,
    }).as("gathering");
    return db
        .select({
            id: published.conversationId,
            participants: published.participantCount,
            votes: published.voteCount,
            opinions: published.opinionCount,
        })
        .from(published)
        .unionAll(
            db
                .select({
                    id: gathering.conversationId,
                    participants: gathering.participantCount,
                    votes: sql<number>`0`.as("display_vote_count"),
                    opinions: sql<number>`0`.as("display_opinion_count"),
                })
                .from(gathering),
        );
}

export function publicProjectParticipation(db: ReplicaDatabase) {
    const published = buildConversationDisplayCountsQuery({
        db,
        scope: "directory",
    }).as("published_counts");
    const gathering = gatheringDisplayCountsQuery({
        reader: db,
        scope: and(
            projectListedForDiscovery(),
            discoverableProjectConversation(db),
        ),
        userId: undefined,
    }).as("gathering_counts");
    const activities = db
        .select({
            projectId: published.projectId,
            participantCount: published.participantCount,
        })
        .from(published)
        .unionAll(
            db
                .select({
                    projectId: gathering.projectId,
                    participantCount: gathering.participantCount,
                })
                .from(gathering),
        )
        .as("activity_counts");
    return db
        .select({
            projectId: activities.projectId,
            participationCount: sum(activities.participantCount)
                .mapWith(Number)
                .as("participation_count"),
        })
        .from(activities)
        .groupBy(activities.projectId)
        .as("project_participation");
}

const displayCountBatchSize = 1_000;

export async function fetchConversationDisplayCountsByConversationId({
    db,
    conversationIds,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationIds: number[];
    userId?: string;
}): Promise<Map<number, ConversationDisplayCounts>> {
    const uniqueConversationIds = Array.from(new Set(conversationIds));
    const countsByConversationId = new Map<number, ConversationDisplayCounts>();
    for (
        let offset = 0;
        offset < uniqueConversationIds.length;
        offset += displayCountBatchSize
    ) {
        const batch = await readDisplayCountBatch({
            db,
            conversationIds: uniqueConversationIds.slice(
                offset,
                offset + displayCountBatchSize,
            ),
            userId,
        });
        for (const counts of batch) {
            countsByConversationId.set(counts.conversationId, counts);
        }
    }
    return countsByConversationId;
}

async function readDisplayCountBatch({
    db,
    conversationIds,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationIds: number[];
    userId: string | undefined;
}): Promise<ConversationDisplayCounts[]> {
    const rows = await buildConversationDisplayCountsQuery({
        db: getReplicaDatabase(db),
        scope: { conversationIds },
    });

    const gatheringCounts = await fetchGatheringDisplayCounts({
        db,
        conversationIds: rows
            .filter((row) => row.conversationType === "gathering")
            .map((row) => row.conversationId),
        userId,
    });
    return rows.map((row) => {
        const {
            projectId: _projectId,
            qvGeneration,
            qvCalculationStatus,
            conversationType,
            comparisonCloseId,
            servedResultRevision,
            closedFinalizedAt,
            ...counts
        } = row;
        const gathering =
            conversationType === "gathering"
                ? gatheringCounts.get(row.conversationId)
                : undefined;
        return {
            ...counts,
            isClosingFinalized: closedFinalizedAt !== null,
            conversationViewSnapshotId:
                row.conversationViewSnapshotId ?? undefined,
            ...(gathering === undefined
                ? {}
                : {
                      gatheringResponseCount: gathering.responseCount,
                      participantCount: gathering.participantCount,
                      totalParticipantCount: gathering.participantCount,
                  }),
            rankingStatsSnapshotId: row.rankingStatsSnapshotId ?? undefined,
            comparisonCloseSelectionVersion:
                comparisonCloseId === null
                    ? undefined
                    : {
                          closeId: comparisonCloseId,
                          selectionRevision: servedResultRevision ?? 0,
                      },
            qvStatsRevision: row.qvStatsRevision ?? undefined,
            qvLifecycle:
                qvGeneration === null
                    ? undefined
                    : {
                          generation: qvGeneration,
                          calculationStatus: qvCalculationStatus ?? undefined,
                      },
        };
    });
}
