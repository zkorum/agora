import { randomUUID } from "node:crypto";
import {
    and,
    eq,
    inArray,
    isNotNull,
    isNull,
    notExists,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { scheduleQvStatsRefresh } from "@/shared-backend/qvStatsRefresh.js";
import { softDeleteSurveyResponseAnswers } from "./survey.js";
import {
    comparisonAnswerTable as answer,
    comparisonResponseTable as comparison,
    comparisonUserEntityScoreTable as score,
    conversationParticipantTable as participant,
    conversationTable as activity,
    projectSurveyAnswerTable as project,
    surveyAnswerTable as selection,
    surveyResponseTable as survey,
} from "@/shared-backend/schema.js";

// Withdrawals leave unique roots in place. Fill only empty slots, preserving
// old deleted children and never combining two partially completed sessions.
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
    const destination = alias(project, "destination_answer");
    const projects = await db
        .select({
            projectId: project.projectId,
            questionId: project.questionId,
            semanticVersion: project.semanticVersion,
            selectedOptionIds: project.selectedOptionIds,
            optionTextValues: project.optionTextValues,
        })
        .from(project)
        .where(
            and(
                eq(project.userId, guestUserId),
                isNull(project.deletedAt),
                notExists(
                    db
                        .select({ id: destination.questionId })
                        .from(destination)
                        .where(
                            and(
                                eq(destination.projectId, project.projectId),
                                eq(destination.userId, verifiedUserId),
                                isNull(destination.deletedAt),
                            ),
                        ),
                ),
            ),
        );
    for (let offset = 0; offset < projects.length; offset += 500) {
        await db
            .insert(project)
            .values(
                projects.slice(offset, offset + 500).map((row) => ({
                    ...row,
                    userId: verifiedUserId,
                    // A guest checkpoint must never resolve to the new account.
                    writeInVersion: row.optionTextValues ? randomUUID() : null,
                })),
            )
            .onConflictDoUpdate({
                target: [project.projectId, project.userId, project.questionId],
                set: {
                    semanticVersion: sql`excluded.semantic_version`,
                    selectedOptionIds: sql`excluded.selected_option_ids`,
                    optionTextValues: sql`excluded.option_text_values`,
                    writeInVersion: sql`excluded.write_in_version`,
                    deletedAt: null,
                },
                setWhere: isNotNull(project.deletedAt),
            });
    }
    const projectIds = [...new Set(projects.map((row) => row.projectId))];
    if (projectIds.length) {
        await db
            .update(project)
            .set({
                deletedAt: now,
                selectedOptionIds: [],
                optionTextValues: null,
                writeInVersion: null,
            })
            .where(
                and(
                    eq(project.userId, guestUserId),
                    inArray(project.projectId, projectIds),
                    isNull(project.deletedAt),
                ),
            );
    }
    const targetSurvey = alias(survey, "target_survey");
    const surveys = await db
        .select({
            id: survey.id,
            to: targetSurvey.id,
            completedAt: survey.completedAt,
        })
        .from(survey)
        .innerJoin(
            targetSurvey,
            and(
                eq(targetSurvey.conversationId, survey.conversationId),
                eq(targetSurvey.participantId, verifiedUserId),
                isNotNull(targetSurvey.withdrawnAt),
            ),
        )
        .where(
            and(
                eq(survey.participantId, guestUserId),
                isNull(survey.withdrawnAt),
            ),
        );
    for (const row of surveys) {
        await softDeleteSurveyResponseAnswers({
            db,
            surveyResponseId: row.to,
            now,
        });
        await db
            .update(selection)
            .set({ surveyResponseId: row.to })
            .where(
                and(
                    eq(selection.surveyResponseId, row.id),
                    isNull(selection.deletedAt),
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
    const sessions = await db
        .select({
            id: comparison.id,
            to: target.id,
            comparisons: comparison.comparisons,
            ranking: comparison.ranking,
            isComplete: comparison.isComplete,
        })
        .from(comparison)
        .innerJoin(
            target,
            and(
                eq(target.conversationId, comparison.conversationId),
                eq(target.participantId, verifiedUserId),
            ),
        )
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
    for (const { id, to, ...progress } of sessions) {
        await db
            .update(answer)
            .set({ comparisonResponseId: to })
            .where(
                and(
                    eq(answer.comparisonResponseId, id),
                    isNull(answer.deletedAt),
                ),
            );
        const scores = await db
            .select({
                entitySlugId: score.entitySlugId,
                score: score.score,
                displayScore: score.displayScore,
                uncertaintyLeft: score.uncertaintyLeft,
                uncertaintyRight: score.uncertaintyRight,
            })
            .from(score)
            .where(
                and(
                    eq(score.comparisonResponseId, id),
                    isNull(score.deletedAt),
                ),
            );
        if (scores.length) {
            await db
                .insert(score)
                .values(
                    scores.map((row) => ({ ...row, comparisonResponseId: to })),
                )
                .onConflictDoUpdate({
                    target: [score.comparisonResponseId, score.entitySlugId],
                    set: {
                        deletedAt: null,
                        score: sql`excluded.score`,
                        displayScore: sql`excluded.display_score`,
                        uncertaintyLeft: sql`excluded.uncertainty_left`,
                        uncertaintyRight: sql`excluded.uncertainty_right`,
                    },
                });
            await db
                .update(score)
                .set({ deletedAt: now })
                .where(
                    and(
                        eq(score.comparisonResponseId, id),
                        isNull(score.deletedAt),
                    ),
                );
        }
        await db
            .update(comparison)
            .set({ ...progress, updatedAt: now })
            .where(eq(comparison.id, to));
        await db
            .update(comparison)
            .set({
                comparisons: [],
                ranking: null,
                isComplete: false,
                updatedAt: now,
            })
            .where(eq(comparison.id, id));
    }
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
