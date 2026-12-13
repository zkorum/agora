import { QueryClient } from "@tanstack/svelte-query";
import { expect, it, vi } from "vitest";

import { createApiClient } from "./create-api-client.js";
import {
  linkedReviewOptions,
  linkedSourceCatalogOptions,
} from "./linked-draft.js";

it("a denied source catalog clears private titles across languages, including an earlier read that finishes later", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const draftSlugId = "rZf4Wsd_NyrS2b6omL-QTw";
  const savedReview = {
    draftSlugId,
    revision: 1,
    review: {
      kind: "planned",
      sourceDraftSlugId: "iQcUuH-N5t7R_0XxRscA5Q",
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
    projectManagementSlugId: "tR4eeOTjts8T-Yin-MockQ",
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
