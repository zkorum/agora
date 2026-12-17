/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";

import {
    contentTranslationWorkTable,
    opinionContentTable,
    opinionTable,
} from "./schema.js";

/** Match the partial unique indexes, including option-only survey edits.
 * Inline only the closed enum so PostgreSQL can infer the index on generic plans.
 */
export function translationWorkConflictTarget(
    kind: typeof contentTranslationWorkTable.$inferInsert.sourceKind,
) {
    const work = contentTranslationWorkTable;
    if (kind === "project_survey_question") {
        return {
            target: [
                work.projectId,
                work.projectSurveyRevision,
                work.projectSurveyQuestionId,
                work.displayLanguageCode,
            ],
            targetWhere: isNotNull(work.projectSurveyQuestionId),
        };
    }
    const sourceColumns = {
        conversation: [work.conversationContentId],
        opinion: [work.opinionContentId],
        project: [work.projectContentId],
        ranking_item: [work.rankingItemContentId],
        survey_question: [
            work.surveyQuestionContentId,
            work.surveyQuestionOptionContentIds,
        ],
        gathering_field: [work.gatheringFieldId],
        gathering_response: [work.gatheringResponseContentId],
    }[kind];
    const sourceKind = eq(work.sourceKind, kind).inlineParams();
    return {
        target: [...sourceColumns, work.displayLanguageCode],
        targetWhere:
            kind === "gathering_field" || kind === "gathering_response"
                ? sourceKind
                : and(sourceKind, ...sourceColumns.map((column) => isNotNull(column))),
    };
}

export async function cancelPendingOpinionTranslationWorkForOpinion({
    db,
    opinionId,
    now,
}: {
    db: PostgresDatabase;
    opinionId: number;
    now: Date;
}): Promise<void> {
    const opinionContentIds = db
        .select({ id: opinionContentTable.id })
        .from(opinionContentTable)
        .where(eq(opinionContentTable.opinionId, opinionId));
    await db
        .update(contentTranslationWorkTable)
        .set({
            status: "failed",
            lastErrorCode: "ineligible_source",
            lastErrorMessage: "Opinion is hidden",
            failedAt: now,
            completedAt: null,
            updatedAt: now,
        })
        .where(
            and(
                eq(contentTranslationWorkTable.sourceKind, "opinion"),
                eq(contentTranslationWorkTable.status, "pending"),
                inArray(
                    contentTranslationWorkTable.opinionContentId,
                    opinionContentIds,
                ),
            ),
        );
}

export async function cancelPendingOpinionTranslationWorkForUser({
    db,
    userId,
    now,
}: {
    db: PostgresDatabase;
    userId: string;
    now: Date;
}): Promise<void> {
    const opinionContentIds = db
        .select({ id: opinionContentTable.id })
        .from(opinionContentTable)
        .innerJoin(
            opinionTable,
            eq(opinionTable.id, opinionContentTable.opinionId),
        )
        .where(
            and(
                eq(opinionTable.authorId, userId),
                eq(opinionTable.isSeed, false),
            ),
        );
    await db
        .update(contentTranslationWorkTable)
        .set({
            status: "failed",
            lastErrorCode: "ineligible_source",
            lastErrorMessage: "Opinion author account is deleted",
            failedAt: now,
            completedAt: null,
            updatedAt: now,
        })
        .where(
            and(
                eq(contentTranslationWorkTable.sourceKind, "opinion"),
                eq(contentTranslationWorkTable.status, "pending"),
                inArray(
                    contentTranslationWorkTable.opinionContentId,
                    opinionContentIds,
                ),
            ),
        );
}
