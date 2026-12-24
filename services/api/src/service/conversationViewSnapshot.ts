import { asc, and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    conversationViewSnapshotCheckpointReasonTable,
    polisConversationConfigTable,
    conversationViewSnapshotTable,
    opinionGroupSpecTable,
} from "@/shared-backend/schema.js";
import { calculateConversationCounters } from "@/shared-backend/conversationCounters.js";
import type { FetchAnalysisCheckpointsResponse } from "@/shared/types/dto.js";
import {
    polisCheckpointReplacement,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import { snapshotCountFields } from "./conversationDisplayCounts.js";
import { queueConversationCommentStatsUpdatedEvents } from "./realtimeEventOutbox.js";

export async function fetchAnalysisCheckpointsByConversationSlugId({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<FetchAnalysisCheckpointsResponse> {
    const primary = getPrimaryDatabase(db);
    const replacement = polisCheckpointReplacement(primary);
    const result = alias(conversationViewSnapshotTable, "checkpoint_result");
    const rows = await primary
        .select({
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            createdAt: conversationViewSnapshotTable.createdAt,
            activatedAt: conversationViewSnapshotTable.activatedAt,
            opinionCount: result.opinionCount,
            voteCount: result.voteCount,
            participantCount: result.participantCount,
            totalOpinionCount: result.totalOpinionCount,
            totalVoteCount: result.totalVoteCount,
            totalParticipantCount: result.totalParticipantCount,
            moderatedOpinionCount: result.moderatedOpinionCount,
            hiddenOpinionCount: result.hiddenOpinionCount,
            isClosed: conversationViewSnapshotTable.isClosed,
            reason: conversationViewSnapshotCheckpointReasonTable.reason,
            groupCount:
                conversationViewSnapshotCheckpointReasonTable.groupCount,
            previousGroupCount:
                conversationViewSnapshotCheckpointReasonTable.previousGroupCount,
            reasonParticipantCount:
                conversationViewSnapshotCheckpointReasonTable.participantCount,
            participantMilestone:
                conversationViewSnapshotCheckpointReasonTable.participantMilestone,
            reasonVoteCount:
                conversationViewSnapshotCheckpointReasonTable.voteCount,
            voteMilestone:
                conversationViewSnapshotCheckpointReasonTable.voteMilestone,
        })
        .from(conversationViewSnapshotCheckpointReasonTable)
        .innerJoin(
            conversationViewSnapshotTable,
            eq(
                conversationViewSnapshotTable.id,
                conversationViewSnapshotCheckpointReasonTable.conversationViewSnapshotId,
            ),
        )
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationViewSnapshotTable.conversationId,
            ),
        )
        .leftJoinLateral(replacement, sql`true`)
        .innerJoin(
            result,
            eq(
                result.id,
                sql<number>`coalesce(${replacement.viewId}, ${conversationViewSnapshotTable.id})`,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(primary),
                isNotNull(conversationViewSnapshotTable.activatedAt),
            ),
        )
        .orderBy(
            asc(conversationViewSnapshotTable.createdAt),
            asc(conversationViewSnapshotTable.id),
            asc(conversationViewSnapshotCheckpointReasonTable.id),
        );

    const checkpointsById = new Map<
        number,
        FetchAnalysisCheckpointsResponse[number]
    >();
    for (const row of rows) {
        if (row.activatedAt === null) {
            continue;
        }

        const checkpoint = checkpointsById.get(
            row.conversationViewSnapshotId,
        ) ?? {
            conversationViewSnapshotId: row.conversationViewSnapshotId,
            createdAt: row.createdAt,
            activatedAt: row.activatedAt,
            opinionCount: row.opinionCount,
            voteCount: row.voteCount,
            participantCount: row.participantCount,
            totalOpinionCount: row.totalOpinionCount,
            totalVoteCount: row.totalVoteCount,
            totalParticipantCount: row.totalParticipantCount,
            moderatedOpinionCount: row.moderatedOpinionCount,
            hiddenOpinionCount: row.hiddenOpinionCount,
            isClosed: row.isClosed,
            reasons: [],
        };

        checkpoint.reasons.push({
            reason: row.reason,
            groupCount: row.groupCount,
            previousGroupCount: row.previousGroupCount,
            participantCount: row.reasonParticipantCount,
            participantMilestone: row.participantMilestone,
            voteCount: row.reasonVoteCount,
            voteMilestone: row.voteMilestone,
        });
        checkpointsById.set(row.conversationViewSnapshotId, checkpoint);
    }

    return Array.from(checkpointsById.values());
}

function getCurrentOpinionGroupSpecIds(
    specRows: {
        id: number;
        key: string;
    }[],
): number[] {
    const seenKeys = new Set<string>();
    const specIds: number[] = [];

    for (const row of specRows) {
        if (seenKeys.has(row.key)) {
            continue;
        }
        seenKeys.add(row.key);
        specIds.push(row.id);
    }

    return specIds;
}

export async function createConversationViewSnapshotsFromCurrentState({
    db,
    conversationId,
    viewReason,
    emitCommentStatsRealtimeEvent = false,
    changedOpinionIds = [],
}: {
    conversationId: number;
    viewReason: "conversation_content_updated" | "survey_refreshed";
    changedOpinionIds?: number[];
} & (
    | { db: PostgresTransaction; emitCommentStatsRealtimeEvent: boolean }
    | { db: PostgresJsDatabase; emitCommentStatsRealtimeEvent?: false }
)): Promise<number> {
    const conversationRows = await db
        .select({
            conversationSlugId: conversationTable.slugId,
            currentContentId: conversationTable.currentContentId,
            isClosed: conversationTable.isClosed,
            preferredOpinionGroupCount:
                polisConversationConfigTable.preferredOpinionGroupCount,
        })
        .from(conversationTable)
        .leftJoin(
            polisConversationConfigTable,
            eq(
                polisConversationConfigTable.id,
                conversationTable.polisConfigId,
            ),
        )
        .where(eq(conversationTable.id, conversationId))
        .for("no key update", { of: conversationTable })
        .limit(1);

    if (conversationRows.length === 0) {
        throw new Error(
            `Cannot create conversation view snapshot for missing conversation ${String(conversationId)}`,
        );
    }

    const conversation = conversationRows[0];
    if (conversation.isClosed) return 0;
    const specRows = await db
        .select({
            id: opinionGroupSpecTable.id,
            key: opinionGroupSpecTable.key,
        })
        .from(opinionGroupSpecTable)
        .orderBy(
            opinionGroupSpecTable.key,
            desc(opinionGroupSpecTable.version),
        );
    const currentOpinionGroupSpecIds = getCurrentOpinionGroupSpecIds(specRows);
    if (currentOpinionGroupSpecIds.length === 0) {
        return 0;
    }
    const view = conversationViewSnapshotTable;
    const publishedAnalysis = await db
        .select({ id: view.id })
        .from(view)
        .where(
            and(
                eq(view.conversationId, conversationId),
                isNotNull(view.activatedAt),
                isNotNull(view.analysisSnapshotId),
            ),
        )
        .limit(1);
    if (publishedAnalysis.length) return 0;

    const counters = await calculateConversationCounters({
        db,
        conversationId,
    });

    const activatedAt = new Date();
    const insert = db.insert(conversationViewSnapshotTable).values(
        currentOpinionGroupSpecIds.map((opinionGroupSpecId) => ({
            conversationId,
            opinionGroupSpecId,
            conversationContentId: conversation.currentContentId,
            viewReason,
            preferredOpinionGroupCount: conversation.preferredOpinionGroupCount,
            isClosed: conversation.isClosed,
            ...counters,
            activatedAt,
        })),
    );

    if (emitCommentStatsRealtimeEvent) {
        const insertedRows = await insert.returning({
            ...snapshotCountFields,
            activatedAt: view.activatedAt,
        });
        await queueConversationCommentStatsUpdatedEvents({
            db,
            rows: insertedRows.flatMap(({ activatedAt, ...counts }) => {
                if (activatedAt === null) return [];
                return {
                    ...counts,
                    conversationSlugId: conversation.conversationSlugId,
                    isClosed: conversation.isClosed,
                };
            }),
            changedOpinionIds,
        });
    } else {
        await insert;
    }

    return currentOpinionGroupSpecIds.length;
}
