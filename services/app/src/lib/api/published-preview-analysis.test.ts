import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { publishedPreviewAnalysisOptions } from "./published-preview-analysis.js";

it("does not copy public reports after visibility is narrowed in Setup", async () => {
  const cache = new QueryClient();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch,
  });
  try {
    const snapshot = await cache.query(
      publishedPreviewAnalysisOptions({
        client,
        method: "mapping",
        locale: "en",
        conversationSlugId: "garden",
        closed: false,
        visibility: "while_closed",
      }),
    );
    expect(snapshot).toEqual({ kind: "restricted", reason: "while_closed" });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    cache.clear();
  }
});

it("discards an admitted timeline if a later participant read reports a restriction", async () => {
  const cache = new QueryClient();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({
        kind: "report",
        method: "pairwise",
        isClosed: false,
        checkpoints: [],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ kind: "restricted", reason: "facilitators_only" }),
    );
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch,
  });
  try {
    const result = await cache.query(
      publishedPreviewAnalysisOptions({
        client,
        method: "comparisons",
        locale: "en",
        conversationSlugId: "garden",
        closed: false,
        visibility: "everyone",
      }),
    );
    expect(result).toEqual({ kind: "restricted", reason: "facilitators_only" });
    expect(
      fetch.mock.calls.map(
        ([request]) =>
          new URL(request instanceof Request ? request.url : request).pathname,
      ),
    ).toEqual([
      "/api/v1/conversation/participant/comparisons/report",
      "/api/v1/conversation/participant/survey/report",
    ]);
  } finally {
    cache.clear();
  }
});
