import { createQuery } from "@tanstack/svelte-query";

import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
import {
  projectInvitationMatchBatch,
  projectInvitationMatchQueryOptions,
} from "#lib/api/project-invitation-match-query.js";
import { showReadRetry } from "#lib/api/safe-read-retry.js";
import { browser } from "$app/env";
import { participantProjectHref } from "$logic/agora/participant-paths.js";

import type { createParticipationHistory } from "./participation-history.svelte.js";

export function createProjectInvitationMatches({
  history,
  active,
}: {
  history: () => ReturnType<typeof createParticipationHistory>["current"];
  active: () => boolean;
}) {
  const client = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  const batch = $derived.by(() => {
    if (!browser || !active()) return undefined;
    const { entries, matchScope } = history();
    if (matchScope === undefined) return undefined;
    const conversationSlugIds: string[] = [];
    const projectInvitationAddresses: string[] = [];
    for (const entry of entries) {
      if (
        "projectInvitationAddress" in entry &&
        entry.projectInvitationAddress.startsWith("p_")
      )
        projectInvitationAddresses.push(entry.projectInvitationAddress);
      if (
        "conversationSlugId" in entry &&
        entry.projectTitle &&
        !entry.publicProjectSlug
      )
        conversationSlugIds.push(entry.conversationSlugId);
    }
    if (!conversationSlugIds.length || !projectInvitationAddresses.length)
      return undefined;
    return projectInvitationMatchBatch(matchScope, {
      conversationSlugIds: conversationSlugIds.sort(),
      projectInvitationAddresses: projectInvitationAddresses.sort(),
    });
  });
  const query = createQuery(() =>
    projectInvitationMatchQueryOptions({ client, batch }),
  );
  return {
    get failed() {
      return batch !== undefined && showReadRetry(query);
    },
    get fetching() {
      return query.isFetching;
    },
    retry: () => {
      if (batch !== undefined) void query.refetch();
    },
    projectHref: (conversationSlugId: string) => {
      const { data } = query;
      if (!data || data.fingerprint !== batch?.fingerprint) return undefined;
      const address = data.matches.find(
        (match) => match.conversationSlugId === conversationSlugId,
      )?.projectInvitationAddress;
      return address && participantProjectHref(address);
    },
  };
}
