import type { Event } from "@sentry/sveltekit";
import {
  defaultStackParser,
  NodeClient,
  requestDataIntegration,
} from "@sentry/sveltekit";
import { describe, expect, it } from "vitest";

import { sentryOptions } from "./sentry-options.js";

function createOfflineClient(envelopes: string[] = []) {
  // Exercise SDK filtering without installing global instrumentation or sending data.
  return new NodeClient({
    ...sentryOptions,
    integrations: [requestDataIntegration()],
    stackParser: defaultStackParser,
    transport: () => ({
      send: (envelope) => {
        envelopes.push(JSON.stringify(envelope));
        return Promise.resolve({ statusCode: 200 });
      },
      flush: () => Promise.resolve(true),
    }),
  });
}

describe("Sentry 11 privacy migration", () => {
  it("keeps newly enabled content categories off in the resolved SDK policy", async () => {
    const client = createOfflineClient();
    try {
      expect(client.getDataCollectionOptions()).toEqual({
        userInfo: false,
        cookies: false,
        httpHeaders: { request: false, response: false },
        httpBodies: [],
        urlQueryParams: false,
        genAI: { inputs: false, outputs: false },
        mcp: { inputs: false, outputs: false },
        databaseQueryData: false,
        graphQL: { document: false, variables: false },
        queues: false,
        stackFrameVariables: false,
        frameContextLines: 0,
      });
    } finally {
      await client.close(0);
    }
  });

  it("sends stack locations and a route template without private URLs or request data", async () => {
    const envelopes: string[] = [];
    const client = createOfflineClient(envelopes);
    client.init();
    const url =
      "https://example.com/email-updates/preferences/private-token?q=private-query";
    const route = "/email-updates/[action]/[token]";
    const event: Event = {
      tags: { kitRoute: route },
      transaction: url,
      breadcrumbs: [{ category: "navigation", data: { to: url } }],
      contexts: { navigation: { from: url } },
      exception: {
        values: [
          {
            type: "TypeError",
            value: `Failed to load ${url}`,
            stacktrace: {
              frames: [
                { filename: url },
                {
                  filename:
                    "https://example.com/_app/immutable/chunks/app.js?private-query",
                  lineno: 42,
                  vars: { url },
                },
              ],
            },
          },
        ],
      },
      sdkProcessingMetadata: {
        normalizedRequest: {
          method: "GET",
          url,
          headers: {
            referer: url,
            cookie: "session=private-session; theme=dark",
            authorization: "Bearer private-authorization",
            "x-forwarded-for": "198.51.100.17",
            "x-user-id": "private-user",
            accept: "application/json",
          },
        },
        ipAddress: "198.51.100.17",
      },
    };
    try {
      client.captureEvent(event);
      await client.flush(1000);
      const collected = envelopes.join("");
      expect(collected).toContain(route);
      expect(collected).toContain("TypeError");
      expect(collected).toContain("chunks/app.js");
      expect(collected).not.toContain("private-");
      expect(collected).not.toContain("198.51.100.17");
    } finally {
      await client.close(0);
    }
  });
});
