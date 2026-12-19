import {
    and,
    count,
    eq,
    inArray,
    isNotNull,
    isNull,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    gatheringConfigTable,
    gatheringResponseTable,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    gatheringOwnResponseCondition,
    gatheringProjectCapabilityCondition,
    gatheringResponseEligibility,
} from "./gatheringEligibility.js";

interface GatheringDisplayCounts {
    responseCount: number;
    participantCount: number;
}

/** Parent visibility, project authorization and response counts share one primary snapshot. */
export async function fetchGatheringDisplayCounts({
    db,
    conversationIds,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationIds: number[];
    userId: string | undefined;
}): Promise<Map<number, GatheringDisplayCounts>> {
    if (conversationIds.length === 0) return new Map();
    const rows = await gatheringDisplayCountsQuery({
        reader: getPrimaryDatabase(db),
        scope: inArray(conversationTable.id, conversationIds),
        userId,
    });
    return new Map(
        rows.map((row) => [
            row.conversationId,
            {
                responseCount: row.responseCount,
                participantCount: row.participantCount,
            },
        ]),
    );
}

export function gatheringDisplayCountsQuery({
    reader,
    scope,
    userId,
}: {
    reader: ReplicaDatabase;
    scope: SQL | undefined;
    userId: string | undefined;
}) {
    return reader
        .select({
            conversationId: conversationTable.id,
            projectId: conversationTable.projectId,
            responseCount: count(gatheringResponseTable.id),
            // PostgreSQL's filtered count distinguishes real participants from seeds and empty LEFT JOINs.
            participantCount:
                sql<number>`count(*) filter (where ${eq(gatheringResponseTable.isSeed, false)})`
                    .mapWith(Number)
                    .as("participant_count"),
        })
        .from(conversationTable)
        .innerJoin(
            gatheringConfigTable,
            eq(gatheringConfigTable.id, conversationTable.gatheringConfigId),
        )
        .innerJoin(
            projectTable,
            and(
                eq(projectTable.id, conversationTable.projectId),
                isNull(projectTable.deletedAt),
            ),
        )
        .leftJoin(
            gatheringResponseTable,
            and(
                eq(gatheringResponseTable.configId, gatheringConfigTable.id),
                eq(gatheringResponseTable.conversationId, conversationTable.id),
                gatheringResponseEligibility(reader),
                isNull(gatheringResponseTable.moderation),
                or(
                    eq(gatheringConfigTable.responseVisibility, "everyone"),
                    gatheringOwnResponseCondition(userId),
                    gatheringProjectCapabilityCondition({
                        db: reader,
                        userId,
                        projectId: conversationTable.projectId,
                        capabilities: [
                            "conversation_edit",
                            "conversation_moderate",
                        ],
                    }),
                ),
            ),
        )
        .where(
            and(
                scope,
                eq(conversationTable.conversationType, "gathering"),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                eq(conversationTable.isImporting, false),
            ),
        )
        .groupBy(conversationTable.id);
}
