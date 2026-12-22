import type { QueryClient } from "@tanstack/svelte-query";

import { publishedComparisonSetupOptions } from "#lib/api/published-comparison.js";
import type { VisibilityMethod } from "#lib/api/results-visibility.js";
import * as m from "#lib/paraglide/messages.js";
import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
import type { PublishedMethod } from "$logic/agora/published-activity-review.js";

import { managementConversationHref } from "./management-navigation.js";
import type { getProjectManagementSession } from "./project-management-session.js";

export const contributionsId = "contributions";

export function publishedRepair({
  conversationSlugId,
  method,
  cache,
  session,
}: {
  conversationSlugId: string;
  method: PublishedMethod | VisibilityMethod;
  cache: QueryClient;
  session: ReturnType<typeof getProjectManagementSession>;
}) {
  const setup = managementConversationHref(conversationSlugId);
  let message =
    method === "qv" ? m.authoring_qv_min() : m.authoring_repair_activity();
  if (method === "comparisons") {
    // A project card may not have loaded Setup. Don't promise a switch
    // that isn't available on vote-only comparisons.
    const { queryKey } = publishedComparisonSetupOptions({
      conversationSlugId,
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      locale: getDisplayLocale(),
    });
    const current = cache.getQueryData(queryKey);
    if (
      current?.kind !== "comparisons" ||
      !current.participantStatements.supported ||
      !current.canChangeParticipantStatements
    )
      message = m.participant_comparison_not_enough_items();
  }
  return {
    message,
    link: {
      href: method === "qv" ? setup : `${setup}#${contributionsId}`,
      label: m.draft_preview_setup(),
    },
  };
}
