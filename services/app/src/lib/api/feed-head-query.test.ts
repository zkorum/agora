import { QueryClient } from "@tanstack/svelte-query";
import { expect, it } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { feedHeadQueryOptions } from "./feed-head-query.js";

it.each([
  ["access denied", () => new Response(null, { status: 403 })],
  ["invalid response", () => Response.json({ topConversationSlugIdList: 1 })],
  [
    "long Retry-After",
    () => new Response(null, { status: 503, headers: { "Retry-After": "90" } }),
  ],
])("returns control without retrying %s", async (_, response) => {
  let calls = 0;
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: () => {
      calls++;
      return Promise.resolve(response());
    },
  });
  const cache = new QueryClient();
  try {
    await expect(
      cache.query(feedHeadQueryOptions({ client })),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  } finally {
    cache.clear();
  }
});
