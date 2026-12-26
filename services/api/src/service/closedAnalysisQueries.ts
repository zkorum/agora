import {
    and,
    desc,
    eq,
    exists,
    isNotNull,
    isNull,
    type SQLWrapper,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import {
    analysisWorkStateTable,
    conversationAnalysisCloseTable,
    conversationTable,
    conversationViewSnapshotCheckpointReasonTable,
    conversationViewSnapshotTable,
    polisAnalysisCloseGenerationTable,
    polisAnalysisCloseTable,
    projectTable,
} from "@/shared-backend/schema.js";

function activeAnalysisConversationCondition() {
    return and(
        eq(conversationTable.isImporting, false),
        isNotNull(conversationTable.currentContentId),
        isNull(conversationTable.deletedAt),
    );
}

export function readableAnalysisConversationCondition(db: ReplicaDatabase) {
    return and(
        activeAnalysisConversationCondition(),
        exists(
            db
                .select({ id: projectTable.id })
                .from(projectTable)
                .where(
                    and(
                        eq(projectTable.id, conversationTable.projectId),
                        isNull(projectTable.deletedAt),
                    ),
                ),
        ),
    );
}

export function currentAnalysisCloseCondition() {
    const close = conversationAnalysisCloseTable;
    const conversation = conversationTable;
    return and(
        eq(close.conversationId, conversation.id),
        eq(close.closeEpoch, conversation.voteBufferEpoch),
        eq(close.sourceRevision, conversation.closingTargetRevision),
        eq(close.finalizedAt, conversation.closedFinalizedAt),
        eq(conversation.isClosed, true),
        eq(conversation.voteBufferDrained, true),
        activeAnalysisConversationCondition(),
    );
}

export function getClosingResultStatus({
    target,
    published,
    failed,
}: {
    target: number;
    published: number | null;
    failed: boolean;
}): z.infer<typeof Dto.closingResultStatus> {
    if ((published ?? 0) >= target) return "ready";
    return failed ? "failed" : "pending";
}

export function polisCheckpointReplacement(db: ReplicaDatabase) {
    const reason = conversationViewSnapshotCheckpointReasonTable;
    const close = polisAnalysisCloseTable;
    const generation = polisAnalysisCloseGenerationTable;
    const view = conversationViewSnapshotTable;
    return db
        .select({ viewId: view.id })
        .from(close)
        .innerJoin(generation, eq(generation.closeId, close.closeId))
        .innerJoin(
            view,
            and(
                eq(view.conversationId, generation.conversationId),
                eq(view.opinionGroupSpecId, close.opinionGroupSpecId),
                eq(view.closeReplacementGeneration, generation.dataGeneration),
            ),
        )
        .where(
            and(
                eq(
                    close.originalViewSnapshotId,
                    reason.conversationViewSnapshotId,
                ),
                eq(close.conversationId, reason.conversationId),
                isNotNull(generation.publishedAt),
            ),
        )
        .orderBy(desc(generation.dataGeneration))
        .limit(1)
        .as("latest_checkpoint_closing_view");
}

export function hasFailedClosingAnalysis({
    db,
    conversationId,
    revision,
}: {
    db: PostgresJsDatabase;
    conversationId: number | SQLWrapper;
    revision: number | SQLWrapper;
}) {
    const work = analysisWorkStateTable;
    return exists(
        db
            .select({ id: work.id })
            .from(work)
            .where(
                and(
                    eq(work.conversationId, conversationId),
                    eq(work.usesClosingInputs, true),
                    eq(work.nonRetryableGeneration, revision),
                    isNull(work.runningDataGeneration),
                ),
            ),
    );
}
