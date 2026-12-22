import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { qvResultsOptions } from "./published-qv.js";

it.each([
  { status: "open", generation: 2 },
  { status: "restricted", reason: "facilitators_only" },
])(
  "retires the unsigned tally after a signed reader observes $status",
  async (result) => {
    const cache = new QueryClient();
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
          .mockResolvedValueOnce(Response.json(ready))
          .mockResolvedValueOnce(Response.json(result)),
      }),
      conversationSlugId: "tally001",
      audience: "participant" as const,
    };
    const french = qvResultsOptions({ ...scope, locale: "fr" });
    const signed = {
      ...scope,
      getUserId: () => "reader",
      onSessionError: vi.fn(),
    };
    const signedFrench = qvResultsOptions({ ...signed, locale: "fr" });
    try {
      expect(await cache.query(french)).toEqual(ready);
      expect(await cache.query(signedFrench)).toEqual(ready);
      await cache.query(qvResultsOptions({ ...signed, locale: "en" }));
      expect(cache.getQueryData(french.queryKey)).toEqual(result);
      expect(cache.getQueryData(signedFrench.queryKey)).toEqual(result);
    } finally {
      cache.clear();
    }
  },
);
