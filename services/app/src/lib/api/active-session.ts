import { type QueryClient, queryOptions } from "@tanstack/svelte-query";
import { createContext } from "svelte";
import { z } from "zod";

import { boundedRead } from "./create-api-client.js";
import {
  activeSessionPath,
  createBrowserSessionClient,
} from "./create-browser-session-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1AuthLogout,
  postApiV1AuthSession,
} from "./generated/sdk.gen.js";
import type { PostApiV1AuthSessionResponse } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

const configuration = z.object({
  origin: z.url({ protocol: /^https?$/ }),
  audience: z.string().startsWith("did:").min(5),
});

export function createConfiguredSessionClient({
  queryClient,
}: {
  queryClient: QueryClient;
}) {
  if (typeof window === "undefined") return undefined;
  const origin: unknown = import.meta.env.VITE_API_ORIGIN;
  const audience: unknown = import.meta.env.VITE_BACK_DID;
  const config = configuration.safeParse({
    origin:
      origin ?? (import.meta.env.DEV ? "http://127.0.0.1:8084" : undefined),
    audience:
      audience ??
      (import.meta.env.DEV ? "did:web:localhost%3A8084" : undefined),
  });
  if (!config.success) return undefined;
  const apiOrigin = new URL(config.data.origin);
  if (
    apiOrigin.pathname !== "/" ||
    apiOrigin.username ||
    apiOrigin.password ||
    apiOrigin.search ||
    apiOrigin.hash ||
    (!import.meta.env.DEV && apiOrigin.protocol !== "https:")
  ) {
    return undefined;
  }
  const client = createBrowserSessionClient({
    apiOrigin,
    audience: config.data.audience,
    fetch: window.fetch.bind(window),
    expectedUserId: () => {
      const current =
        queryClient.getQueryData<PostApiV1AuthSessionResponse>(sessionKey);
      return current?.kind === "guest" || current?.kind === "signed-in"
        ? current.userId
        : undefined;
    },
  });
  client.interceptors.response.use((response, request, options) => {
    // A rejected signed operation is a reason to recheck the session, not
    // evidence of logout. Never replay the operation or recheck recursively.
    if (
      response.status === 401 &&
      request.headers.has("Authorization") &&
      options.url !== activeSessionPath
    ) {
      void queryClient.invalidateQueries(
        { queryKey: sessionKey, exact: true },
        { cancelRefetch: false },
      );
    }
    return response;
  });
  return client;
}

export const [getSessionClientFactory, provideSessionClientFactory] =
  createContext<() => ReturnType<typeof createConfiguredSessionClient>>();

export const sessionKey = ["active-session"] as const;
export const deviceLogoutStorageKey = "agora:device-logout";

export function activeSessionOptions({ client }: { client: Client }) {
  return queryOptions({
    queryKey: sessionKey,
    queryFn: async ({ signal }) => {
      const { data } = await boundedRead({
        client,
        signal,
        read: (options) => postApiV1AuthSession(options),
      });
      return data;
    },
    ...safeReadRetry,
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
}

interface SessionContext {
  client: Client;
  queryClient: QueryClient;
}

export function readSessionForLogin({ client, queryClient }: SessionContext) {
  const options = activeSessionOptions({ client });
  const state = queryClient.getQueryState(options.queryKey);
  // Join a pending refresh, even if its previous result is still fresh. A
  // failed refresh must also get a new attempt on the user's explicit click.
  const recheck =
    state?.status === "error" || state?.fetchStatus === "fetching";
  return queryClient.query({
    ...options,
    staleTime: recheck ? 0 : options.staleTime,
  });
}

export async function prepareActiveSessionSignIn({
  client,
  queryClient,
}: {
  client: Client &
    Pick<
      ReturnType<typeof createBrowserSessionClient>,
      "prepareKeyReplacement"
    >;
  queryClient: QueryClient;
}): Promise<"ready" | "already-signed-in"> {
  let status = await readSessionForLogin({ client, queryClient });
  if (status.kind === "signed-out") {
    // A cached logout is enough to open sign-in, not enough to retire a key.
    const replaceKey = await client.prepareKeyReplacement();
    status = await queryClient.query({
      ...activeSessionOptions({ client }),
      staleTime: 0,
    });
    if (status.kind === "signed-out") await replaceKey();
  }
  return status.kind === "signed-in" ? "already-signed-in" : "ready";
}

// Only use this after an identity transition. Ordinary refreshes keep the
// last confirmed status on failure. A different identity cannot inherit it.
export async function refreshActiveSession({
  client,
  queryClient,
}: SessionContext) {
  await queryClient.resetQueries(
    { queryKey: sessionKey, exact: true },
    { throwOnError: true },
  );
  return await queryClient.query({
    ...activeSessionOptions({ client }),
    staleTime: "static",
  });
}

export async function logoutActiveSession({
  client,
  queryClient,
}: SessionContext) {
  await postApiV1AuthLogout({ client, throwOnError: true });
  await finishLogout(queryClient);
}

export function notifyDeviceLogout(
  outcome: "confirmed" | "unconfirmed" = "confirmed",
) {
  if (typeof window !== "undefined") {
    try {
      // Other tabs may have a private screen open without any pending read.
      // The storage event carries no identity and leaves no session record.
      window.localStorage.setItem(deviceLogoutStorageKey, outcome);
      window.localStorage.removeItem(deviceLogoutStorageKey);
    } catch {
      // Storage is optional; the local session still needs to be retired.
    }
  }
}

export async function finishLogout(queryClient: QueryClient) {
  notifyDeviceLogout();
  // Once revocation succeeds, discard the old account even if the read fails.
  await queryClient.resetQueries({ queryKey: sessionKey, exact: true });
}
