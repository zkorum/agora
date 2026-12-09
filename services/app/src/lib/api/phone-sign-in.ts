import { queryOptions } from "@tanstack/svelte-query";

import { isUncertainWrite } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1AuthAuthenticate,
  postApiV1AuthPhonePolicy,
  postApiV1AuthPhoneVerifyOtp,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1AuthAuthenticateData,
  PostApiV1AuthPhoneVerifyOtpData,
  PostApiV1AuthPhoneVerifyOtpResponse,
} from "./generated/types.gen.js";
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

type Verification =
  | { kind: "response"; response: PostApiV1AuthPhoneVerifyOtpResponse }
  | { kind: "unconfirmed" };

export async function verifyPhoneCode({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1AuthPhoneVerifyOtpData["body"];
}): Promise<Verification> {
  try {
    const { data } = await postApiV1AuthPhoneVerifyOtp({
      client,
      body,
      throwOnError: true,
    });
    return { kind: "response", response: data };
  } catch (error) {
    if (!isUncertainWrite(error)) throw error;
    // A session read exposes only the calling code and last two digits.
    // It can restore the account UI but cannot prove which number verified.
    return { kind: "unconfirmed" };
  }
}
