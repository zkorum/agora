import { describe, expect, it } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { fetchFeedHead } from "./fetch-feed-head.js";

const apiOrigin = new URL("https://api.example");

describe("feed-head HTTP boundary", () => {
  it.each([
    ["HTML", () => new Response("<html></html>")],
    ["empty success", () => new Response(null, { status: 204 })],
    ["invalid JSON shape", () => Response.json({})],
  ])("rejects %s instead of returning it as a feed head", async (_, reply) => {
    const client = createApiClient({
      apiOrigin,
      fetch: () => Promise.resolve(reply()),
    });
    await expect(
      fetchFeedHead({ client, sortAlgorithm: "new" }),
    ).rejects.toThrow();
  });

  it("keeps the authorization and fetch of concurrent callers separate", async () => {
    function readFor(viewer: string) {
      const client = createApiClient({
        apiOrigin,
        authorizationFor: () => Promise.resolve(`Bearer ${viewer}`),
        fetch: (input) => {
          const request = new Request(input);
          expect(request.headers.get("Authorization")).toBe(`Bearer ${viewer}`);
          return Promise.resolve(
            Response.json({ topConversationSlugIdList: [viewer] }),
          );
        },
      });
      return fetchFeedHead({ client, sortAlgorithm: "new" });
    }

    await expect(
      Promise.all([readFor("alice"), readFor("bob")]),
    ).resolves.toEqual([
      { topConversationSlugIdList: ["alice"] },
      { topConversationSlugIdList: ["bob"] },
    ]);
  });
});
