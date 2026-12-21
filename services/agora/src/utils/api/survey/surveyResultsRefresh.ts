import type { QueryClient } from "@tanstack/vue-query";

import { isLiveSurveyResultsQueryKey } from "./surveyQueryKeys";

export function createSurveyResultsRefresher(queryClient: QueryClient) {
  const pending = new Map<
    string,
    { queued: boolean; includeCheckpoints: boolean }
  >();

  return async function refreshSurveyResults({
    conversationSlugId,
    includeCheckpoints = false,
  }: {
    conversationSlugId: string;
    includeCheckpoints?: boolean;
  }): Promise<void> {
    const current = pending.get(conversationSlugId);
    if (current) {
      // Let this read finish even if publications arrive faster than the network.
      current.queued = true;
      current.includeCheckpoints ||= includeCheckpoints;
      return;
    }

    const refresh = { queued: false, includeCheckpoints };
    pending.set(conversationSlugId, refresh);
    try {
      do {
        const all = refresh.includeCheckpoints;
        refresh.queued = false;
        refresh.includeCheckpoints = false;
        const filters = {
          queryKey: ["survey-results-aggregated", conversationSlugId],
          predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
            all || isLiveSurveyResultsQueryKey({ queryKey, conversationSlugId }),
        };
        // Invalidating alone can reuse a pre-publication request with no data.
        await queryClient.cancelQueries(filters);
        await queryClient.invalidateQueries(filters);
      } while (refresh.queued);
    } finally {
      pending.delete(conversationSlugId);
    }
  };
}
