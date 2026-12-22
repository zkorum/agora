import { QueryClient, QueryObserver } from "@tanstack/vue-query";
import { expect, it, vi } from "vitest";

import { createSurveyResultsRefresher } from "./surveyResultsRefresh";

it("replaces the first stale survey read and makes progress during a burst", async () => {
  const queryClient = new QueryClient();
  const refresh = createSurveyResultsRefresher(queryClient);
  const conversationSlugId = "conv1234";
  const family = ["survey-results-aggregated", conversationSlugId, undefined];
  const queryKey = [...family, undefined];
  const checkpoint = [...family, 42];
  queryClient.setQueryData(checkpoint, 7);
  const first = Promise.withResolvers<number>();
  const second = Promise.withResolvers<number>();
  const latest = Promise.withResolvers<number>();
  const read = vi
    .fn<() => Promise<number>>()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValue(latest.promise);
  const observer = new QueryObserver(queryClient, {
    queryKey,
    queryFn: read,
    staleTime: 30_000,
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    const pending = refresh({ conversationSlugId });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    first.resolve(9);
    await refresh({ conversationSlugId });
    await refresh({ conversationSlugId });
    second.resolve(4);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    expect(queryClient.getQueryData(queryKey)).toBe(4);
    latest.resolve(5);
    await pending;
    expect(queryClient.getQueryData(queryKey)).toBe(5);
    expect(queryClient.getQueryState(checkpoint)?.isInvalidated).toBe(false);
    await refresh({ conversationSlugId, includeCheckpoints: true });
    expect(queryClient.getQueryState(checkpoint)?.isInvalidated).toBe(true);
  } finally {
    unsubscribe();
    queryClient.clear();
  }
});
