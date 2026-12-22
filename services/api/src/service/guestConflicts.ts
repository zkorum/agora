import {
    and,
    eq,
    exists,
    inArray,
    isNotNull,
    isNull,
    or,
    sql,
    type SQLWrapper,
} from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    comparisonAnswerTable,
    gatheringResponseSubmissionTable as submission,
    gatheringResponseTable as gathering,
    surveyAnswerTable,
} from "@/shared-backend/schema.js";

export function hasComparisonChoice({
    db,
    response,
}: {
    db: PostgresTransaction;
    response: {
        id: SQLWrapper;
        comparisons: SQLWrapper;
        isComplete: SQLWrapper;
    };
}) {
    return or(
        sql`jsonb_array_length(${response.comparisons}) > 0`,
        eq(response.isComplete, true),
        exists(
            db
                .select({ id: comparisonAnswerTable.id })
                .from(comparisonAnswerTable)
                .where(
                    and(
                        eq(comparisonAnswerTable.comparisonResponseId, response.id),
                        isNull(comparisonAnswerTable.deletedAt),
                    ),
                ),
        ),
    );
}

export function hasSurveyChoice({
    db,
    response,
}: {
    db: PostgresTransaction;
    response: {
        id: SQLWrapper;
        completedAt: SQLWrapper;
        withdrawnAt: SQLWrapper;
    };
}) {
    return or(
        and(isNull(response.withdrawnAt), isNotNull(response.completedAt)),
        exists(
            db
                .select({ id: surveyAnswerTable.id })
                .from(surveyAnswerTable)
                .where(
                    and(
                        eq(surveyAnswerTable.surveyResponseId, response.id),
                        isNull(surveyAnswerTable.deletedAt),
                    ),
                ),
        ),
    );
}

export async function accountGatheringChoices({
    db,
    userId,
    conversationIds,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationIds: readonly number[];
}) {
    if (!conversationIds.length) return [];
    const ids = [...new Set(conversationIds)];
    const responses = await db
        .select({
            slot: gathering.conversationId,
            id: gathering.id,
            version: gathering.currentContentId,
        })
        .from(gathering)
        .where(
            and(
                eq(gathering.authorId, userId),
                inArray(gathering.conversationId, ids),
                isNull(gathering.deletedAt),
            ),
        )
        .orderBy(gathering.id);
    const submissions = await db
        .select({
            slot: submission.conversationId,
            id: submission.id,
            revision: submission.revision,
            status: submission.status,
        })
        .from(submission)
        .where(
            and(
                eq(submission.authorId, userId),
                inArray(submission.conversationId, ids),
                eq(submission.status, "pending"),
            ),
        )
        .orderBy(submission.id);
    return [...responses, ...submissions];
}
