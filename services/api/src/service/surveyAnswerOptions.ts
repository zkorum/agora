import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    surveyAnswerOptionTable,
    surveyAnswerTable,
    surveyQuestionOptionTable,
} from "@/shared-backend/schema.js";

interface SurveyAnswerOptionRow {
    answerId: number;
    optionSlugId: string;
    writeIn?: string | null;
}

export async function loadSurveyAnswerOptionRows({
    db,
    answerIds,
    includeWriteIns = false,
}: {
    db: PostgresJsDatabase;
    answerIds: number[];
    includeWriteIns?: boolean;
}): Promise<SurveyAnswerOptionRow[]> {
    if (answerIds.length === 0) return [];
    return await db
        .select({
            answerId: surveyAnswerOptionTable.surveyAnswerId,
            optionSlugId: surveyQuestionOptionTable.slugId,
            ...(includeWriteIns
                ? { writeIn: surveyAnswerOptionTable.writeIn }
                : {}),
        })
        .from(surveyAnswerOptionTable)
        .innerJoin(
            surveyQuestionOptionTable,
            eq(
                surveyAnswerOptionTable.surveyQuestionOptionId,
                surveyQuestionOptionTable.id,
            ),
        )
        .where(
            and(
                inArray(surveyAnswerOptionTable.surveyAnswerId, answerIds),
                isNull(surveyAnswerOptionTable.deletedAt),
            ),
        )
        .orderBy(
            asc(surveyAnswerOptionTable.surveyAnswerId),
            asc(surveyQuestionOptionTable.displayOrder),
        );
}

export function groupSurveyAnswerOptionRows(
    rows: readonly SurveyAnswerOptionRow[],
): Map<number, string[]> {
    const groups = new Map<number, string[]>();
    for (const { answerId, optionSlugId } of rows) {
        const options = groups.get(answerId);
        if (options === undefined) groups.set(answerId, [optionSlugId]);
        else options.push(optionSlugId);
    }
    return groups;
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
