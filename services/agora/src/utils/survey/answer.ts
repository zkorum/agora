import { isValidSurveySelection } from "src/shared/surveyChoice";
import type {
  SurveyAnswerDraft,
  SurveyQuestionFormItem,
} from "src/shared/types/zod";

import { isSingleSelectionChoiceQuestion } from "./config";

export function normalizeSurveyAnswer({
  question,
  selectedSingleOptionSlugId,
  selectedMultiOptionSlugIds,
}: {
  question: SurveyQuestionFormItem;
  selectedSingleOptionSlugId: string | null;
  selectedMultiOptionSlugIds: readonly string[];
}): SurveyAnswerDraft | undefined {
  const optionSlugIds = isSingleSelectionChoiceQuestion({ question })
    ? selectedSingleOptionSlugId === null
      ? []
      : [selectedSingleOptionSlugId]
    : [...selectedMultiOptionSlugIds];
  if (optionSlugIds.length === 0) return undefined;
  return { questionType: "choice", optionSlugIds };
}

export function areSurveyAnswersEqual({
  left,
  right,
}: {
  left: SurveyAnswerDraft | undefined;
  right: SurveyAnswerDraft | undefined;
}): boolean {
  if (left === undefined || right === undefined) return left === right;
  const leftIds = [...left.optionSlugIds].sort();
  const rightIds = [...right.optionSlugIds].sort();
  return (
    leftIds.length === rightIds.length &&
    leftIds.every((id, index) => id === rightIds[index])
  );
}

export function isSurveyAnswerSubmittable({
  question,
  answer,
}: {
  question: SurveyQuestionFormItem;
  answer: SurveyAnswerDraft | undefined;
}): boolean {
  return (
    answer !== undefined &&
    isValidSurveySelection({
      selected: answer.optionSlugIds,
      available: question.options.map((option) => option.optionSlugId),
      ...question.constraints,
    })
  );
}
