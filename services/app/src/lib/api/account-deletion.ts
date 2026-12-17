import type { QueryClient } from "@tanstack/svelte-query";

import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1UserDelete,
  postApiV1UserDeleteOutcome,
  postApiV1UserDeleteReview,
} from "./generated/sdk.gen.js";
import type { PostApiV1UserDeleteReviewResponse } from "./generated/types.gen.js";
import { safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

const pendingKey = "agora:account-deletion";

export function pendingDeletionDevice() {
  try {
    return sessionStorage.getItem(pendingKey) ?? undefined;
  } catch {
    return undefined;
  }
}

export function storeDeletionDevice(reference: string | undefined) {
  try {
    if (reference) sessionStorage.setItem(pendingKey, reference);
    else sessionStorage.removeItem(pendingKey);
  } catch {
    // The open tab still owns the in-memory check.
  }
}

export async function readDeletionOutcome({
  client,
  queryClient,
  scope,
  assertCurrent,
}: {
  client: Client;
  queryClient: QueryClient;
  scope: string;
  assertCurrent: () => void;
}) {
  return await queryClient.query({
    queryKey: ["account-deletion-outcome", scope],
    ...safeReadRetry,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      assertCurrent();
      const { data } = await postApiV1UserDeleteOutcome({
        client,
        signal,
        throwOnError: true,
      });
      assertCurrent();
      return data;
    },
  });
}

export type AccountDeletionBlocker =
  PostApiV1UserDeleteReviewResponse["blockingOrganizations"][number];

type AccountDeletionWriteResult =
  | { kind: "blocked"; organizations: readonly AccountDeletionBlocker[] }
  | { kind: "deleted" }
  | { kind: "unavailable" }
  | { kind: "unconfirmed" };

export function createAccountDeletionApi({
  client,
  queryClient,
  userId,
  assertCurrent,
}: {
  client: Client;
  queryClient: QueryClient;
  userId: string;
  assertCurrent: () => void;
}) {
  async function review() {
    assertCurrent();
    const { blockingOrganizations } = await queryClient.query({
      queryKey: ["account-deletion-review", userId],
      ...safeReadRetry,
      staleTime: 0,
      gcTime: 0,
      queryFn: async ({ signal }) => {
        assertCurrent();
        const { data } = await postApiV1UserDeleteReview({
          client,
          signal,
          throwOnError: true,
        });
        assertCurrent();
        return data;
      },
    });
    assertCurrent();
    return blockingOrganizations;
  }
  return {
    review,
    async confirm(device: string): Promise<AccountDeletionWriteResult> {
      const organizations = await review();
      if (organizations.length) return { kind: "blocked", organizations };
      assertCurrent();
      storeDeletionDevice(device);
      try {
        await postApiV1UserDelete({ client, throwOnError: true });
        assertCurrent();
        return { kind: "deleted" };
      } catch (error) {
        if (hasHttpStatus(error, 409)) {
          storeDeletionDevice(undefined);
          // Governance can change between the read and the write.
          const organizations = await review();
          return organizations.length
            ? { kind: "blocked", organizations }
            : { kind: "unavailable" };
        }
        if (
          error instanceof SessionChangedError ||
          (error instanceof ApiRequestError &&
            error.failure.kind === "http" &&
            error.failure.status >= 400 &&
            error.failure.status < 500 &&
            error.failure.status !== 408)
        ) {
          storeDeletionDevice(undefined);
          throw error;
        }
        // A dropped reply or a successful reply that could not be decoded
        // does not establish whether the write committed.
        return { kind: "unconfirmed" };
      }
    },
  };
}
