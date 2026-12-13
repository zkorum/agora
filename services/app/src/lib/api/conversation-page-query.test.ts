import { QueryClient } from "@tanstack/svelte-query";
import { expect, it } from "vitest";

import type { Locale } from "#lib/paraglide/runtime.js";

import { conversationPageQueryOptions } from "./conversation-page-query.js";
import { createApiClient } from "./create-api-client.js";
import type { PostApiV1ConversationPageFetchResponse } from "./generated/types.gen.js";

it("stops an older activity refresh from restoring a translation after the link is denied", async () => {
  const cache = new QueryClient();
  const refreshing = Promise.withResolvers<undefined>();
  const lateReply = Promise.withResolvers<Response>();
  const available = () =>
    Response.json({
      conversationSlugId: "activity",
      preModerationEnabled: false,
      participantStatements: { supported: false },
      presentation: { conversationType: "gathering" },
      isClosed: false,
      displayContent: {
        status: "available",
        sourceVersion: "00000000-0000-4000-8000-000000000001",
        mode: "original",
        content: { title: "Garden" },
        translationControl: null,
      },
    } satisfies PostApiV1ConversationPageFetchResponse);
  let delayEnglish = false;
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: (input) => {
      if (new Request(input).headers.get("Accept-Language") === "fr") {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      if (!delayEnglish) return Promise.resolve(available());
      refreshing.resolve(undefined);
      return lateReply.promise;
    },
  });
  const page = (locale: Locale) =>
    conversationPageQueryOptions({
      client,
      conversationSlugId: "activity",
      locale,
    });
  try {
    await cache.query(page("en"));
    delayEnglish = true;
    const pending = cache.query({ ...page("en"), staleTime: 0 });
    await refreshing.promise;
    await cache.query(page("fr"));
    lateReply.resolve(available());
    expect(await pending).toEqual({ kind: "unavailable" });
    expect(await cache.query(page("en"))).toEqual({ kind: "unavailable" });
  } finally {
    cache.clear();
  }
});
