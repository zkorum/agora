/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import {
    and,
    eq,
    exists,
    inArray,
    isNotNull,
    isNull,
    ne,
    or,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationTable as activity,
    userTable as viewer,
    voteTable as vote,
    opinionTable as opinion,
    gatheringResponseTable as gathering,
    comparisonResponseTable as comparison,
    comparisonAnswerTable as answer,
    surveyResponseTable as survey,
    surveyAnswerTable as question,
    qvResponseTable as ballot,
    conversationParticipantTable as participant,
    opinionSubmissionTable,
    gatheringResponseSubmissionTable,
    prioritizationItemSubmissionTable,
    rankingItemTable as item,
    surveyAnswerOptionTable as option,
    qvResponseVersionTable as version,
} from "./schema.js";

// Current personal contributions, independent of public moderation and
// analysis eligibility. Never use aggregate participation counts as evidence.
export async function readKnownActivities({
    db,
    userId,
    ids,
    projectIds = [],
}: {
    db: PostgresJsDatabase;
    userId: string;
    ids: number[];
    projectIds?: number[];
}) {
    if (!ids.length && !projectIds.length) return [];
    const pending = [
        opinionSubmissionTable,
        gatheringResponseSubmissionTable,
        prioritizationItemSubmissionTable,
    ].map((t) =>
        exists(
            db
                .select({ id: t.id })
                .from(t)
                .where(
                    and(
                        eq(t.conversationId, activity.id),
                        eq(t.authorId, userId),
                        eq(t.status, "pending"),
                    ),
                ),
        ),
    );
    return await db
        .select({ id: activity.id, projectId: activity.projectId })
        .from(activity)
        .innerJoin(
            viewer,
            and(
                eq(viewer.id, userId),
                eq(viewer.isImported, false),
                eq(viewer.isDeleted, false),
            ),
        )
        .where(
            and(
                or(
                    inArray(activity.id, ids),
                    inArray(activity.projectId, projectIds),
                ),
                isNull(activity.deletedAt),
                isNotNull(activity.currentContentId),
                eq(activity.isImporting, false),
                or(
                    ...pending,
                    exists(
                        db
                            .select({ id: item.id })
                            .from(item)
                            .where(
                                and(
                                    eq(item.conversationId, activity.id),
                                    eq(item.authorId, userId),
                                    eq(item.isSeed, false),
                                    isNull(item.deletedAt),
                                    isNull(item.accountHiddenAt),
                                    isNotNull(item.currentContentId),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({ id: opinion.id })
                            .from(opinion)
                            .where(
                                and(
                                    eq(opinion.conversationId, activity.id),
                                    eq(opinion.authorId, userId),
                                    eq(opinion.isSeed, false),
                                    isNotNull(opinion.currentContentId),
                                    isNull(opinion.deletedAt),
                                    isNull(opinion.accountHiddenAt),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({ id: vote.id })
                            .from(vote)
                            .innerJoin(opinion, eq(opinion.id, vote.opinionId))
                            .where(
                                and(
                                    eq(opinion.conversationId, activity.id),
                                    eq(vote.authorId, userId),
                                    isNull(vote.polisVoteId),
                                    isNotNull(vote.currentContentId),
                                    isNull(vote.withdrawnAt),
                                    isNull(vote.retiredAt),
                                    isNull(opinion.deletedAt),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({ id: gathering.id })
                            .from(gathering)
                            .where(
                                and(
                                    eq(gathering.conversationId, activity.id),
                                    eq(gathering.authorId, userId),
                                    eq(gathering.isSeed, false),
                                    isNull(gathering.deletedAt),
                                    isNull(gathering.accountHiddenAt),
                                    isNotNull(gathering.currentContentId),
                                    or(
                                        isNull(gathering.baselineContentId),
                                        ne(
                                            gathering.currentContentId,
                                            gathering.baselineContentId,
                                        ),
                                    ),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({ id: comparison.id })
                            .from(comparison)
                            .innerJoin(
                                answer,
                                eq(answer.comparisonResponseId, comparison.id),
                            )
                            .where(
                                and(
                                    eq(comparison.conversationId, activity.id),
                                    eq(comparison.participantId, userId),
                                    isNull(answer.deletedAt),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({ id: survey.id })
                            .from(survey)
                            .innerJoin(
                                question,
                                eq(question.surveyResponseId, survey.id),
                            )
                            .innerJoin(
                                option,
                                and(
                                    eq(option.surveyAnswerId, question.id),
                                    isNull(option.deletedAt),
                                ),
                            )
                            .where(
                                and(
                                    eq(survey.conversationId, activity.id),
                                    eq(survey.participantId, userId),
                                    isNull(survey.withdrawnAt),
                                    isNull(question.deletedAt),
                                ),
                            ),
                    ),
                    exists(
                        db
                            .select({ id: ballot.id })
                            .from(ballot)
                            .innerJoin(
                                participant,
                                eq(participant.id, ballot.participantId),
                            )
                            .innerJoin(
                                version,
                                and(
                                    eq(version.id, ballot.currentVersionId),
                                    isNull(version.deletedAt),
                                ),
                            )
                            .where(
                                and(
                                    eq(ballot.conversationId, activity.id),
                                    eq(participant.userId, userId),
                                    isNotNull(ballot.currentVersionId),
                                    isNull(ballot.deletedAt),
                                    isNull(ballot.accountHiddenAt),
                                ),
                            ),
                    ),
                ),
            ),
        );
}

export async function knownActivityIds(
    params: Parameters<typeof readKnownActivities>[0],
) {
    const rows = await readKnownActivities(params);
    return new Set(rows.map((row) => row.id));
}
