import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { qvResultsOptions } from "./published-qv.js";

it("retires the cached tally in other languages when a participant observes a reopen", async () => {
  const cache = new QueryClient();
  const open = { status: "open", generation: 2 };
  const ready = {
    status: "ready",
    generation: 1,
    calculationId: "f34a43c8-3988-4fb6-a562-37e8c344a6e2",
    capturedAt: "2026-12-10T10:00:00Z",
    participantCount: 12,
    items: [],
  };
  const scope = {
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(ready))
        .mockResolvedValueOnce(Response.json(open)),
    }),
    conversationSlugId: "tally001",
    audience: "participant" as const,
    getUserId: () => undefined,
    onSessionError: vi.fn(),
  };
  const french = qvResultsOptions({ ...scope, locale: "fr" });
  try {
    expect(await cache.query(french)).toEqual(ready);
    await cache.query(qvResultsOptions({ ...scope, locale: "en" }));
    expect(cache.getQueryData(french.queryKey)).toEqual(open);
  } finally {
    cache.clear();
  }
});
