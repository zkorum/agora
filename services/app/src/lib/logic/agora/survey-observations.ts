import { readObservation } from "./observation.js";
import type { PolisOpinionGroup } from "./polis-analysis.js";
import {
  hasSmallPublicSurveyCount,
  type SurveyVisibility,
} from "./polis-survey-visibility.js";
import type { SurveyAnalysisQuestion } from "./survey-analysis.js";

export type SurveyObservation = {
  readonly id: string;
  readonly title: string;
} & (
  | { readonly kind: "unavailable" | "suppressed" }
  | {
      readonly kind: "available";
      readonly total?: number;
      readonly answers: readonly {
        readonly id?: string;
        readonly label: string;
        readonly count?: number;
        readonly percent?: number;
      }[];
    }
);

export function surveyObservations({
  survey,
  group,
  visibility,
}: {
  survey: readonly SurveyAnalysisQuestion[];
  group: Pick<PolisOpinionGroup, "surveyCounts"> | undefined;
  visibility: SurveyVisibility;
}) {
  return survey.flatMap<SurveyObservation>((question) => {
    const policy = visibility(question);
    if (policy === "hidden") return [];
    const { id, title, choices } = question;
    const counts = group
      ? readObservation({ series: group.surveyCounts, id })
      : question.counts;
    if (counts?.length !== choices.length)
      return [{ id, title, kind: "unavailable" }];
    if (policy === "protect-small-counts" && hasSmallPublicSurveyCount(counts))
      return [{ id, title, kind: "suppressed" }];
    // For multiple choice a respondent can contribute to more than one count.
    // An activity-wide respondent count can't be used for a single group.
    const respondents = group ? undefined : question.respondentCount;
    const total = respondents ?? counts.reduce((sum, count) => sum + count, 0);
    return [
      {
        id,
        title,
        kind: "available",
        total,
        answers: choices.map((label, i) => ({
          label,
          count: counts[i],
          percent: total === 0 ? 0 : Math.round((100 * counts[i]) / total),
        })),
      },
    ];
  });
}
