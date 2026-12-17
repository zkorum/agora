import { createQuery } from "@tanstack/svelte-query";

import { linkedSourceCatalogOptions } from "#lib/api/linked-draft.js";
import { projectManagementNavigationOptions } from "#lib/api/project-management-navigation.js";
import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
import { orderedLinkedConversations } from "$logic/agora/linked-conversation.js";

import { getProjectManagementSession } from "./project-management-session.js";

/** Share one pair of signed reads per project, not one order read per card. */
export function createLinkedConversationCatalog(
  getProjectSlugId: () => string,
) {
  const session = getProjectManagementSession();
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    onSessionError: session.reportSessionError,
    locale: getDisplayLocale(),
    projectSlugId: getProjectSlugId(),
  });
  const links = createQuery(() => linkedSourceCatalogOptions(scope));
  const navigation = createQuery(() =>
    projectManagementNavigationOptions(scope),
  );
  const project = $derived(
    !navigation.isError || isTransientReadFailure(navigation.error)
      ? navigation.data
      : undefined,
  );
  const sources = $derived(
    session.userId &&
      project !== null &&
      project?.access !== "moderating" &&
      (!links.isError || isTransientReadFailure(links.error))
      ? links.data
      : undefined,
  );
  const ordered = $derived(
    sources && project?.access === "managing"
      ? orderedLinkedConversations({
          sources,
          conversations: project.conversations,
        })
      : undefined,
  );
  // Retrying a mismatch refreshes two successful reads. Keep Retry in place
  // until both have settled, even if the first reply fixes the mismatch.
  let retrying = $state(false);
  function refresh() {
    return Promise.all([
      links.refetch({ cancelRefetch: false }),
      navigation.refetch({ cancelRefetch: false }),
    ]);
  }
  return {
    refresh,
    // Setup and source attribution don't depend on a position. Only the
    // complete saved order can identify the last eligible project cards.
    get sources() {
      return ordered ?? sources;
    },
    get ordered() {
      return ordered;
    },
    get isPending() {
      return !retrying && links.isPending && links.isFetching;
    },
    get isFetching() {
      return retrying || links.isFetching || navigation.isFetching;
    },
    get isError() {
      return (
        retrying ||
        links.isError ||
        navigation.isError ||
        (!!sources &&
          !!project &&
          !ordered &&
          !links.isFetching &&
          !navigation.isFetching)
      );
    },
    refetch: async () => {
      if (retrying) return;
      retrying = true;
      try {
        await refresh();
      } finally {
        retrying = false;
      }
    },
  };
}
