/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { isValidSurveySelection } from "@/shared/surveyChoice.js";
import type { SurveyQuestionConstraints } from "@/shared/types/zod.js";

export interface SurveyQuestionRules {
    currentSemanticVersion: number;
    isRequired: boolean;
    constraints: SurveyQuestionConstraints;
    optionSlugIds: readonly string[];
}

export interface SavedSurveyAnswer {
    answeredQuestionSemanticVersion: number;
    optionSlugIds: string[];
    optionTextValues?: Record<string, string>;
}

export function acceptsSurveySelection({
    question,
    selected,
}: {
    question: SurveyQuestionRules;
    selected: readonly string[];
}): boolean {
    return isValidSurveySelection({
        selected,
        available: question.optionSlugIds,
        ...question.constraints,
    });
}

export function surveyAnswerState({
    question,
    answer,
}: {
    question: SurveyQuestionRules;
    answer: SavedSurveyAnswer | undefined;
}): "missing" | "needs_update" | "skipped" | "answered" {
    if (!answer) return "missing";
    if (
        answer.answeredQuestionSemanticVersion !==
        question.currentSemanticVersion
    ) {
        return "needs_update";
    }
    if (!question.isRequired && !answer.optionSlugIds.length) return "skipped";
    return acceptsSurveySelection({ question, selected: answer.optionSlugIds })
        ? "answered"
        : "needs_update";
}

export function meetsSurveyRequirements({
    questions,
    answersByQuestionId,
    withdrawn,
}: {
    questions: readonly (SurveyQuestionRules & { id: number })[];
    answersByQuestionId: ReadonlyMap<number, SavedSurveyAnswer>;
    withdrawn: boolean;
}): boolean {
    return (
        !withdrawn &&
        questions.every(
            (question) =>
                !question.isRequired ||
                surveyAnswerState({
                    question,
                    answer: answersByQuestionId.get(question.id),
                }) === "answered",
        )
    );
}
