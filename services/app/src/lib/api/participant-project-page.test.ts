import { InfiniteQueryObserver, QueryClient } from "@tanstack/svelte-query";
import { expect, it } from "vitest";

import type { Locale } from "#lib/paraglide/runtime.js";

import { createApiClient } from "./create-api-client.js";
import type { PostApiV1ProjectParticipantPageFetchResponse } from "./generated/types.gen.js";
import { participantProjectPageOptions } from "./participant-project-page.js";

it("binds every continuation to the overview being fetched, not a cached claimant", async () => {
  const cache = new QueryClient();
  const versions = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ];
  const continuations: unknown[] = [];
  let overview = 0;
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: async (input) => {
      const request = new Request(input);
      if (request.url.endsWith("/conversations/fetch")) {
        continuations.push(await request.json());
        return Response.json({ conversations: [] });
      }
      return Response.json({
        project: {
          sourceVersion: versions[overview++],
          title: "Garden",
          attributions: [],
          conversationCount: 2,
          participationCount: 0,
          voteCount: 0,
        },
        conversations: [],
        nextCursor: { position: 0, revision: 1 },
      } satisfies PostApiV1ProjectParticipantPageFetchResponse);
    },
  });
  const options = participantProjectPageOptions({
    client,
    projectAddress: "garden",
    locale: "en",
    search: "",
  });
  try {
    const observer = new InfiniteQueryObserver(cache, options);
    await observer.refetch();
    await observer.fetchNextPage();
    await observer.refetch();
    expect(continuations).toEqual(
      versions.map((expectedIdentity) => ({
        projectAddress: "garden",
        expectedIdentity,
        cursor: { position: 0, revision: 1 },
      })),
    );
  } finally {
    cache.clear();
  }
});

it("a denied continuation removes earlier pages, searches and an in-flight translation for the same address", async () => {
  const cache = new QueryClient();
  const started = Promise.withResolvers<undefined>();
  const late = Promise.withResolvers<Response>();
  const conversations = [
    {
      contentVersion: "00000000-0000-4000-8000-000000000001",
      isIndexed: false,
      createdAt: "2026-03-03T09:00:00.000Z",
      title: "Flowers",
      bodyPlainText: "",
      method: "gathering",
      isClosed: false,
    },
  ] satisfies PostApiV1ProjectParticipantPageFetchResponse["conversations"];
  const overview = {
    project: {
      sourceVersion: "00000000-0000-4000-8000-000000000002",
      title: "Garden",
      attributions: [],
      conversationCount: 2,
      participationCount: 0,
      voteCount: 0,
    },
    conversations,
    nextCursor: { position: 0, revision: 1 },
  } satisfies PostApiV1ProjectParticipantPageFetchResponse;
  let deny = false;
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: async (input) => {
      const request = new Request(input);
      if (request.url.endsWith("/conversations/fetch"))
        return deny
          ? new Response(null, { status: 404 })
          : Response.json({ conversations });
      if (deny && request.headers.get("Accept-Language") === "fr") {
        started.resolve(undefined);
        return await late.promise;
      }
      return Response.json(overview);
    },
  });
  const page = (locale: Locale, search = "") =>
    participantProjectPageOptions({
      client,
      projectAddress: "garden",
      locale,
      search,
    });
  const english = page("en");
  const french = page("fr");
  const filtered = page("en", "flowers");
  try {
    for (const options of [english, french, filtered])
      await cache.infiniteQuery(options);
    const observer = new InfiniteQueryObserver(cache, english);
    deny = true;
    const refreshing = cache.infiniteQuery({ ...french, staleTime: 0 });
    await started.promise;
    const continuation = await observer.fetchNextPage();
    late.resolve(Response.json(overview));
    await refreshing;
    const unavailable = {
      pages: [{ kind: "unavailable" }],
      pageParams: [undefined],
    };
    expect(continuation.data).toEqual(unavailable);
    for (const options of [english, french, filtered]) {
      expect(cache.getQueryData(options.queryKey)).toEqual(unavailable);
    }
  } finally {
    cache.clear();
  }
});
