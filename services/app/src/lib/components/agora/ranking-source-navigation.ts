import { z } from "zod";

import type { RankingSource } from "$logic/agora/plural-voting.js";
import { surveyQuestionSlugIdSchema } from "$logic/agora/project-survey.js";

import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";

type QuestionPin = Pick<
  Exclude<RankingSource, { kind: "mapping" }>,
  "questionId" | "version"
>;
export type SourceDestination =
  | { kind: "link"; href: string }
  | { kind: "answer"; selected: readonly string[] | undefined };
export type ResolveRankingSource = (
  source: RankingSource,
) => SourceDestination | undefined;

export function pinnedQuestion({
  survey,
  pin,
  questionSlugIds,
}: {
  survey: ProjectSurvey | undefined;
  pin: QuestionPin | undefined;
  questionSlugIds?: Readonly<Record<string, string>>;
}) {
  return (
    pin &&
    survey?.questions.find(
      (q) =>
        (q.id === pin.questionId ||
          questionSlugIds?.[q.id] === pin.questionId) &&
        !q.multiple &&
        (q.semanticVersion ?? 1) === pin.version,
    )
  );
}
const pinSchema = z.object({
  questionId: surveyQuestionSlugIdSchema,
  version: z.coerce.number().int().positive(),
});
// An invalid or expired pin still opens Settings to explain why it can't
// focus a question. Only surveyQuestionBookmark can supply a usable pin.
export function hasSurveyQuestionBookmark(url: {
  searchParams: Pick<URLSearchParams, "has">;
}) {
  return (
    url.searchParams.has("surveyQuestion") ||
    url.searchParams.has("surveyVersion")
  );
}
export function surveyQuestionBookmark(url: {
  searchParams: Pick<URLSearchParams, "getAll">;
}) {
  const questions = url.searchParams.getAll("surveyQuestion");
  const versions = url.searchParams.getAll("surveyVersion");
  if (questions.length !== 1 || versions.length !== 1) return;
  return pinSchema.safeParse({
    questionId: questions[0],
    version: versions[0],
  }).data;
}
