import { and, asc, eq, exists, inArray, isNotNull, isNull } from "drizzle-orm";
import { log } from "@/app.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { scheduleQvStatsRefresh } from "@/shared-backend/qvStatsRefresh.js";
import {
    conversationParticipantTable,
    conversationTable,
} from "@/shared-backend/schema.js";
import { refreshClosedQvLiveInputs } from "./qvLifecycle.js";

export async function refreshProjectSurveyAnalysis({
    db,
    projectId,
    userId,
}: {
    db: PostgresTransaction;
    projectId: number;
    userId?: string;
}): Promise<void> {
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
                inArray(conversationTable.conversationType, [
                    "polis",
                    "prioritizing",
                ]),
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
        .orderBy(asc(conversationTable.id));
    const qvIds = [];
    for (const activity of activities) {
        if (activity.type === "polis") {
            await scheduleConversationAnalysisRefresh({
                db,
                conversationId: activity.id,
                log,
            });
        } else if (activity.prioritizationType === "qv") {
            qvIds.push(activity.id);
        }
    }
    if (qvIds.length > 0) {
        await scheduleQvStatsRefresh({ db, conversationIds: qvIds });
        await refreshClosedQvLiveInputs({ db, conversationIds: qvIds });
    }
}
