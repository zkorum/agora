import { z } from "zod";

import {
  type ProjectSurvey,
  type ProjectSurveyQuestion,
  projectSurveySchema,
  surveyChoiceConfig,
} from "../../../../../shared/src/projectSurvey.js";
import {
  isValidSurveySelection,
  surveyImpact,
} from "../../../../../shared/src/surveyChoice.js";
import {
  geographicOptionId,
  outsideGeographicId,
} from "../../../../../shared/src/surveyGeography.js";

export const surveyQuestionSlugIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,8}$/);

export function projectSurveyEditImpact({
  previous,
  next,
}: {
  previous: ProjectSurvey | undefined;
  next: ProjectSurvey | undefined;
}) {
  const questions = (survey: ProjectSurvey | undefined) =>
    survey?.questions.map((q) => ({
      questionSlugId: q.id,
      ...surveyChoiceConfig(q),
    })) ?? [];
  return surveyImpact({
    scope: "project",
    previous: questions(previous),
    next: questions(next),
  });
}

export function projectSurveysMatch({
  from,
  to,
}: {
  from: ProjectSurvey | undefined;
  to: ProjectSurvey | undefined;
}) {
  if (!from || !to) return from === to;
  // Legacy activity definitions can contain choices that today's editor
  // rejects. A valid correction must still be stageable.
  const baseline = projectSurveySchema.safeParse(from);
  return (
    baseline.success &&
    JSON.stringify(baseline.data) ===
      JSON.stringify(projectSurveySchema.parse(to))
  );
}

export function isProjectSurveyAnswerComplete({
  question,
  selectedOptionIds,
}: {
  question: ProjectSurveyQuestion;
  selectedOptionIds: readonly string[];
}): boolean {
  if (!selectedOptionIds.length) return !question.required;
  if (question.geography?.resolved)
    return (
      selectedOptionIds.length === 1 &&
      geographicOptionId.safeParse(selectedOptionIds[0]).success &&
      (selectedOptionIds[0] !== outsideGeographicId ||
        question.geography.outside)
    );
  return isValidSurveySelection({
    selected: selectedOptionIds,
    available: question.options.map(({ id }) => id),
    minSelections: question.minSelections,
    maxSelections: question.multiple ? question.maxSelections : 1,
  });
}

/** Match the Auto display in the Vue survey renderer. */
export function useSurveyChoiceDropdown(optionCount: number): boolean {
  return optionCount > 8;
}
