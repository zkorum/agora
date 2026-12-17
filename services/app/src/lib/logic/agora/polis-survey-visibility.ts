import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "../../../../../shared/src/shared.js";
import type { SurveyAnalysisQuestion } from "./survey-analysis.js";

type Visibility = "hidden" | "protect-small-counts" | "full";
export type SurveyVisibility = (question: SurveyAnalysisQuestion) => Visibility;

/** Match historical choices by ordered labels: the analysis frame has no option IDs. */
export function participantSurveyVisibility(
  questions: readonly ProjectSurveyQuestion[],
): SurveyVisibility {
  const configured = new Map<string, ProjectSurveyQuestion | undefined>();
  for (const question of questions) {
    // The frame cannot disambiguate IDs reused across project and activity surveys.
    configured.set(
      question.id,
      configured.has(question.id) ? undefined : question,
    );
  }
  return ({ id, choices, semanticVersion }) => {
    const question = configured.get(id);
    if (
      !question ||
      (question.semanticVersion ?? 1) !== (semanticVersion ?? 1) ||
      question.options.length !== choices.length ||
      !question.options.every((option, i) => option.label === choices[i])
    )
      return "hidden";
    return question.isPublicAggregateSuppressionEnabled
      ? "protect-small-counts"
      : "full";
  };
}

export function hasSmallPublicSurveyCount(counts: readonly number[]): boolean {
  return counts.some(
    (n) => n > 0 && n < PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
  );
}
