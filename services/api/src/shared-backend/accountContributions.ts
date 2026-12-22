/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { PostgresTransaction } from "./dbTypes.js";
import {
    conversationTable,
    gatheringResponseSubmissionTable,
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    gatheringResponseTable,
    conversationParticipantTable,
    comparisonResponseTable,
    comparisonAnswerTable,
    opinionTable,
    opinionContentTable,
    rankingItemTable,
    surveyResponseTable,
    voteTable,
    analysisInputParticipantEligibilityTable,
    analysisInputSnapshotTable,
    rankingInputParticipantEligibilityTable,
    rankingInputSnapshotTable,
    qvInputBallotEligibilityTable,
    qvInputSnapshotTable,
    qvCalculationTable,
} from "./schema.js";

export function activeComparisonConversationIds({
    db,
    userId,
}: {
    db: PostgresTransaction;
    userId: string;
}) {
    const response = comparisonResponseTable;
    const answer = comparisonAnswerTable;
    return db
        .select({ id: response.conversationId })
        .from(response)
        .innerJoin(answer, eq(answer.comparisonResponseId, response.id))
        .where(
            and(
                eq(response.participantId, userId),
                isNull(response.detachedAt),
                isNull(answer.deletedAt),
            ),
        );
}

export async function lockAccountConversations({
    db,
    userId,
    limit,
    projectSurveyDestinationId,
}: {
    db: PostgresTransaction;
    userId: string;
    limit?: number;
    projectSurveyDestinationId?: string;
}): Promise<readonly number[]> {
    const contributions = db
        .select({ conversationId: opinionTable.conversationId })
        .from(voteTable)
        .innerJoin(opinionTable, eq(opinionTable.id, voteTable.opinionId))
        .where(eq(voteTable.authorId, userId))
        .unionAll(
            db
                .select({
                    conversationId: opinionSubmissionTable.conversationId,
                })
                .from(opinionSubmissionTable)
                .where(eq(opinionSubmissionTable.authorId, userId)),
        )
        .unionAll(
            db
                .select({
                    conversationId:
                        prioritizationItemSubmissionTable.conversationId,
                })
                .from(prioritizationItemSubmissionTable)
                .where(eq(prioritizationItemSubmissionTable.authorId, userId)),
        )
        .unionAll(
            db
                .select({
                    conversationId:
                        gatheringResponseSubmissionTable.conversationId,
                })
                .from(gatheringResponseSubmissionTable)
                .where(eq(gatheringResponseSubmissionTable.authorId, userId)),
        )
        .unionAll(
            db
                .select({
                    conversationId: gatheringResponseTable.conversationId,
                })
                .from(gatheringResponseTable)
                .where(eq(gatheringResponseTable.authorId, userId)),
        )
        .unionAll(
            db
                .select({ conversationId: opinionTable.conversationId })
                .from(opinionTable)
                .where(eq(opinionTable.authorId, userId)),
        )
        .unionAll(
            db
                .select({ conversationId: rankingItemTable.conversationId })
                .from(rankingItemTable)
                .where(eq(rankingItemTable.authorId, userId)),
        )
        .unionAll(
            db
                .select({
                    conversationId: conversationParticipantTable.conversationId,
                })
                .from(conversationParticipantTable)
                .where(eq(conversationParticipantTable.userId, userId)),
        )
        .unionAll(
            db
                .select({ conversationId: opinionTable.conversationId })
                .from(opinionContentTable)
                .innerJoin(
                    opinionTable,
                    eq(opinionTable.id, opinionContentTable.opinionId),
                )
                .where(eq(opinionContentTable.editedByUserId, userId)),
        )
        .unionAll(
            db
                .select({ conversationId: conversationTable.id })
                .from(surveyResponseTable)
                .innerJoin(
                    conversationTable,
                    eq(
                        conversationTable.id,
                        surveyResponseTable.conversationId,
                    ),
                )
                .where(eq(surveyResponseTable.participantId, userId)),
        )
        .unionAll(
            db
                .select({
                    conversationId: comparisonResponseTable.conversationId,
                })
                .from(comparisonResponseTable)
                .where(eq(comparisonResponseTable.participantId, userId)),
        )
        .unionAll(
            db
                .select({
                    conversationId: analysisInputSnapshotTable.conversationId,
                })
                .from(analysisInputParticipantEligibilityTable)
                .innerJoin(
                    analysisInputSnapshotTable,
                    eq(
                        analysisInputSnapshotTable.id,
                        analysisInputParticipantEligibilityTable.inputSnapshotId,
                    ),
                )
                .where(
                    eq(analysisInputParticipantEligibilityTable.userId, userId),
                ),
        )
        .unionAll(
            db
                .select({
                    conversationId: rankingInputSnapshotTable.conversationId,
                })
                .from(rankingInputParticipantEligibilityTable)
                .innerJoin(
                    rankingInputSnapshotTable,
                    eq(
                        rankingInputSnapshotTable.id,
                        rankingInputParticipantEligibilityTable.inputSnapshotId,
                    ),
                )
                .where(
                    eq(rankingInputParticipantEligibilityTable.userId, userId),
                ),
        )
        .unionAll(
            db
                .select({ conversationId: qvCalculationTable.conversationId })
                .from(qvInputBallotEligibilityTable)
                .innerJoin(
                    qvInputSnapshotTable,
                    eq(
                        qvInputSnapshotTable.id,
                        qvInputBallotEligibilityTable.snapshotId,
                    ),
                )
                .innerJoin(
                    qvCalculationTable,
                    eq(
                        qvCalculationTable.id,
                        qvInputSnapshotTable.calculationId,
                    ),
                )
                .where(eq(qvInputBallotEligibilityTable.userId, userId)),
        );
    const query = db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(
            or(
                inArray(conversationTable.id, contributions),
                projectSurveyDestinationId === undefined
                    ? undefined
                    : and(
                          inArray(
                              conversationTable.projectId,
                              db
                                  .select({
                                      id: surveyResponseTable.projectId,
                                  })
                                  .from(surveyResponseTable)
                                  .where(
                                      and(
                                          eq(
                                              surveyResponseTable.participantId,
                                              userId,
                                          ),
                                          isNull(
                                              surveyResponseTable.withdrawnAt,
                                          ),
                                      ),
                                  ),
                          ),
                          inArray(
                              conversationTable.id,
                              db
                                  .select({
                                      id: conversationParticipantTable.conversationId,
                                  })
                                  .from(conversationParticipantTable)
                                  .where(
                                      eq(
                                          conversationParticipantTable.userId,
                                          projectSurveyDestinationId,
                                      ),
                                  )
                                  .unionAll(
                                      activeComparisonConversationIds({
                                          db,
                                          userId: projectSurveyDestinationId,
                                      }),
                                  ),
                          ),
                      ),
            ),
        )
        .orderBy(conversationTable.id)
        .for("no key update");
    const conversations =
        limit === undefined ? await query : await query.limit(limit);
    return conversations.map((conversation) => conversation.id);
}
