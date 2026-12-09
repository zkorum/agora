import type {
  ProjectSurvey,
  ProjectSurveyQuestion,
} from "../../../../../shared/src/projectSurvey.js";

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

export function isProjectSurveyAnswerComplete({
  question,
  selectedOptionIds,
}: {
  question: ProjectSurveyQuestion;
  selectedOptionIds: readonly string[];
}): boolean {
  const count = selectedOptionIds.length;
  if (count === 0) return !question.required;
  const maximum = question.multiple
    ? (question.maxSelections ?? question.options.length)
    : 1;
  if (count < question.minSelections || count > maximum) return false;

  const unmatched = new Set(selectedOptionIds);
  if (unmatched.size !== count) return false;
  for (const option of question.options) {
    unmatched.delete(option.id);
    if (unmatched.size === 0) return true;
  }
  return false;
}

/** Match the Auto display in the Vue survey renderer. */
export function useSurveyChoiceDropdown(optionCount: number): boolean {
  return optionCount > 8;
}
