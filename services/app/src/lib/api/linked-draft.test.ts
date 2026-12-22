import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  linkedReviewOptions,
  linkedSourceCatalogOptions,
  pinLinkedSelection,
} from "./linked-draft.js";

it("Deselect all also clears saved Gathering responses on unseen pages", () => {
  const pin = { responseSlugId: "idea001", sourceVersion: crypto.randomUUID() };
  const selection = (selectedIds: string[]) =>
    pinLinkedSelection({
      source: {
        id: "garden01",
        title: "Garden ideas",
        conversationType: "gathering",
        status: "open",
        contributions: [],
      },
      previous: {
        sourceType: "gathering",
        sourceConversationSlugId: "garden01",
        selectedResponses: [pin],
        closeSourceOnPublish: false,
      },
      pages: [],
      hasMore: true,
      closeSourceOnPublish: false,
      selectedIds,
    });
  expect(selection([pin.sourceVersion])).toMatchObject({
    selectedResponses: [pin],
  });
  expect(selection([])).toMatchObject({ selectedResponses: [] });
});

it("a denied source catalog clears private titles across languages, including an earlier read that finishes later", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const draftSlugId = "rZf4Wsd";
  const savedReview = {
    draftSlugId,
    revision: 1,
    review: {
      kind: "planned",
      sourceDraftSlugId: "iQcUuH-",
      sourceTitle: "Private workshop",
      unavailable: false,
    },
  };
  const catalog = {
    sources: [
      {
        slugId: "source01",
        title: "Private workshop",
        conversationType: "gathering",
        status: "open",
      },
    ],
  };
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(catalog))
      .mockResolvedValueOnce(Response.json(catalog))
      .mockResolvedValueOnce(Response.json(savedReview))
      .mockImplementationOnce(() => {
        started.resolve(undefined);
        return late.promise;
      })
      .mockResolvedValueOnce(new Response(null, { status: 404 })),
  });
  const scope = {
    client,
    projectSlugId: "tR4eeOT",
    getUserId: () => "facilitator",
    onSessionError: vi.fn(),
  };
  const french = linkedSourceCatalogOptions({ ...scope, locale: "fr" });
  const english = linkedSourceCatalogOptions({ ...scope, locale: "en" });
  const review = linkedReviewOptions({ ...scope, locale: "fr", draftSlugId });
  try {
    await cache.query(french);
    await cache.query(english);
    expect(await cache.query(review)).toEqual(savedReview);
    const refreshing = Promise.allSettled([cache.query(french)]);
    await started.promise;
    await expect(cache.query(english)).rejects.toThrow("404");
    late.resolve(Response.json(catalog));
    await refreshing;
    expect(cache.getQueryData(english.queryKey)).toBeUndefined();
    expect(cache.getQueryData(french.queryKey)).toBeUndefined();
    expect(cache.getQueryData(review.queryKey)).toBeUndefined();
  } finally {
    cache.clear();
  }
});
