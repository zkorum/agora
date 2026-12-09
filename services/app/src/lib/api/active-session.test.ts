import { QueryClient } from "@tanstack/svelte-query";
import { expect, it } from "vitest";

import {
  activeSessionOptions,
  logoutActiveSession,
  prepareActiveSessionSignIn,
  readSessionForLogin,
} from "./active-session.js";
import { createApiClient } from "./create-api-client.js";
import type { PostApiV1AuthCheckLoginStatusResponse } from "./generated/types.gen.js";

const signedIn = {
  isKnown: true,
  isRegistered: true,
  isLoggedIn: true,
  userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
  credentials: { email: "first@example.org", phone: null, rarimo: null },
} satisfies PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];

it("a fresh result avoids another read unless the last refresh failed", async () => {
  const queryClient = new QueryClient();
  let reachable = true;
  let reads = 0;
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: () => {
      reads++;
      return Promise.resolve(
        reachable
          ? Response.json({ loggedInStatus: signedIn })
          : new Response(null, { status: 503 }),
      );
    },
  });
  const options = activeSessionOptions({ client });
  const context = { client, queryClient };
  try {
    await readSessionForLogin(context);
    await readSessionForLogin(context);
    expect(reads).toBe(1);
    reachable = false;
    await expect(
      queryClient.query({ ...options, staleTime: 0, retry: false }),
    ).rejects.toThrow();
    expect(queryClient.getQueryData(options.queryKey)).toEqual({
      kind: "signed-in",
      userId: signedIn.userId,
      email: signedIn.credentials.email,
    });
    reachable = true;
    await readSessionForLogin(context);
    expect(reads).toBe(3);
  } finally {
    queryClient.clear();
  }
});

it("a code request waits for an in-flight session refresh that discovers an active account", async () => {
  const refresh = Promise.withResolvers<Response>();
  const queryClient = new QueryClient();
  const client = Object.assign(
    createApiClient({
      apiOrigin: new URL("https://api.example"),
      fetch: () => refresh.promise,
    }),
    {
      prepareKeyReplacement: () =>
        Promise.reject(new Error("Unexpected key rotation")),
    },
  );
  const options = activeSessionOptions({ client });
  queryClient.setQueryData(options.queryKey, { kind: "unknown" });
  try {
    const read = queryClient.query({ ...options, staleTime: 0 });
    const preparation = prepareActiveSessionSignIn({ client, queryClient });
    refresh.resolve(Response.json({ loggedInStatus: signedIn }));
    await read;
    await expect(preparation).resolves.toBe("already-signed-in");
  } finally {
    queryClient.clear();
  }
});

it("a session read that finishes after logout cannot restore the previous account", async () => {
  const started = Promise.withResolvers<boolean>();
  const late = Promise.withResolvers<Response>();
  const queryClient = new QueryClient();
  let initialRead = true;
  const client = createApiClient({
    apiOrigin: new URL("https://api.example"),
    fetch: async (request) => {
      if (!(request instanceof Request)) throw new Error("Expected Request");
      if (new URL(request.url).pathname === "/api/v1/auth/logout") {
        return new Response(null, { status: 204 });
      }
      if (initialRead) {
        initialRead = false;
        return Response.json({ loggedInStatus: signedIn });
      }
      started.resolve(true);
      return await late.promise;
    },
  });
  const options = activeSessionOptions({ client });
  try {
    await expect(queryClient.query(options)).resolves.toEqual({
      kind: "signed-in",
      userId: signedIn.userId,
      email: signedIn.credentials.email,
    });
    const read = Promise.allSettled([
      queryClient.query({ ...options, staleTime: 0 }),
    ]);
    await started.promise;
    await logoutActiveSession({ client, queryClient });
    late.resolve(Response.json({ loggedInStatus: signedIn }));
    await read;
    expect(queryClient.getQueryData(options.queryKey)).toBeUndefined();
  } finally {
    queryClient.clear();
  }
});
