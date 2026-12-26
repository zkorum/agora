import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import {
  refreshAfterSourceClose,
  refreshLiveReportQueries,
  resetActivityReports,
} from "#lib/api/activity-report-cache.js";
import { activitySurveyReportKey } from "#lib/api/activity-survey-report.js";
import { ApiRequestError } from "#lib/api/api-request-error.js";
import { comparisonReportKey } from "#lib/api/comparison-report.js";
import { projectManagementOverviewKey } from "#lib/api/project-management-overview.js";
import { safeReadRetry } from "#lib/api/safe-read-retry.js";

import { createLiveRefresh, subscribeToReport } from "./live-refresh.js";

it("refreshes a published draft's source without assuming this editor closed it", () => {
  const cache = new QueryClient();
  const key = [projectManagementOverviewKey, "manager", "project"];
  const source = { conversationSlugId: "garden01", status: "open" };
  const overview = { pages: [{ conversations: [source] }], pageParams: [null] };
  cache.setQueryData(key, overview);
  refreshAfterSourceClose({
    cache,
    userId: "manager",
    projectSlugId: "project",
    source: { id: source.conversationSlugId, conversationType: "gathering" },
  });
  expect(cache.getQueryState(key)?.isInvalidated).toBe(true);
  expect(cache.getQueryData(key)).toEqual(overview);
  cache.clear();
});

it.each([
  { status: 429, method: "comparisons", key: comparisonReportKey },
  { status: 503, method: "survey", key: activitySurveyReportKey },
] as const)(
  "reads $method once per reset and respects HTTP $status through a stream gap",
  async ({ status, method, key }) => {
    vi.useFakeTimers();
    const source = Object.assign(new EventTarget(), {
      readyState: 0,
      close: vi.fn(),
    });
    vi.stubGlobal(
      "EventSource",
      vi.fn().mockImplementation(function () {
        return source;
      }),
    );
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
    );
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("navigator", { onLine: true });
    const cache = new QueryClient();
    const conversationSlugId = "activity";
    const queryKey = [key, conversationSlugId, "participant"];
    const initial = Promise.withResolvers<string>();
    const read = vi
      .fn(() => Promise.resolve("current"))
      .mockReturnValueOnce(initial.promise);
    const observer = new QueryObserver(cache, {
      queryKey,
      queryFn: read,
      ...safeReadRetry,
    });
    const stop = observer.subscribe(vi.fn());
    const liveRefresh = createLiveRefresh({
      getApiOrigin: () => "https://api.example",
      onReportInvalidation: (event) =>
        void resetActivityReports({ cache, ...event }),
    });
    const unsubscribe = subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method,
      refresh: () => refreshLiveReportQueries({ cache, filters: { queryKey } }),
    });
    const refreshSettings = vi.fn<() => Promise<void>>().mockResolvedValue();
    const stopSettings = subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "survey-settings",
      refresh: refreshSettings,
    });
    function ready(lastEventId = "") {
      source.dispatchEvent(
        new MessageEvent("subscription_ready", {
          data: JSON.stringify({
            topics: ["conversation:activity"],
            timestamp: Date.now(),
          }),
          lastEventId,
        }),
      );
    }
    try {
      await vi.advanceTimersByTimeAsync(0);
      ready();
      await vi.advanceTimersByTimeAsync(300);
      expect(read).toHaveBeenCalledOnce();
      expect(refreshSettings).not.toHaveBeenCalled();
      initial.resolve("current");
      await vi.advanceTimersByTimeAsync(0);
      read.mockRejectedValueOnce(
        new ApiRequestError({
          kind: "http",
          status,
          retryAfter:
            status === 429 ? "30" : new Date(Date.now() + 30_000).toUTCString(),
        }),
      );
      source.dispatchEvent(new Event("error"));
      ready("delivery:1");
      await vi.advanceTimersByTimeAsync(300);
      expect(read).toHaveBeenCalledTimes(2);
      expect(observer.getCurrentResult().data).toBe("current");
      source.dispatchEvent(new Event("error"));
      ready();
      await vi.advanceTimersByTimeAsync(300);
      expect(observer.getCurrentResult().data).toBeUndefined();
      expect(observer.getCurrentResult().isError).toBe(true);
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(30_000);
      source.dispatchEvent(new Event("error"));
      ready("delivery:2");
      await vi.advanceTimersByTimeAsync(300);
      expect(read).toHaveBeenCalledTimes(3);
      expect(observer.getCurrentResult().data).toBe("current");
      source.dispatchEvent(new Event("error"));
      ready();
      await vi.advanceTimersByTimeAsync(300);
      expect(read).toHaveBeenCalledTimes(4);
      source.dispatchEvent(new Event("error"));
      ready("delivery:3");
      source.dispatchEvent(
        new MessageEvent("resync_required", {
          data: JSON.stringify({
            cursor: "delivery:3",
            reason: "replay_limit",
          }),
        }),
      );
      await vi.advanceTimersByTimeAsync(300);
      expect(read).toHaveBeenCalledTimes(5);
      source.dispatchEvent(
        new MessageEvent("comparison_items_updated", {
          data: JSON.stringify({ conversationSlugId, timestamp: Date.now() }),
        }),
      );
      await vi.advanceTimersByTimeAsync(300);
      expect(read).toHaveBeenCalledTimes(6);
      expect(refreshSettings).toHaveBeenCalledTimes(6);
    } finally {
      stopSettings?.();
      unsubscribe?.();
      liveRefresh.dispose();
      stop();
      cache.clear();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  },
);
