import { and, eq, inArray, isNull, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { scheduleQvStatsRefresh } from "@/shared-backend/qvStatsRefresh.js";
import { softDeleteSurveyResponseAnswers } from "./surveyAnswerOptions.js";
import {
    comparisonAnswerTable as answer,
    comparisonResponseTable as comparison,
    comparisonUserEntityScoreTable as score,
    conversationParticipantTable as participant,
    conversationTable as activity,
    surveyAnswerTable as surveyAnswer,
    surveyExportAnswerTable as exportLink,
    surveyResponseTable as survey,
} from "@/shared-backend/schema.js";

export async function reconcilePrivateResponses({
    db,
    guestUserId,
    verifiedUserId,
    now,
}: {
    db: PostgresTransaction;
    guestUserId: string;
    verifiedUserId: string;
    now: Date;
}) {
    const targetSurvey = alias(survey, "target_survey");
    const surveys = await db
        .select({
            id: survey.id,
            projectId: survey.projectId,
            to: targetSurvey.id,
            targetWithdrawnAt: targetSurvey.withdrawnAt,
            completedAt: survey.completedAt,
        })
        .from(survey)
        .leftJoin(
            targetSurvey,
            and(
                or(
                    eq(targetSurvey.conversationId, survey.conversationId),
                    eq(targetSurvey.projectId, survey.projectId),
                ),
                eq(targetSurvey.participantId, verifiedUserId),
            ),
        )
        .where(
            and(
                eq(survey.participantId, guestUserId),
                or(isNull(survey.withdrawnAt), isNull(targetSurvey.id)),
            ),
        );
    const transferable = surveys.filter(
        (row) => row.to === null || row.targetWithdrawnAt !== null,
    );
    if (transferable.length) {
        await db
            .update(exportLink)
            .set({
                responseId: null,
                answerId: null,
                optionSelectionId: null,
                writeInVersion: null,
            })
            .where(
                inArray(
                    exportLink.responseId,
                    transferable.map((row) => row.id),
                ),
            );
    }
    const moved = transferable.filter((row) => row.to === null);
    if (moved.length) {
        await db
            .update(survey)
            .set({ participantId: verifiedUserId, updatedAt: now })
            .where(
                inArray(
                    survey.id,
                    moved.map((row) => row.id),
                ),
            );
    }
    for (const row of transferable) {
        if (row.to === null) continue;
        await softDeleteSurveyResponseAnswers({
            db,
            surveyResponseId: row.to,
            now,
        });
        await db
            .update(surveyAnswer)
            .set({ surveyResponseId: row.to })
            .where(
                and(
                    eq(surveyAnswer.surveyResponseId, row.id),
                    isNull(surveyAnswer.deletedAt),
                ),
            );
        await db
            .update(survey)
            .set({
                completedAt: row.completedAt,
                withdrawnAt: null,
                updatedAt: now,
            })
            .where(eq(survey.id, row.to));
        await db
            .update(survey)
            .set({ completedAt: null, withdrawnAt: now, updatedAt: now })
            .where(eq(survey.id, row.id));
    }
    const target = alias(comparison, "target_session");
    const verifiedSession = and(
        eq(target.conversationId, comparison.conversationId),
        eq(target.participantId, verifiedUserId),
    );
    const sessions = await db
        .select({ id: comparison.id })
        .from(comparison)
        .innerJoin(target, verifiedSession)
        .where(
            and(
                eq(comparison.participantId, guestUserId),
                sql`jsonb_array_length(${comparison.comparisons}) > 0`,
                sql`jsonb_array_length(${target.comparisons}) = 0`,
                eq(target.isComplete, false),
                notExists(
                    db
                        .select({ id: answer.id })
                        .from(answer)
                        .where(
                            and(
                                eq(answer.comparisonResponseId, target.id),
                                isNull(answer.deletedAt),
                            ),
                        ),
                ),
            ),
        );
    for (let offset = 0; offset < sessions.length; offset += 500) {
        const ids = sessions.slice(offset, offset + 500).map(({ id }) => id);
        const liveScores = and(
            inArray(score.comparisonResponseId, ids),
            isNull(score.deletedAt),
        );
        const excluded = alias(score, "excluded");
        await db
            .insert(score)
            .select(
                db
                    .select({
                        comparisonResponseId: target.id,
                        entitySlugId: score.entitySlugId,
                        score: score.score,
                        displayScore: score.displayScore,
                        uncertaintyLeft: score.uncertaintyLeft,
                        uncertaintyRight: score.uncertaintyRight,
                        deletedAt: score.deletedAt,
                    })
                    .from(score)
                    .innerJoin(
                        comparison,
                        eq(comparison.id, score.comparisonResponseId),
                    )
                    .innerJoin(target, verifiedSession)
                    .where(liveScores),
            )
            .onConflictDoUpdate({
                target: [score.comparisonResponseId, score.entitySlugId],
                set: {
                    deletedAt: null,
                    score: excluded.score,
                    displayScore: excluded.displayScore,
                    uncertaintyLeft: excluded.uncertaintyLeft,
                    uncertaintyRight: excluded.uncertaintyRight,
                },
            });
        await db.update(score).set({ deletedAt: now }).where(liveScores);
        await db
            .update(answer)
            .set({ comparisonResponseId: target.id })
            .from(comparison)
            .innerJoin(target, verifiedSession)
            .where(
                and(
                    inArray(comparison.id, ids),
                    eq(answer.comparisonResponseId, comparison.id),
                    isNull(answer.deletedAt),
                ),
            );
        const source = alias(comparison, "guest_session");
        await db
            .update(comparison)
            .set({
                comparisons: source.comparisons,
                ranking: source.ranking,
                isComplete: source.isComplete,
                updatedAt: now,
            })
            .from(source)
            .where(
                and(
                    inArray(source.id, ids),
                    eq(source.conversationId, comparison.conversationId),
                    eq(comparison.participantId, verifiedUserId),
                ),
            );
        await db
            .update(comparison)
            .set({
                comparisons: [],
                ranking: null,
                isComplete: false,
                updatedAt: now,
            })
            .where(inArray(comparison.id, ids));
    }
    const projectIds = transferable.flatMap((row) =>
        row.projectId === null ? [] : [row.projectId],
    );
    if (!projectIds.length) return [];
    const qv = await db
        .select({ id: activity.id })
        .from(activity)
        .innerJoin(participant, eq(participant.conversationId, activity.id))
        .where(
            and(
                inArray(activity.projectId, projectIds),
                eq(activity.prioritizationType, "qv"),
                eq(participant.userId, verifiedUserId),
            ),
        );
    const conversationIds = qv.map((row) => row.id);
    await scheduleQvStatsRefresh({ db, conversationIds });
    return conversationIds;
}
