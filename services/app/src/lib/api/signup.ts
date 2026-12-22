import { queryOptions } from "@tanstack/svelte-query";
import { z } from "zod";

import { ApiRequestError, isUncertainWrite } from "./api-request-error.js";
import { boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1AccountIsUsernameInUse,
  postApiV1AuthGuestDecide,
  postApiV1AuthGuestOutcome,
  postApiV1AuthSignupOutcome,
  postApiV1AuthSignupUsernameConfirm,
  postApiV1AuthSignupVerify,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1AuthGuestDecideData,
  PostApiV1AuthSignupVerifyData,
} from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";

export async function verifySignInCode({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1AuthSignupVerifyData["body"];
}) {
  try {
    return (
      await postApiV1AuthSignupVerify({ client, body, throwOnError: true })
    ).data;
  } catch (error) {
    if (!isUncertainWrite(error)) throw error;
    return undefined;
  }
}

export async function confirmSignupUsername({
  client,
  attemptId,
  username,
  signal,
}: {
  client: Client;
  attemptId: string;
  username: string;
  signal: AbortSignal;
}) {
  const options = { client, signal, throwOnError: true } as const;
  try {
    await postApiV1AuthSignupUsernameConfirm({
      ...options,
      body: { attemptId, username },
    });
    return "confirmed";
  } catch (error) {
    if (isUncertainWrite(error)) return "check";
    if (error instanceof ApiRequestError && error.failure.kind === "http") {
      if (error.failure.status === 409) return "changed";
      if (
        error.failure.status === 400 &&
        (
          await postApiV1AccountIsUsernameInUse({
            ...options,
            body: { username },
          })
        ).data
      )
        return "taken";
    }
    throw error;
  }
}

export function signupOutcomeOptions({
  client,
  userId,
  attemptId,
}: {
  client: Client;
  userId: string;
  attemptId: string;
}) {
  return queryOptions({
    queryKey: ["signup-outcome", userId, attemptId],
    queryFn: async ({ signal }) =>
      (
        await postApiV1AuthSignupOutcome({
          client,
          signal,
          body: { attemptId },
          throwOnError: true,
        })
      ).data,
    ...safeReadRetry,
    staleTime: 0,
    gcTime: 0,
  });
}

export function guestOutcomeOptions({
  client,
  attemptId,
}: {
  client: Client;
  attemptId: string;
}) {
  return queryOptions({
    queryKey: ["guest-sign-in", attemptId],
    queryFn: async ({ signal }) =>
      (
        await boundedRead({
          client,
          signal,
          read: (options) =>
            postApiV1AuthGuestOutcome({ ...options, body: { attemptId } }),
        })
      ).data,
    ...safeReadRetry,
    staleTime: 0,
    gcTime: 0,
  });
}

export async function decideGuestSignIn({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1AuthGuestDecideData["body"];
}) {
  const request = new AbortController();
  const timer = setTimeout(() => {
    request.abort();
  }, 15_000);
  try {
    return (
      await postApiV1AuthGuestDecide({
        client,
        body,
        signal: request.signal,
        throwOnError: true,
      })
    ).data;
  } catch (error) {
    if (!request.signal.aborted && !isUncertainWrite(error)) throw error;
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

const pendingSignup = z.strictObject({
  attemptId: z.uuid(),
  guestUserId: z.uuid().optional(),
  visit: z.string(),
  returnTo: z.enum(["organizations", "current"]).optional(),
});
const storageKey = "agora.pending-signup";

export function readPendingSignup() {
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (stored) return pendingSignup.safeParse(JSON.parse(stored)).data;
  } catch {
    // Recovery in the still-open dialog does not depend on storage.
  }
}

export function storePendingSignup(
  pending: z.infer<typeof pendingSignup> | undefined,
) {
  try {
    if (pending) sessionStorage.setItem(storageKey, JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // The browser may not allow tab storage.
  }
}
