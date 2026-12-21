import {
    acceptsSurveySelection,
    type SurveyQuestionRules,
} from "@/shared-backend/surveyAnswer.js";
import type {
    SurveyQuestionConfig,
    SurveyQuestionFormItem,
    SurveyAnswerSubmission,
} from "@/shared/types/zod.js";
import { answerProgress } from "./answerProgress.js";
import type {
    ActiveSurveyQuestionRecord,
    StoredSurveyAnswer,
} from "../surveyParticipation.js";

export function surveyQuestionToConfig({
    question,
}: {
    question: ActiveSurveyQuestionRecord;
}) {
    return {
        questionSlugId: question.slugId,
        questionText: question.questionText,
        isRequired: question.isRequired,
        displayOrder: question.displayOrder,
        questionType: question.questionType,
        choiceDisplay: question.choiceDisplay,
        isPublicAggregateSuppressionEnabled:
            question.isPublicAggregateSuppressionEnabled,
        constraints: question.constraints,
        options: question.options.map((option) => ({
            optionSlugId: option.slugId,
            optionText: option.optionText,
            allowsText: option.allowsText,
            displayOrder: option.displayOrder,
        })),
    } satisfies SurveyQuestionConfig;
}

export function surveyQuestionRules(
    question: ActiveSurveyQuestionRecord,
): SurveyQuestionRules & { id: number } {
    return {
        id: question.id,
        isRequired: question.isRequired,
        currentSemanticVersion: question.currentSemanticVersion,
        constraints: question.constraints,
        optionSlugIds: question.options.map((option) => option.slugId),
    };
}

export function validateSurveyAnswer({
    question,
    answer,
}: {
    question: ActiveSurveyQuestionRecord;
    answer: SurveyAnswerSubmission;
}): boolean {
    return acceptsSurveySelection({
        question: surveyQuestionRules(question),
        selected: answer.optionSlugIds,
    });
}

export function questionAnswerState({
    question,
    storedAnswer,
    questionSlugId = question.slugId,
}: {
    questionSlugId?: string;
    question: ActiveSurveyQuestionRecord;
    storedAnswer: StoredSurveyAnswer | undefined;
}) {
    return answerProgress({
        questionSlugId,
        question: surveyQuestionRules(question),
        answer: storedAnswer,
    });
}

export function deriveSurveyQuestionFormItem(
    input: Parameters<typeof questionAnswerState>[0] & {
        scope?: "project" | "activity";
    },
): SurveyQuestionFormItem {
    return {
        ...surveyQuestionToConfig({ question: input.question }),
        scope: input.scope ?? "activity",
        ...questionAnswerState(input),
    };
}
