import {
    and,
    eq,
    exists,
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
    gatheringStatsTable,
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

export async function gatheringParticipantCount({
    reader,
    conversationId,
}: {
    reader: ReplicaDatabase;
    conversationId: number;
}) {
    const stats = await reader
        .select({ count: gatheringStatsTable.participantCount })
        .from(gatheringStatsTable)
        .where(eq(gatheringStatsTable.conversationId, conversationId));
    return stats.at(0)?.count ?? 0;
}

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
                responseCount: row.participantCount,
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
    const canSeeAll = or(
        eq(gatheringConfigTable.responseVisibility, "everyone"),
        gatheringProjectCapabilityCondition({
            db: reader,
            userId,
            projectId: conversationTable.projectId,
            capabilities: ["conversation_edit", "conversation_moderate"],
        }),
    );
    const hasOwn =
        userId === undefined
            ? sql`false`
            : exists(
                  reader
                      .select({ id: gatheringResponseTable.id })
                      .from(gatheringResponseTable)
                      .where(
                          and(
                              eq(
                                  gatheringResponseTable.conversationId,
                                  conversationTable.id,
                              ),
                              gatheringOwnResponseCondition(userId),
                              gatheringResponseEligibility(reader),
                              isNull(gatheringResponseTable.moderation),
                          ),
                      ),
              );
    return reader
        .select({
            conversationId: conversationTable.id,
            projectId: conversationTable.projectId,
            participantCount: sql<number>`case when ${canSeeAll}
                then coalesce(${gatheringStatsTable.participantCount}, 0)
                when ${hasOwn} then 1 else 0 end`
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
            gatheringStatsTable,
            eq(gatheringStatsTable.conversationId, conversationTable.id),
        )
        .where(
            and(
                scope,
                eq(conversationTable.conversationType, "gathering"),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                eq(conversationTable.isImporting, false),
            ),
        );
}
