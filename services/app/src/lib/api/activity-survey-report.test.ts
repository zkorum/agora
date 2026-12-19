import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { activitySurveyReportOptions } from "./activity-survey-report.js";
import { createApiClient } from "./create-api-client.js";

it("stops polling on denial and resumes for a pending tally after reconnect", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(
      Response.json({ kind: "unavailable", reason: "no_tally" }),
    );
  const cache = new QueryClient();
  const options = activitySurveyReportOptions({
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch,
    }),
    conversationSlugId: "activity",
    audience: "participant",
    locale: "en",
  });
  const observer = new QueryObserver(cache, options);
  const unsubscribe = observer.subscribe(vi.fn());
  try {
    const query = observer.getCurrentQuery();
    const interval = options.refetchInterval;
    if (typeof interval !== "function")
      throw new Error("Expected report polling");
    await vi.waitFor(() => {
      expect(query.state.data).toEqual({ kind: "unavailable" });
    });
    expect(interval(query)).toBe(false);
    query.onOnline();
    await vi.waitFor(() => {
      expect(interval(query)).toBe(15000);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
    cache.clear();
  }
});
