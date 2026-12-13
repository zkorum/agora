import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  type PublishedComparisonSetup,
  publishedComparisonSetupOptions,
} from "./published-comparison.js";

it("a denied pre-save read clears Setup across locales and a late read cannot restore it", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return late.promise;
      })
      .mockResolvedValueOnce(new Response(null, { status: 404 })),
  });
  const scope = {
    client,
    conversationSlugId: "activity",
    getUserId: () => "facilitator",
    onSessionError: vi.fn(),
  };
  const english = publishedComparisonSetupOptions({ ...scope, locale: "en" });
  const french = publishedComparisonSetupOptions({ ...scope, locale: "fr" });
  const setup = {
    kind: "comparisons",
    projectManagementSlugId: "a".repeat(22),
    conversationTitle: "Private activity",
    sourceVersion: "00000000-0000-4000-8000-000000000001",
    titleEditing: "allowed",
    comparisonMethod: "pairwise",
    participantStatements: { supported: true, enabled: false },
    canChangeParticipantStatements: true,
    canManageSeedItems: true,
    isClosed: false,
    seedItems: [],
  } satisfies PublishedComparisonSetup;
  try {
    cache.setQueryData(english.queryKey, setup);
    cache.setQueryData(french.queryKey, setup);
    const refreshing = Promise.allSettled([cache.query(french)]);
    await started.promise;
    expect(await cache.query(english)).toEqual({ kind: "unavailable" });
    late.resolve(Response.json(setup));
    await refreshing;
    expect(cache.getQueryData(english.queryKey)).toEqual({
      kind: "unavailable",
    });
    expect(cache.getQueryData(french.queryKey)).toEqual({
      kind: "unavailable",
    });
  } finally {
    cache.clear();
  }
});
