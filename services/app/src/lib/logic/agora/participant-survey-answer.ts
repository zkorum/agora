import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
import {
  isPostgresText,
  MAX_LENGTH_SURVEY_WRITE_IN,
} from "../../../../../shared/src/shared.js";
import type { SurveyAnswerSubmission } from "../../../../../shared/src/types/zod.js";
import { isProjectSurveyAnswerComplete } from "./project-survey.js";

export const surveyOptionTextLimit = MAX_LENGTH_SURVEY_WRITE_IN;

export interface ParticipantSurveyAnswer {
  selected: string[];
  geographicLabel?: string;
  optionTextValues: Record<string, string>;
}

export function surveyOptionText({
  id,
  values,
}: {
  id: string;
  values: Record<string, string> | undefined;
}) {
  return values && Object.hasOwn(values, id) ? values[id] : undefined;
}

export function surveyAnswerDraft({
  question,
  selected,
  geographicLabel,
  optionTextValues = {},
}: {
  question: ProjectSurveyQuestion;
  selected: string[];
  geographicLabel?: string;
  optionTextValues?: Record<string, string>;
}): ParticipantSurveyAnswer {
  const selectedIds = new Set(selected);
  return {
    selected: [...selected],
    ...(question.geography?.resolved && selected.length && geographicLabel
      ? { geographicLabel }
      : {}),
    optionTextValues: Object.fromEntries(
      question.options
        .filter(
          ({ id, allowsText }) =>
            allowsText &&
            selectedIds.has(id) &&
            Object.hasOwn(optionTextValues, id),
        )
        .map(({ id }) => [id, optionTextValues[id]]),
    ),
  };
}

export function validSurveyOptionText(value: string) {
  return value.length <= surveyOptionTextLimit && isPostgresText(value);
}

export function surveyAnswerIssue({
  question,
  answer,
}: {
  question: ProjectSurveyQuestion;
  answer: ParticipantSurveyAnswer;
}): "selection" | "text" | undefined {
  if (
    !isProjectSurveyAnswerComplete({
      question,
      selectedOptionIds: answer.selected,
    })
  )
    return "selection";
  if (!Object.values(answer.optionTextValues).every(validSurveyOptionText))
    return "text";
}

export function savedSurveyAnswer({
  selected,
  geographicLabel,
  optionTextValues,
}: ParticipantSurveyAnswer): ParticipantSurveyAnswer {
  return {
    selected: [...selected],
    ...(geographicLabel ? { geographicLabel } : {}),
    optionTextValues: Object.fromEntries(
      Object.entries(optionTextValues)
        .map(([id, value]): [string, string] => [id, value.trim()])
        .filter(([, value]) => value.length > 0),
    ),
  };
}

export function matchesSurveyAnswer({
  expected,
  actual,
}: {
  expected: ParticipantSurveyAnswer;
  actual:
    | Pick<SurveyAnswerSubmission, "optionSlugIds" | "optionTextValues">
    | undefined;
}) {
  return (
    actual?.optionSlugIds.length === expected.selected.length &&
    expected.selected.every((id) => actual.optionSlugIds.includes(id)) &&
    Object.keys(actual.optionTextValues ?? {}).length ===
      Object.keys(expected.optionTextValues).length &&
    Object.entries(expected.optionTextValues).every(
      ([id, value]) => actual.optionTextValues?.[id] === value,
    )
  );
}
