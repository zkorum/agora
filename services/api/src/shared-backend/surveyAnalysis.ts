/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { isValidSurveySelection } from "@/shared/surveyChoice.js";
import {
    zodSurveyQuestionConstraints,
    type SurveyQuestionConstraints,
    type SurveyQuestionType,
} from "@/shared/types/zod.js";
import {
    surveyAnswerOptionTable,
    surveyAnswerTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionOptionContentTable,
    surveyQuestionOptionTable,
    surveyQuestionTable,
    surveyResponseTable,
} from "./schema.js";

export type SurveyGateStatus =
    | "no_survey"
    | "not_started"
    | "in_progress"
    | "needs_update"
    | "complete_valid"
    | "withdrawn";

export interface SurveyQuestionAnalysisRecord {
    questionId: number;
    questionType: SurveyQuestionType;
    currentSemanticVersion: number;
    isRequired: boolean;
    constraints: SurveyQuestionConstraints;
    optionSlugIds: string[];
}

export interface SurveyStoredAnswerAnalysisRecord {
    answeredQuestionSemanticVersion: number;
    optionSlugIds: string[];
}

export function isSurveyAnswerPassedForAnalysis({
    question,
    answer,
}: {
    question: SurveyQuestionAnalysisRecord;
    answer: SurveyStoredAnswerAnalysisRecord;
}): boolean {
    return !question.isRequired && answer.optionSlugIds.length === 0;
}

export function isSurveyQuestionCompletedForAnalysis({
    question,
    answer,
}: {
    question: SurveyQuestionAnalysisRecord;
    answer: SurveyStoredAnswerAnalysisRecord | undefined;
}): boolean {
    if (answer === undefined) {
        return false;
    }

    return (
        isSurveyAnswerPassedForAnalysis({ question, answer }) ||
        (question.isRequired
            ? validateSurveyAnswerForAnalysis({ question, answer })
            : validateSurveyAnswerContentForAnalysis({ question, answer }))
    );
}

export function validateSurveyAnswerForAnalysis({
    question,
    answer,
}: {
    question: SurveyQuestionAnalysisRecord;
    answer: SurveyStoredAnswerAnalysisRecord;
}): boolean {
    if (
        answer.answeredQuestionSemanticVersion !==
        question.currentSemanticVersion
    ) {
        return false;
    }

    return validateSurveyAnswerContentForAnalysis({ question, answer });
}

function validateSurveyAnswerContentForAnalysis({
    question,
    answer,
}: {
    question: SurveyQuestionAnalysisRecord;
    answer: SurveyStoredAnswerAnalysisRecord;
}): boolean {
    return isValidSurveySelection({
        selected: answer.optionSlugIds,
        available: question.optionSlugIds,
        ...question.constraints,
    });
}

export function deriveSurveyGateStatusForAnalysis({
    hasSurvey,
    questions,
    answersByQuestionId,
    withdrawnAt,
}: {
    hasSurvey: boolean;
    questions: SurveyQuestionAnalysisRecord[];
    answersByQuestionId: Map<number, SurveyStoredAnswerAnalysisRecord>;
    withdrawnAt: Date | null;
}): SurveyGateStatus {
    if (!hasSurvey || questions.length === 0) {
        return "no_survey";
    }

    if (withdrawnAt !== null) {
        return "withdrawn";
    }

    let complete = true;
    for (const question of questions) {
        const answer = answersByQuestionId.get(question.questionId);
        if (!isSurveyQuestionCompletedForAnalysis({ question, answer })) {
            if (question.isRequired && answer !== undefined)
                return "needs_update";
            complete = false;
        }
    }
    if (complete) return "complete_valid";
    if (answersByQuestionId.size > 0) {
        return "in_progress";
    }
    return "not_started";
}

export function isSurveyGateStatusEligibleForAnalysis({
    surveyGateStatus,
}: {
    surveyGateStatus: SurveyGateStatus;
}): boolean {
    return (
        surveyGateStatus === "no_survey" ||
        surveyGateStatus === "complete_valid"
    );
}

export function shouldRecomputeAnalysisForSurveyTransition({
    previousSurveyGateStatus,
    nextSurveyGateStatus,
}: {
    previousSurveyGateStatus: SurveyGateStatus;
    nextSurveyGateStatus: SurveyGateStatus;
}): boolean {
    return (
        isSurveyGateStatusEligibleForAnalysis({
            surveyGateStatus: previousSurveyGateStatus,
        }) !==
        isSurveyGateStatusEligibleForAnalysis({
            surveyGateStatus: nextSurveyGateStatus,
        })
    );
}

export function shouldRecomputeAnalysisForSurveyConfigChange({
    previousRequiresSurvey,
    nextRequiresSurvey,
    didQuestionEligibilityChange,
}: {
    previousRequiresSurvey: boolean;
    nextRequiresSurvey: boolean;
    didQuestionEligibilityChange: boolean;
}): boolean {
    if (previousRequiresSurvey !== nextRequiresSurvey) {
        return true;
    }
    if (!previousRequiresSurvey && !nextRequiresSurvey) {
        return false;
    }
    return didQuestionEligibilityChange;
}

