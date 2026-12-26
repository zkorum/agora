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
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    comparisonAnalysisCloseTable,
    conversationTable,
    conversationAnalysisCloseTable,
    rankingConversationStatsSnapshotTable,
} from "@/shared-backend/schema.js";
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

export function servedComparisonStatsSnapshot(db: ReplicaDatabase) {
    const snapshot = rankingConversationStatsSnapshotTable;
    const conversation = conversationTable;
    const close = comparisonAnalysisCloseTable;
    return db
        .select()
        .from(snapshot)
        .where(
            and(
                eq(conversation.prioritizationType, "comparisons"),
                eq(snapshot.conversationId, conversation.id),
                isNull(snapshot.deletedAt),
                or(
                    eq(snapshot.id, close.closingStatsSnapshotId),
                    and(
                        isNull(close.closeId),
                        isNull(snapshot.derivedFromCloseId),
                        or(
                            eq(conversation.isClosed, false),
                            and(
                                isNotNull(conversation.closedFinalizedAt),
                                eq(
                                    snapshot.scoringInputRevision,
                                    conversation.closingTargetRevision,
                                ),
                            ),
                        ),
                    ),
                ),
            ),
        )
        .orderBy(desc(snapshot.createdAt), desc(snapshot.id))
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
