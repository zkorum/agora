import type { QueryClient } from "@tanstack/vue-query";
import { type EventBusKey, useEventBus } from "@vueuse/core";
import { isAxiosError } from "axios";
import { type MaybeRefOrGetter, toValue } from "vue";

// Only use for public results reads. The legacy endpoints return 403 for
// both visibility policies, without telling Vue which policy is in effect.
export function isCommunityResultsRestricted(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 403;
}

const resultsReset: EventBusKey<string> = Symbol("community-results-reset");

export function onCommunityResultsReset({
  conversationSlugId,
  reset,
}: {
  conversationSlugId: MaybeRefOrGetter<string | undefined>;
  reset: (slug: string) => void;
}) {
  useEventBus(resultsReset).on((slug) => {
    if (slug === toValue(conversationSlugId)) reset(slug);
  });
}

export const analysisFamilies: ReadonlySet<string> = new Set([
  "analysis",
  "analysisCheckpoints",
  "analysisFrameManifest",
  "analysisFrameContent",
  "analysisFrameGroupLabels",
]);

const resultFamilies = new Set([
  ...analysisFamilies,
  "survey-results-aggregated",
  "ranking-stats-checkpoints",
  "comments",
]);

export function resetCommunityResults({
  queryClient,
  conversationSlugId,
}: {
  queryClient: QueryClient;
  conversationSlugId: string;
}): void {
  // Invalidation alone retains stale results when the refetch returns 403.
  // Reset inactive checkpoints too, then discard locally paused frames.
  void queryClient.resetQueries({
    predicate: ({ queryKey }) => {
      const [family, slug] = queryKey;
      if (family === "opinionTarget")
        return queryKey.at(-1) === conversationSlugId;
      return (
        slug === conversationSlugId &&
        typeof family === "string" &&
        resultFamilies.has(family)
      );
    },
  });
  useEventBus(resultsReset).emit(conversationSlugId);
}
