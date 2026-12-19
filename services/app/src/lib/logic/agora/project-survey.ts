import { z } from "zod";

import {
  finalizeSurveyEdit,
  type ProjectSurvey,
  type ProjectSurveyQuestion,
  projectSurveySchema,
} from "../../../../../shared/src/projectSurvey.js";
import { isValidSurveySelection } from "../../../../../shared/src/surveyChoice.js";

export const surveyQuestionSlugIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,8}$/);

/** Decide whether a facilitator must review the impact of a project survey edit. */
export function retainsSurveyCompletion({
  previous,
  next,
}: {
  previous: ProjectSurvey | undefined;
  next: ProjectSurvey | undefined;
}): boolean {
  if (!previous || !next) return false;
  const originals = new Map(previous.questions.map((q) => [q.id, q]));
  return next.questions.every((question) => {
    const original = originals.get(question.id);
    return (
      original !== undefined &&
      (!question.required || original.required) &&
      (original.semanticVersion ?? 1) === (question.semanticVersion ?? 1)
    );
  });
}

export function projectSurveyEditImpact({
  previous,
  next,
}: {
  previous: ProjectSurvey | undefined;
  next: ProjectSurvey | undefined;
}): "retirement" | "review" | undefined {
  if (!previous) return;
  const nextQuestions = new Map(
    next?.questions.map((question) => [question.id, question]),
  );
  if (
    previous.questions.some((question) => {
      const current = nextQuestions.get(question.id);
      if (!current) return true;
      const options = new Set(current.options.map(({ id }) => id));
      return question.options.some(({ id }) => !options.has(id));
    })
  )
    return "retirement";
  if (
    next &&
    !retainsSurveyCompletion({
      previous,
      next: finalizeSurveyEdit({ confirmedSurvey: previous, survey: next }),
    })
  )
    return "review";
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