/** Returns undefined when survey completion does not restrict participation. */
export async function getEligibleParticipantIdsForAnalysis({
    db,
    conversationId,
    candidateParticipantIds: candidates,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    candidateParticipantIds:
        | readonly string[]
        | (() => Promise<readonly string[]>);
}): Promise<Set<string> | undefined> {
    const surveyConfigRows = await db
        .select({
            id: surveyConfigTable.id,
        })
        .from(surveyConfigTable)
        .where(
            and(
                eq(surveyConfigTable.conversationId, conversationId),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .limit(1);

    const activeSurveyConfig = surveyConfigRows.at(0);
    if (activeSurveyConfig === undefined) {
        return undefined;
    }

    const questionRows = await db
        .select({
            questionId: surveyQuestionTable.id,
            questionType: surveyQuestionTable.questionType,
            currentSemanticVersion: surveyQuestionTable.currentSemanticVersion,
            isRequired: surveyQuestionTable.isRequired,
            constraints: surveyQuestionContentTable.constraints,
        })
        .from(surveyQuestionTable)
        .innerJoin(
            surveyQuestionContentTable,
            eq(
                surveyQuestionTable.currentContentId,
                surveyQuestionContentTable.id,
            ),
        )
        .where(
            and(
                eq(surveyQuestionTable.surveyConfigId, activeSurveyConfig.id),
                isNotNull(surveyQuestionTable.currentContentId),
            ),
        )
        .orderBy(asc(surveyQuestionTable.displayOrder));

    const questionIds = questionRows.map((question) => question.questionId);
    const optionRows =
        questionIds.length === 0
            ? []
            : await db
                  .select({
                      questionId: surveyQuestionOptionTable.surveyQuestionId,
                      optionSlugId: surveyQuestionOptionTable.slugId,
                  })
                  .from(surveyQuestionOptionTable)
                  .innerJoin(
                      surveyQuestionOptionContentTable,
                      eq(
                          surveyQuestionOptionTable.currentContentId,
                          surveyQuestionOptionContentTable.id,
                      ),
                  )
                  .where(
                      and(
                          inArray(
                              surveyQuestionOptionTable.surveyQuestionId,
                              questionIds,
                          ),
                          isNotNull(surveyQuestionOptionTable.currentContentId),
                      ),
                  );

    const optionSlugIdsByQuestionId = new Map<number, string[]>();
    for (const option of optionRows) {
        const optionSlugIds =
            optionSlugIdsByQuestionId.get(option.questionId) ?? [];
        optionSlugIds.push(option.optionSlugId);
        optionSlugIdsByQuestionId.set(option.questionId, optionSlugIds);
    }

    const questions = questionRows.map((question) => ({
        questionId: question.questionId,
        questionType: question.questionType,
        currentSemanticVersion: question.currentSemanticVersion,
        isRequired: question.isRequired,
        constraints: zodSurveyQuestionConstraints.parse(question.constraints),
        optionSlugIds: optionSlugIdsByQuestionId.get(question.questionId) ?? [],
    }));
    if (questions.length === 0) return undefined;

    const ids = [
        ...new Set(
            typeof candidates === "function" ? await candidates() : candidates,
        ),
    ];
    const eligibleParticipantIds = new Set<string>();
    // Bound the working set by voters. Joining through the response avoids
    // expanding answer/option IDs into a second, potentially enormous IN list.
    const batchSize = 1000;
    for (let offset = 0; offset < ids.length; offset += batchSize) {
        const rows = await db
            .select({
                participantId: surveyResponseTable.participantId,
                questionId: surveyAnswerTable.surveyQuestionId,
                answeredQuestionSemanticVersion:
                    surveyAnswerTable.answeredQuestionSemanticVersion,
                optionSlugId: surveyQuestionOptionTable.slugId,
            })
            .from(surveyResponseTable)
            .innerJoin(
                surveyAnswerTable,
                and(
                    eq(
                        surveyAnswerTable.surveyResponseId,
                        surveyResponseTable.id,
                    ),
                    isNull(surveyAnswerTable.deletedAt),
                ),
            )
            // An optional question answered with a pass has no option rows.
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
                    eq(surveyResponseTable.conversationId, conversationId),
                    isNull(surveyResponseTable.withdrawnAt),
                    inArray(
                        surveyResponseTable.participantId,
                        ids.slice(offset, offset + batchSize),
                    ),
                ),
            );

        const answersByParticipant = new Map<
            string,
            Map<number, SurveyStoredAnswerAnalysisRecord>
        >();
        for (const row of rows) {
            const answersByQuestionId =
                answersByParticipant.get(row.participantId) ??
                new Map<number, SurveyStoredAnswerAnalysisRecord>();
            const answer: SurveyStoredAnswerAnalysisRecord =
                answersByQuestionId.get(row.questionId) ?? {
                    answeredQuestionSemanticVersion:
                        row.answeredQuestionSemanticVersion,
                    optionSlugIds: [],
                };
            if (row.optionSlugId !== null)
                answer.optionSlugIds.push(row.optionSlugId);
            answersByQuestionId.set(row.questionId, answer);
            answersByParticipant.set(row.participantId, answersByQuestionId);
        }

        for (const [
            participantId,
            answersByQuestionId,
        ] of answersByParticipant) {
            const surveyGateStatus = deriveSurveyGateStatusForAnalysis({
                hasSurvey: true,
                questions,
                answersByQuestionId,
                withdrawnAt: null,
            });
            if (
                isSurveyGateStatusEligibleForAnalysis({
                    surveyGateStatus,
                })
            ) {
                eligibleParticipantIds.add(participantId);
            }
        }
    }

    return eligibleParticipantIds;
}
