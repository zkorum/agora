import {
    and,
    desc,
    eq,
    getColumns,
    isNotNull,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import type {
    PostgresTransaction,
    ReplicaDatabase,
} from "@/shared-backend/db.js";
import {
    comparisonAnalysisCloseTable,
    conversationTable,
    conversationAnalysisCloseTable,
    rankingConversationStatsSnapshotTable,
    realtimeEventOutboxTable,
} from "@/shared-backend/schema.js";
import type { SSEEventDataByType } from "@/shared/types/dto.js";
import {
    currentAnalysisCloseCondition,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import { analysisCheckpointSlugId } from "./analysisCheckpointSlugId.js";

export function comparisonSurveyFrame({
    conversationSlugId,
    snapshotId,
}: {
    conversationSlugId: string;
    snapshotId: number;
}) {
    return analysisCheckpointSlugId({
        method: "comparison",
        conversationSlugId,
        snapshotId,
    });
}

/** Correlated with the outer conversation and its current comparison close. */
export function servedComparisonStatsSnapshot(db: ReplicaDatabase) {
    const s = rankingConversationStatsSnapshotTable;
    const c = conversationTable;
    const close = comparisonAnalysisCloseTable;
    return db
        .select()
        .from(s)
        .where(
            and(
                eq(c.prioritizationType, "comparisons"),
                eq(s.conversationId, c.id),
                isNull(s.deletedAt),
                or(
                    eq(s.id, close.servedStatsSnapshotId),
                    and(
                        isNull(close.closeId),
                        isNull(s.derivedFromCloseId),
                        or(
                            eq(c.isClosed, false),
                            and(
                                isNotNull(c.closedFinalizedAt),
                                eq(
                                    s.scoringInputRevision,
                                    c.closingTargetRevision,
                                ),
                            ),
                        ),
                    ),
                ),
            ),
        )
        .orderBy(desc(s.createdAt), desc(s.id))
        .limit(1)
        .as("served_comparison");
}

export async function readServedComparisonSnapshot({
    db,
    conversationId,
}: {
    db: ReplicaDatabase;
    conversationId: number;
}) {
    const snapshot = servedComparisonStatsSnapshot(db);
    const rows = await db
        .select(getColumns(snapshot))
        .from(conversationTable)
        .leftJoin(
            conversationAnalysisCloseTable,
            currentAnalysisCloseCondition(),
        )
        .leftJoin(
            comparisonAnalysisCloseTable,
            eq(
                comparisonAnalysisCloseTable.closeId,
                conversationAnalysisCloseTable.id,
            ),
        )
        .innerJoinLateral(snapshot, sql`true`)
        .where(
            and(
                eq(conversationTable.id, conversationId),
                readableAnalysisConversationCondition(db),
            ),
        );
    return rows.at(0);
}

export function comparisonCounters(
    snapshot: typeof rankingConversationStatsSnapshotTable.$inferSelect,
) {
    return {
        opinionCount: snapshot.itemCount,
        totalOpinionCount: snapshot.totalItemCount,
        voteCount: snapshot.voteCount,
        totalVoteCount: snapshot.totalVoteCount,
        participantCount: snapshot.participantCount,
        totalParticipantCount: snapshot.totalParticipantCount,
        moderatedOpinionCount: 0,
        hiddenOpinionCount: 0,
        isClosed: snapshot.isClosed,
    } as const;
}

export async function queueComparisonSelectionChanged({
    db,
    conversationSlugId,
    snapshot,
    version,
}: {
    db: PostgresTransaction;
    conversationSlugId: string;
    snapshot: typeof rankingConversationStatsSnapshotTable.$inferSelect;
    version: NonNullable<
        SSEEventDataByType["conversation_ranking_stats_updated"]["comparisonCloseSelectionVersion"]
    >;
}): Promise<void> {
    const payload: SSEEventDataByType["conversation_ranking_stats_updated"] = {
        conversationSlugId,
        rankingStatsSnapshotId: snapshot.id,
        checkpointChanged: false,
        closedSelectionChanged: true,
        comparisonCloseSelectionVersion: version,
        ...comparisonCounters(snapshot),
        isClosed: true,
        timestamp: Date.now(),
    };
    await db.insert(realtimeEventOutboxTable).values({
        eventType: "conversation_ranking_stats_updated",
        payload,
    });
}
