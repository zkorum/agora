import {
    and,
    asc,
    eq,
    exists,
    inArray,
    isNotNull,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import { log } from "@/app.js";
import { activeComparisonConversationIds } from "@/shared-backend/accountContributions.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { scheduleQvStatsRefresh } from "@/shared-backend/qvStatsRefresh.js";
import {
    comparisonAnalysisCloseTable,
    conversationAnalysisCloseTable,
    conversationParticipantTable,
    conversationTable,
    rankingConversationConfigTable,
} from "@/shared-backend/schema.js";
import { currentAnalysisCloseCondition } from "./closedAnalysisQueries.js";
import { refreshClosedQvLiveInputs } from "./qvLifecycle.js";
import {
    wakeRankingStatsRefreshes,
    type RankingRefreshTarget,
} from "./comparisonQueue.js";
import {
    enqueueConversationForMathWork,
    type AnalysisSchedule,
} from "@/shared-backend/analysisScheduler.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { queueProjectSurveyUpdatedEvents } from "./realtimeEventOutbox.js";

export interface ProjectSurveyRefreshes {
    mapping: AnalysisSchedule[];
    comparisons: RankingRefreshTarget[];
}

export async function wakeProjectSurveyAnalysis({
    valkey,
    refreshes,
}: {
    valkey: Valkey | undefined;
    refreshes: ProjectSurveyRefreshes | undefined;
}) {
    if (!refreshes || !valkey) return;
    for (const schedule of refreshes.mapping)
        enqueueConversationForMathWork({ valkey, schedule, log });
    await wakeRankingStatsRefreshes({ valkey, targets: refreshes.comparisons });
}

interface ProjectSurveyChange {
    db: PostgresTransaction;
    projectId: number;
    userId?: string;
    writeInOnly?: boolean;
}

export async function invalidateProjectComparisonInputs(
    change:
        | (ProjectSurveyChange & { conversationId?: number })
        | { db: PostgresTransaction; projectIds: number[]; userId: string },
): Promise<RankingRefreshTarget[]> {
    const { db, userId } = change;
    const projectIds =
        "projectIds" in change ? change.projectIds : [change.projectId];
    const conversationId =
        "conversationId" in change ? change.conversationId : undefined;
    const activity = conversationTable;
    const config = rankingConversationConfigTable;
    const comparisons = await db
        .select({ id: activity.id })
        .from(activity)
        .where(
            and(
                inArray(activity.projectId, projectIds),
                conversationId === undefined
                    ? undefined
                    : eq(activity.id, conversationId),
                eq(activity.prioritizationType, "comparisons"),
                isNotNull(activity.currentContentId),
                isNull(activity.deletedAt),
                eq(activity.isImporting, false),
                userId === undefined
                    ? undefined
                    : inArray(
                          activity.id,
                          activeComparisonConversationIds({ db, userId }),
                      ),
            ),
        )
        .orderBy(activity.id)
        .for("no key update");
    if (comparisons.length === 0) return [];

    // Fence in-flight scores and leave durable work for reconciliation. The
    // ranking trigger retargets pending closes, never finalized Closing inputs.
    const next = sql`${config.scoringInputRevision} + 1`;
    const close = conversationAnalysisCloseTable;
    const native = comparisonAnalysisCloseTable;
    return await db
        .update(config)
        .set({
            scoringInputRevision: next,
            scoringInvalidationRevision: next,
            updatedAt: sql`now()`,
        })
        .from(activity)
        .where(
            and(
                eq(config.id, activity.rankingConfigId),
                inArray(
                    activity.id,
                    comparisons.map((row) => row.id),
                ),
                // Legacy finalized activities have no independent Live result.
                or(
                    isNull(activity.closedFinalizedAt),
                    exists(
                        db
                            .select({ id: close.id })
                            .from(close)
                            .innerJoin(native, eq(native.closeId, close.id))
                            .where(currentAnalysisCloseCondition()),
                    ),
                ),
            ),
        )
        .returning({
            conversationId: activity.id,
            conversationSlugId: activity.slugId,
        });
}

export async function lockProjectSurveyActivities(change: ProjectSurveyChange) {
    const { db, projectId, userId } = change;
    const activities = await db
        .select({
            id: conversationTable.id,
            type: conversationTable.conversationType,
            prioritizationType: conversationTable.prioritizationType,
        })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                or(
                    eq(conversationTable.conversationType, "polis"),
                    change.writeInOnly
                        ? undefined
                        : eq(conversationTable.prioritizationType, "qv"),
                ),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                userId === undefined
                    ? undefined
                    : exists(
                          db
                              .select({ id: conversationParticipantTable.id })
                              .from(conversationParticipantTable)
                              .where(
                                  and(
                                      eq(
                                          conversationParticipantTable.conversationId,
                                          conversationTable.id,
                                      ),
                                      eq(
                                          conversationParticipantTable.userId,
                                          userId,
                                      ),
                                  ),
                              ),
                      ),
            ),
        )
        .orderBy(asc(conversationTable.id))
        .for("no key update");
    return { change, activities };
}

export async function refreshProjectSurveyAnalysis({
    change,
    activities,
}: Awaited<
    ReturnType<typeof lockProjectSurveyActivities>
>): Promise<ProjectSurveyRefreshes> {
    const { db } = change;
    const qvIds = [];
    const mapping = [];
    for (const activity of activities) {
        if (activity.type === "polis") {
            const schedule = await scheduleConversationAnalysisRefresh({
                db,
                conversationId: activity.id,
                log,
                queueStrategy: "caller_will_enqueue",
            });
            if (schedule) mapping.push(schedule);
        } else if (activity.prioritizationType === "qv") {
            qvIds.push(activity.id);
        }
    }
    if (qvIds.length > 0) {
        await scheduleQvStatsRefresh({ db, conversationIds: qvIds });
        await refreshClosedQvLiveInputs({ db, conversationIds: qvIds });
    }
    if (change.userId !== undefined && !change.writeInOnly)
        await queueProjectSurveyUpdatedEvents(change);
    return {
        mapping,
        comparisons: change.writeInOnly
            ? []
            : await invalidateProjectComparisonInputs(change),
    };
}
