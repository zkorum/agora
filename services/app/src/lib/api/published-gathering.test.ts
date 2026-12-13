import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  managedGatheringHistoryOptions,
  managedGatheringResponsesOptions,
  publishedGatheringSetupOptions,
} from "./published-gathering.js";

it("losing edit access retires cached analysis and late history replies without retiring independently authorized moderation", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const delayed = Promise.withResolvers<Response>();
  const scope = {
    client: createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: vi
        .fn<typeof fetch>()
        .mockImplementationOnce(() => {
          started.resolve(undefined);
          return delayed.promise;
        })
        .mockResolvedValueOnce(new Response(null, { status: 404 })),
    }),
    conversationSlugId: "gather01",
    getUserId: () => "facilitator",
    onSessionError: vi.fn(),
    locale: "fr" as const,
  };
  const history = managedGatheringHistoryOptions({
    ...scope,
    responseSlugId: "answer01",
    scope: "analysis",
  });
  const analysis = managedGatheringResponsesOptions({
    ...scope,
    view: "analysis",
  });
  const moderation = managedGatheringResponsesOptions({
    ...scope,
    view: "moderation",
  });
  const rows = {
    conversationTitle: "Private collection",
    responseFormat: [
      {
        fieldId: "43ce32be-c3dd-40f3-a120-1c70af8760dd",
        label: "Title",
        required: true,
        characterLimit: 120,
      },
    ],
    responses: [],
    responseCount: 0,
    participantCount: 0,
    isClosed: false,
    hasConfiguredSurvey: false,
    allowNewResponses: true,
    responseVisibility: "facilitators" as const,
  };
  try {
    cache.setQueryData(analysis.queryKey, rows);
    cache.setQueryData(moderation.queryKey, rows);
    const refreshing = Promise.allSettled([cache.query(history)]);
    await started.promise;
    await cache.query(
      publishedGatheringSetupOptions({ ...scope, locale: "en" }),
    );
    delayed.resolve(Response.json({ versions: [], moderation: [] }));
    await refreshing;
    expect(cache.getQueryData(analysis.queryKey)).toEqual({
      kind: "unavailable",
    });
    expect(cache.getQueryData(history.queryKey)).toEqual({
      kind: "unavailable",
    });
    expect(cache.getQueryData(moderation.queryKey)).toEqual(rows);
  } finally {
    cache.clear();
  }
});
