import { isValidSurveySelection } from "src/shared/surveyChoice";
import type {
  SurveyAnswerDraft,
  SurveyQuestionFormItem,
} from "src/shared/types/zod";
import { zodSurveyAnswerSubmission } from "src/shared/types/zod";

import { isSingleSelectionChoiceQuestion } from "./config";

export function getSurveyWriteIn({
  values,
  optionSlugId,
}: {
  values: SurveyAnswerDraft["optionTextValues"];
  optionSlugId: string;
}): string | undefined {
  return values && Object.hasOwn(values, optionSlugId)
    ? values[optionSlugId]
    : undefined;
}

export function normalizeSurveyAnswer({
  question,
  selectedSingleOptionSlugId,
  selectedMultiOptionSlugIds,
  optionTextValues,
}: {
  question: SurveyQuestionFormItem;
  selectedSingleOptionSlugId: string | null;
  selectedMultiOptionSlugIds: readonly string[];
  optionTextValues: Readonly<Record<string, string>>;
}): SurveyAnswerDraft | undefined {
  const optionSlugIds = isSingleSelectionChoiceQuestion({ question })
    ? selectedSingleOptionSlugId === null
      ? []
      : [selectedSingleOptionSlugId]
    : [...selectedMultiOptionSlugIds];
  if (optionSlugIds.length === 0) return undefined;
  const answer: SurveyAnswerDraft = { questionType: "choice", optionSlugIds };
  const enabled = new Set(
    question.options
      .filter((option) => option.allowsText)
      .map((option) => option.optionSlugId)
  );
  if (enabled.size > 0) {
    // An empty map explicitly clears previously saved text.
    answer.optionTextValues = Object.fromEntries(
      Object.entries(optionTextValues)
        .filter(
          ([id, value]) =>
            enabled.has(id) && optionSlugIds.includes(id) && value.trim() !== ""
        )
        .map(([id, value]) => [id, value.trim()])
    );
  }
  return answer;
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
    leftIds.every((id, index) => id === rightIds[index]) &&
    Object.keys(left.optionTextValues ?? {}).length ===
      Object.keys(right.optionTextValues ?? {}).length &&
    Object.entries(left.optionTextValues ?? {}).every(
      ([id, value]) => right.optionTextValues?.[id] === value
    )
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
    zodSurveyAnswerSubmission.safeParse(answer).success &&
    isValidSurveySelection({
      selected: answer.optionSlugIds,
      available: question.options.map((option) => option.optionSlugId),
      ...question.constraints,
    })
  );
}
