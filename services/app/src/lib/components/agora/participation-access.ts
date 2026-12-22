import type { QueryClient, QueryFilters } from "@tanstack/svelte-query";
import { createContext } from "svelte";

import { ParticipantRestrictedError } from "#lib/api/api-request-error.js";
import type {
  ConversationPage,
  ConversationPageRead,
} from "#lib/api/conversation-page-query.js";
import { forgetParticipationStatus } from "#lib/api/participation-onboarding.js";

export const [getParticipationAccess, setParticipationAccess] = createContext<{
  readonly restriction: ConversationPage["participationRestriction"];
  readonly canContribute: boolean;
  readonly canVote: boolean;
  readonly canAnswerSurvey: boolean;
  readonly notice: string | undefined;
  reportRestriction(error: unknown): boolean;
}>();

export function applyRestriction({
  cache,
  userId,
  conversationSlugId,
  error,
}: {
  cache: QueryClient;
  userId: string | undefined;
  conversationSlugId: string;
  error: unknown;
}) {
  if (!userId || !(error instanceof ParticipantRestrictedError)) return false;
  forgetParticipationStatus({ cache, conversationSlugId });
  const pages = {
    predicate: ({ meta, queryKey: [key, first, second] }) =>
      meta?.privateResultsUserId === userId &&
      ((key === "conversation-page" && first === conversationSlugId) ||
        (key === "branded-conversation-page" && second === conversationSlugId)),
  } satisfies QueryFilters;
  void cache.cancelQueries(pages);
  cache.setQueriesData<ConversationPageRead>(pages, (page) => {
    if (
      page?.kind !== "available" ||
      page.conversation.participationRestriction === "all"
    )
      return;
    return {
      ...page,
      conversation: {
        ...page.conversation,
        participationRestriction: error.restriction,
      },
    };
  });
  void cache.invalidateQueries({ ...pages, refetchType: "none" });
  return true;
}
