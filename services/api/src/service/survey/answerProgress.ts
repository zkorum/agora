import {
    surveyAnswerState,
    type SurveyQuestionRules,
} from "@/shared-backend/surveyAnswer.js";
import type { SurveyAnswerDraft } from "@/shared/types/zod.js";
import type { StoredSurveyAnswer } from "../surveyParticipation.js";

export function markWithdrawalConfirmation({
    questions,
    answersByQuestionId,
}: {
    questions: readonly (SurveyQuestionRules & { id: number })[];
    answersByQuestionId: ReadonlyMap<number, StoredSurveyAnswer>;
}) {
    const last = questions.at(-1);
    const answer = last && answersByQuestionId.get(last.id);
    if (!answer) return;
    for (const question of questions) {
        const state = surveyAnswerState({
            question,
            answer: answersByQuestionId.get(question.id),
        });
        if (state !== "answered" && state !== "skipped") return;
    }
    answer.requiresConfirmation = true;
}

export function hasCompletedQuestion(question: {
    isCurrentAnswerValid: boolean;
    isPassed: boolean;
}) {
    return question.isCurrentAnswerValid || question.isPassed;
}

export function answerProgress({
    questionSlugId,
    question,
    answer,
}: {
    questionSlugId: string;
    question: SurveyQuestionRules;
    answer: Omit<StoredSurveyAnswer, "answerId"> | undefined;
}) {
    const state = surveyAnswerState({ question, answer });
    const needsConfirmation = answer?.requiresConfirmation === true;
    const currentAnswer: SurveyAnswerDraft | undefined =
        answer && state === "answered"
            ? {
                  questionType: "choice",
                  optionSlugIds: answer.optionSlugIds,
                  optionTextValues: answer.optionTextValues,
              }
            : undefined;
    return {
        questionSlugId,
        isRequired: question.isRequired,
        currentSemanticVersion: question.currentSemanticVersion,
        answeredQuestionSemanticVersion:
            state === "needs_update"
                ? undefined
                : answer?.answeredQuestionSemanticVersion,
        isPassed: state === "skipped" && !needsConfirmation,
        isMissingRequired: question.isRequired && state === "missing",
        isStale: state === "needs_update" || needsConfirmation,
        isCurrentAnswerValid: state === "answered" && !needsConfirmation,
        currentAnswer,
    };
}
