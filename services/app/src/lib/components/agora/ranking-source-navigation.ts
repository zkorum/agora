import { z } from "zod";

import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";
import type { RankingSource } from "$logic/agora/plural-voting.js";

import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import { projectConversationHref } from "./project-conversation-navigation.js";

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
}: {
  survey: ProjectSurvey | undefined;
  pin: QuestionPin | undefined;
}) {
  return (
    pin &&
    survey?.questions.find(
      (q) =>
        q.id === pin.questionId &&
        !q.multiple &&
        (q.semanticVersion ?? 1) === pin.version,
    )
  );
}
const pinSchema = z.object({
  questionId: z.uuid().toLowerCase(),
  version: z.coerce.number().int().positive(),
});
export function surveyQuestionBookmark(url: {
  searchParams: Pick<URLSearchParams, "get">;
}) {
  return pinSchema.safeParse({
    questionId: url.searchParams.get("surveyQuestion"),
    version: url.searchParams.get("surveyVersion"),
  }).data;
}
export function facilitatorQuestionHref({
  projectSlug,
  conversationId,
  source,
}: {
  projectSlug: string;
  conversationId: string;
  source: Exclude<RankingSource, { kind: "mapping" }>;
}) {
  const params = new URLSearchParams({
    surveyQuestion: source.questionId,
    surveyVersion: String(source.version),
  });
  if (source.kind === "projectSurvey")
    return `${localizeHref(resolve("/(agora)/project/[projectSlug]", { projectSlug }))}?${params}#project-survey`;
  params.set("tab", "analysis");
  return `${projectConversationHref({ projectSlug, id: source.kind === "linkedMappingSurvey" ? source.conversationId : conversationId })}?${params}`;
}
