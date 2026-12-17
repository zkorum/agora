import { queryOptions } from "@tanstack/svelte-query";

import type { Client } from "./generated/client/index.js";
import {
  postApiV1AuthAuthenticate,
  postApiV1AuthPhonePolicy,
} from "./generated/sdk.gen.js";
import type { PostApiV1AuthAuthenticateData } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export function phonePolicyOptions({ client }: { client: Client }) {
  return queryOptions({
    queryKey: ["phone-sign-in-policy"],
    queryFn: async ({ signal }) =>
      (
        await postApiV1AuthPhonePolicy({
          client,
          signal,
          body: {},
          throwOnError: true,
        })
      ).data,
    staleTime: 60_000,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}

export async function requestPhoneCode({
  client,
  body,
  turnstileToken,
}: {
  client: Client;
  body: PostApiV1AuthAuthenticateData["body"];
  turnstileToken?: string;
}) {
  const { data } = await postApiV1AuthAuthenticate({
    client,
    body,
    headers: turnstileToken
      ? { "x-turnstile-token": turnstileToken }
      : undefined,
    throwOnError: true,
  });
  return data;
}
