/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { isValidSurveySelection } from "../shared/surveyChoice.js";
import {
    zodSurveyQuestionConstraints,
    type SurveyQuestionConstraints,
    type SurveyQuestionType,
} from "../shared/types/zod.js";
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

    const candidateParticipantIds =
        typeof candidates === "function" ? await candidates() : candidates;
    if (candidateParticipantIds.length === 0) return new Set();

    const responseRows = await db
        .select({
            responseId: surveyResponseTable.id,
            participantId: surveyResponseTable.participantId,
            withdrawnAt: surveyResponseTable.withdrawnAt,
        })
        .from(surveyResponseTable)
        .where(
            and(
                eq(surveyResponseTable.conversationId, conversationId),
                inArray(surveyResponseTable.participantId, [
                    ...candidateParticipantIds,
                ]),
            ),
        );

    if (responseRows.length === 0) {
        return new Set();
    }

    const responseIds = responseRows.map((response) => response.responseId);
    const answerRows = await db
        .select({
            responseId: surveyAnswerTable.surveyResponseId,
            answerId: surveyAnswerTable.id,
            questionId: surveyAnswerTable.surveyQuestionId,
            answeredQuestionSemanticVersion:
                surveyAnswerTable.answeredQuestionSemanticVersion,
        })
        .from(surveyAnswerTable)
        .where(
            and(
                inArray(surveyAnswerTable.surveyResponseId, responseIds),
                isNull(surveyAnswerTable.deletedAt),
            ),
        );

    const answerIds = answerRows.map((answer) => answer.answerId);
    const answerOptionRows =
        answerIds.length === 0
            ? []
            : await db
                  .select({
                      answerId: surveyAnswerOptionTable.surveyAnswerId,
                      optionSlugId: surveyQuestionOptionTable.slugId,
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
                          inArray(
                              surveyAnswerOptionTable.surveyAnswerId,
                              answerIds,
                          ),
                          isNull(surveyAnswerOptionTable.deletedAt),
                      ),
                  );

    const optionSlugIdsByAnswerId = new Map<number, string[]>();
    for (const answerOption of answerOptionRows) {
        const optionSlugIds =
            optionSlugIdsByAnswerId.get(answerOption.answerId) ?? [];
        optionSlugIds.push(answerOption.optionSlugId);
        optionSlugIdsByAnswerId.set(answerOption.answerId, optionSlugIds);
    }

    const answersByResponseId = new Map<
        number,
        Map<number, SurveyStoredAnswerAnalysisRecord>
    >();
    for (const answer of answerRows) {
        const answersByQuestionId =
            answersByResponseId.get(answer.responseId) ??
            new Map<number, SurveyStoredAnswerAnalysisRecord>();
        answersByQuestionId.set(answer.questionId, {
            answeredQuestionSemanticVersion:
                answer.answeredQuestionSemanticVersion,
            optionSlugIds: optionSlugIdsByAnswerId.get(answer.answerId) ?? [],
        });
        answersByResponseId.set(answer.responseId, answersByQuestionId);
    }

    const eligibleParticipantIds = new Set<string>();
    for (const response of responseRows) {
        const surveyGateStatus = deriveSurveyGateStatusForAnalysis({
            hasSurvey: true,
            questions,
            answersByQuestionId:
                answersByResponseId.get(response.responseId) ??
                new Map<number, SurveyStoredAnswerAnalysisRecord>(),
            withdrawnAt: response.withdrawnAt,
        });
        if (
            isSurveyGateStatusEligibleForAnalysis({
                surveyGateStatus,
            })
        ) {
            eligibleParticipantIds.add(response.participantId);
        }
    }

    return eligibleParticipantIds;
}
