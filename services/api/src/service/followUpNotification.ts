import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    gatheringResponseSubmissionTable as proposedResponse,
    gatheringResponseTable as response,
    notificationTable,
    opinionSubmissionTable as proposedOpinion,
    opinionTable as opinion,
    surveyAnswerOptionTable as selection,
    surveyAnswerTable as answer,
    surveyResponseTable as survey,
    userTable as user,
    voteTable as vote,
} from "@/shared-backend/schema.js";

export async function notifyLinkedConversationParticipants({
    tx,
    sourceConversationId,
    targetConversationId,
}: {
    tx: PostgresTransaction;
    sourceConversationId: number;
    targetConversationId: number;
}) {
    const participants = unionAll(
        tx
            .select({ userId: opinion.authorId })
            .from(opinion)
            .where(
                and(
                    eq(opinion.conversationId, sourceConversationId),
                    eq(opinion.isSeed, false),
                    isNotNull(opinion.currentContentId),
                    isNull(opinion.deletedAt),
                    isNull(opinion.accountHiddenAt),
                ),
            ),
        tx
            .select({ userId: vote.authorId })
            .from(vote)
            .innerJoin(opinion, eq(opinion.id, vote.opinionId))
            .where(
                and(
                    eq(opinion.conversationId, sourceConversationId),
                    isNull(opinion.deletedAt),
                    isNull(vote.polisVoteId),
                    isNotNull(vote.currentContentId),
                    isNull(vote.withdrawnAt),
                    isNull(vote.retiredAt),
                ),
            ),
        tx
            .select({ userId: response.authorId })
            .from(response)
            .where(
                and(
                    eq(response.conversationId, sourceConversationId),
                    isNotNull(response.authorId),
                    isNull(response.deletedAt),
                    isNull(response.accountHiddenAt),
                    isNotNull(response.currentContentId),
                    or(
                        isNull(response.baselineContentId),
                        ne(
                            response.currentContentId,
                            response.baselineContentId,
                        ),
                    ),
                ),
            ),
        tx
            .select({ userId: proposedOpinion.authorId })
            .from(proposedOpinion)
            .where(
                and(
                    eq(proposedOpinion.conversationId, sourceConversationId),
                    eq(proposedOpinion.status, "pending"),
                ),
            ),
        tx
            .select({ userId: proposedResponse.authorId })
            .from(proposedResponse)
            .where(
                and(
                    eq(proposedResponse.conversationId, sourceConversationId),
                    eq(proposedResponse.status, "pending"),
                ),
            ),
        tx
            .select({ userId: survey.participantId })
            .from(survey)
            .innerJoin(answer, eq(answer.surveyResponseId, survey.id))
            .innerJoin(selection, eq(selection.surveyAnswerId, answer.id))
            .where(
                and(
                    eq(survey.conversationId, sourceConversationId),
                    isNull(survey.withdrawnAt),
                    isNull(answer.deletedAt),
                    isNull(selection.deletedAt),
                ),
            ),
    );
    await tx.insert(notificationTable).select(
        tx
            .select({
                slugId: sql<string>`translate(encode(substr(uuid_send(gen_random_uuid()), 1, 6), 'base64'), '+/', '-_')`.as(
                    "slug_id",
                ),
                userId: user.id,
                notificationType:
                    sql<"follow_up_published">`'follow_up_published'`.as(
                        "notification_type",
                    ),
                followUpConversationId:
                    sql<number>`${targetConversationId}::integer`.as(
                        "follow_up_conversation_id",
                    ),
            })
            .from(user)
            .where(
                and(
                    inArray(user.id, participants),
                    eq(user.isDeleted, false),
                    eq(user.isImported, false),
                    isNull(user.authRestrictedAt),
                ),
            ),
    );
}
