import { and, eq, exists, inArray, isNull, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    surveyAnswerOptionTable,
    surveyAnswerTable,
    surveyQuestionOptionTable,
    surveyResponseTable,
} from "@/shared-backend/schema.js";
import type {
    ActiveSurveyQuestionRecord,
    StoredSurveyAnswer,
} from "./surveyParticipation.js";
import { surveyQuestionRules } from "./survey/form.js";
import { markWithdrawalConfirmation } from "./survey/answerProgress.js";
import type { SurveyOwner } from "./survey/definition.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";

interface SurveyAnswerRecord extends StoredSurveyAnswer {
    surveyResponseId: number;
    surveyQuestionId: number;
}

type AnswerScope =
    | { surveyResponseIds: number[]; admission?: boolean }
    | { projectId: number; userIds: string[] };

export async function loadStoredSurveyAnswers({
    db,
    scope,
    participantQuestions,
}: {
    db: PostgresJsDatabase;
    scope: AnswerScope;
    participantQuestions?: readonly ActiveSurveyQuestionRecord[];
}) {
    const filter =
        "surveyResponseIds" in scope
            ? inArray(surveyResponseTable.id, scope.surveyResponseIds)
            : and(
                  eq(surveyResponseTable.projectId, scope.projectId),
                  inArray(surveyResponseTable.participantId, scope.userIds),
              );
    const rows = await db
        .select({
            surveyResponseId: surveyAnswerTable.surveyResponseId,
            surveyQuestionId: surveyAnswerTable.surveyQuestionId,
            answerId: surveyAnswerTable.id,
            answeredQuestionSemanticVersion:
                surveyAnswerTable.answeredQuestionSemanticVersion,
            optionSlugId: surveyQuestionOptionTable.slugId,
            projectOptionId: surveyQuestionOptionTable.projectOptionId,
            ...(participantQuestions
                ? {
                      writeIn: surveyAnswerOptionTable.writeIn,
                      withdrawnAt: surveyResponseTable.withdrawnAt,
                  }
                : {}),
        })
        .from(surveyResponseTable)
        .innerJoin(
            surveyAnswerTable,
            eq(surveyResponseTable.id, surveyAnswerTable.surveyResponseId),
        )
        .leftJoin(
            surveyAnswerOptionTable,
            and(
                eq(
                    surveyAnswerOptionTable.surveyAnswerId,
                    surveyAnswerTable.id,
                ),
                isNull(surveyAnswerOptionTable.deletedAt),
            ),
        )
        .leftJoin(
            surveyQuestionOptionTable,
            eq(
                surveyQuestionOptionTable.id,
                surveyAnswerOptionTable.surveyQuestionOptionId,
            ),
        )
        .where(
            and(
                filter,
                participantQuestions ||
                    ("admission" in scope && scope.admission)
                    ? undefined
                    : isNull(surveyResponseTable.withdrawnAt),
                isNull(surveyAnswerTable.deletedAt),
            ),
        )
        .orderBy(surveyAnswerTable.id, surveyQuestionOptionTable.displayOrder);
    const answers = new Map<number, SurveyAnswerRecord>();
    for (const row of rows) {
        let answer = answers.get(row.answerId);
        if (!answer) {
            answer = {
                surveyResponseId: row.surveyResponseId,
                surveyQuestionId: row.surveyQuestionId,
                answerId: row.answerId,
                answeredQuestionSemanticVersion:
                    row.answeredQuestionSemanticVersion,
                optionSlugIds: [],
            };
            answers.set(row.answerId, answer);
        }
        const optionId = row.projectOptionId ?? row.optionSlugId;
        if (!optionId) continue;
        answer.optionSlugIds.push(optionId);
        if (row.writeIn)
            (answer.optionTextValues ??= {})[optionId] = row.writeIn;
    }
    const saved = [...answers.values()];
    if (participantQuestions && rows[0]?.withdrawnAt) {
        markWithdrawalConfirmation({
            questions: participantQuestions.map(surveyQuestionRules),
            answersByQuestionId: new Map(
                saved.map((a) => [a.surveyQuestionId, a]),
            ),
        });
    }
    return saved;
}

export function hasActiveSurveyAnswers(db: PostgresJsDatabase) {
    return exists(
        db
            .select({ id: surveyAnswerTable.id })
            .from(surveyAnswerTable)
            .where(
                and(
                    eq(
                        surveyAnswerTable.surveyResponseId,
                        surveyResponseTable.id,
                    ),
                    isNull(surveyAnswerTable.deletedAt),
                ),
            ),
    );
}

export async function withdrawOwnedSurveyResponse({
    db,
    owner,
    userId,
    now,
}: {
    db: PostgresTransaction;
    owner: SurveyOwner;
    userId: string;
    now: Date;
}) {
    const rows = await db
        .update(surveyResponseTable)
        .set({ withdrawnAt: now, completedAt: null, updatedAt: now })
        .where(
            and(
                owner.projectId !== undefined
                    ? eq(surveyResponseTable.projectId, owner.projectId)
                    : eq(
                          surveyResponseTable.conversationId,
                          owner.conversationId,
                      ),
                eq(surveyResponseTable.participantId, userId),
                or(
                    isNull(surveyResponseTable.withdrawnAt),
                    hasActiveSurveyAnswers(db),
                ),
            ),
        )
        .returning({ id: surveyResponseTable.id });
    const withdrawn = rows.at(0);
    if (!withdrawn) return false;
    await softDeleteSurveyResponseAnswers({
        db,
        surveyResponseId: withdrawn.id,
        now,
    });
    return true;
}

export async function softDeleteSurveyResponseAnswers({
    db,
    surveyResponseId,
    now,
}: {
    db: PostgresJsDatabase;
    surveyResponseId: number;
    now: Date;
}): Promise<void> {
    const answerRows = await db
        .update(surveyAnswerTable)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                eq(surveyAnswerTable.surveyResponseId, surveyResponseId),
                isNull(surveyAnswerTable.deletedAt),
            ),
        )
        .returning({ id: surveyAnswerTable.id });

    const answerIds = answerRows.map((answer) => answer.id);
    if (answerIds.length === 0) {
        return;
    }

    await db
        .update(surveyAnswerOptionTable)
        .set({ deletedAt: now, writeIn: null, writeInVersion: null })
        .where(
            and(
                inArray(surveyAnswerOptionTable.surveyAnswerId, answerIds),
                isNull(surveyAnswerOptionTable.deletedAt),
            ),
        );
}
