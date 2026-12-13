import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";

import { expect, it } from "vitest";

import { createApiClient } from "./create-api-client.js";
import { checkEmailSignIn, requestEmailCode } from "./email-sign-in.js";
import type { PostApiV1AuthCheckLoginStatusResponse } from "./generated/types.gen.js";

const email = "person@example.org";
const userId = "09c2a7e3-aa70-49fd-bec1-74ab970850b9";
const sendPath = "/api/v1/auth/email/authenticate";
const statusPath = "/api/v1/auth/check-login-status";

function session(credential: string): PostApiV1AuthCheckLoginStatusResponse {
  return {
    loggedInStatus: {
      isKnown: true,
      isLoggedIn: true,
      isRegistered: true,
      credentials: { email: credential, phone: null, rarimo: null },
      userId,
    },
  };
}

it("normalizes the sign-in destination and checks the signed-in email credential", async () => {
  const calls: { path?: string; payload: unknown }[] = [];
  let challengeSent = false;
  const server = createServer((req, res) => {
    async function handle() {
      if (
        req.method !== "POST" ||
        req.headers.authorization !== "Bearer demo-device"
      ) {
        res.writeHead(401).end();
        return;
      }
      let payload: unknown;
      try {
        payload = JSON.parse((await text(req)) || "null");
      } catch {
        res.writeHead(400).end();
        return;
      }
      res.setHeader("Content-Type", "application/json");
      calls.push({ path: req.url, payload });
      if (req.url === sendPath) {
        challengeSent = true;
        res.end(
          JSON.stringify({
            success: true,
            codeExpiry: "2026-11-24T12:05:00Z",
            nextCodeSoonestTime: "2026-11-24T12:01:00Z",
          }),
        );
      } else if (req.url === statusPath && challengeSent) {
        res.end(JSON.stringify(session(email)));
      } else {
        res.writeHead(400).end();
      }
    }
    void handle();
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("No HTTP port");
    const client = createApiClient({
      apiOrigin: new URL(`http://127.0.0.1:${address.port}`),
      fetch,
      authorizationFor: () => Promise.resolve("Bearer demo-device"),
    });
    await expect(
      requestEmailCode({
        client,
        body: { email: " Person@Example.org ", isRequestingNewCode: false },
      }),
    ).resolves.toMatchObject({ success: true });
    await expect(checkEmailSignIn({ client, email })).resolves.toEqual({
      kind: "session-restored",
      userId,
    });
    expect(calls).toEqual([
      { path: sendPath, payload: { email, isRequestingNewCode: false } },
      { path: statusPath, payload: null },
    ]);
  } finally {
    await server[Symbol.asyncDispose]();
  }
});

it("a signed-in account with a different email cannot confirm the submitted destination", async () => {
  const paths: string[] = [];
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: (input) => {
      paths.push(new URL(new Request(input).url).pathname);
      return Promise.resolve(Response.json(session("other@example.org")));
    },
  });
  await expect(checkEmailSignIn({ client, email })).resolves.toEqual({
    kind: "unconfirmed",
  });
  expect(paths).toEqual([statusPath]);
});
