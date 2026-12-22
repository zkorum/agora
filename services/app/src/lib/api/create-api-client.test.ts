import { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it, vi } from "vitest";

import { paraglideMiddleware } from "#lib/paraglide/server.js";

import { conversationPageQueryOptions } from "./conversation-page-query.js";
import { createApiClient } from "./create-api-client.js";
import { fetchFeedHead } from "./fetch-feed-head.js";
import { postApiV1AuthLogout } from "./generated/sdk.gen.js";
import { boundedBallotRequest, sendWrite } from "./write-recovery.js";

const apiOrigin = new URL("https://api.example");

it.each([429, 503])(
  "preserves HTTP %i and Retry-After even when a write response body stalls",
  async (status) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(new ReadableStream(), {
        status,
        headers: { "Retry-After": "30" },
      }),
    );
    const client = createApiClient({ apiOrigin, fetch });
    await expect(
      boundedBallotRequest({
        signal: new AbortController().signal,
        request: (signal) =>
          postApiV1AuthLogout({ client, signal, throwOnError: true }),
      }),
    ).rejects.toMatchObject({
      failure: { kind: "http", status, retryAfter: "30" },
    });
    expect(fetch).toHaveBeenCalledOnce();
  },
);

describe("feed-head HTTP boundary", () => {
  it.each([
    ["HTML", () => new Response("<html></html>")],
    ["empty success", () => new Response(null, { status: 204 })],
    [
      "broken JSON",
      () =>
        new Response("{", { headers: { "Content-Type": "application/json" } }),
    ],
    ["invalid JSON shape", () => Response.json({})],
  ])("rejects %s instead of returning it as a feed head", async (_, reply) => {
    const client = createApiClient({
      apiOrigin,
      fetch: () => Promise.resolve(reply()),
    });
    await expect(
      fetchFeedHead({ client, sortAlgorithm: "new" }),
    ).rejects.toMatchObject({ failure: { kind: "invalid-response" } });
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

it.each([
  new Response("<html></html>", { headers: { "Content-Type": "text/html" } }),
  new Response(null, { status: 202 }),
])(
  "does not acknowledge or replay an unexpected logout reply",
  async (response) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
    const client = createApiClient({ apiOrigin, fetch });
    await expect(
      sendWrite({
        signal: new AbortController().signal,
        write: () => postApiV1AuthLogout({ client, throwOnError: true }),
      }),
    ).resolves.toBe("uncertain");
    expect(fetch).toHaveBeenCalledOnce();
  },
);

describe("API request language", () => {
  it("uses each SSR request's route language on a shared client", async () => {
    const client = createApiClient({
      apiOrigin,
      authorizationFor: (request) =>
        Promise.resolve(`Bearer ${request.headers.get("Accept-Language")}`),
      fetch: (input) => {
        const request = new Request(input);
        const language = request.headers.get("Accept-Language");
        expect(request.headers.get("Authorization")).toBe(`Bearer ${language}`);
        return Promise.resolve(
          Response.json({ topConversationSlugIdList: [language] }),
        );
      },
    });

    const read = (path: string) =>
      paraglideMiddleware(
        new Request(new URL(path, "https://app.example")),
        async () =>
          Response.json(await fetchFeedHead({ client, sortAlgorithm: "new" })),
      );

    const responses = await Promise.all([
      read("/zh-hans/manage"),
      read("/fr/manage"),
    ]);
    expect(
      await Promise.all(responses.map((response) => response.json())),
    ).toEqual([
      { topConversationSlugIdList: ["zh-Hans"] },
      { topConversationSlugIdList: ["fr"] },
    ]);
  });

  it("keeps a standalone activity's query language on an unsigned retry", async () => {
    const languages: (string | null)[] = [];
    const client = createApiClient({
      apiOrigin,
      fetch: (input) => {
        const request = new Request(input);
        expect(request.headers.has("Authorization")).toBe(false);
        languages.push(request.headers.get("Accept-Language"));
        return Promise.resolve(
          languages.length === 1
            ? new Response(null, {
                status: 503,
                headers: { "Retry-After": "0" },
              })
            : new Response(null, { status: 404 }),
        );
      },
    });
    const cache = new QueryClient();
    try {
      await expect(
        cache.query(
          conversationPageQueryOptions({
            client,
            conversationSlugId: "activity",
            locale: "zh-hant",
          }),
        ),
      ).resolves.toEqual({ kind: "unavailable" });
      expect(languages).toEqual(["zh-Hant", "zh-Hant"]);
    } finally {
      cache.clear();
    }
  });
});
