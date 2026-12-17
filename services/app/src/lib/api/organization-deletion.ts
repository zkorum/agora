import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
} from "@tanstack/svelte-query";

import { organizationDeletionProof } from "../../../../shared/src/types/organization-deletion.js";
import { activeSessionOptions } from "./active-session.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1OrganizationDeletionConfirm,
  postApiV1OrganizationDeletionOutcome,
  postApiV1OrganizationDeletionReview,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1OrganizationDeletionReviewResponse,
  PostApiV1OrganizationMembershipsListResponse,
} from "./generated/types.gen.js";
import {
  clearOrganizationProfileAccess,
  organizationMembershipsKey,
  organizationRosterKey,
} from "./organization-management-cache.js";
import { reconcileOrganizationProjectAccess } from "./organization-project-access.js";
import { assertOrganizationReader } from "./organization-read.js";
import { safeReadRetry } from "./safe-read-retry.js";

export const organizationDeletionKey = "organization-deletion";
export type OrganizationDeletionReview =
  PostApiV1OrganizationDeletionReviewResponse;

interface Scope {
  client: Client;
  userId: string;
  organizationSlugId: string;
}

export async function confirmOrganizationDeletion({
  client,
  organizationSlugId,
  reviewProof,
}: Omit<Scope, "userId"> & { reviewProof: string }) {
  const { data } = await postApiV1OrganizationDeletionConfirm({
    client,
    body: { organizationSlugId, reviewProof },
    throwOnError: true,
  });
  return data;
}

// Imperative deletion checks receive a captured account. Compare it with
// the same confirmed session used to sign the request on each attempt.
function deletionReader({
  client,
  userId,
  cache,
  signal,
}: Pick<Scope, "client" | "userId"> & {
  cache: QueryClient;
  signal: AbortSignal;
}) {
  const sessionKey = activeSessionOptions({ client }).queryKey;
  return {
    userId,
    signal,
    getUserId: () => {
      const session = cache.getQueryData(sessionKey);
      return session?.kind === "signed-in" ? session.userId : undefined;
    },
  };
}

export function organizationDeletionReviewOptions({
  client,
  userId,
  organizationSlugId,
}: Scope) {
  return queryOptions({
    queryKey: [organizationDeletionKey, userId, organizationSlugId, "review"],
    meta: { privateResultsUserId: userId },
    queryFn: async ({ client: cache, signal }) => {
      const reader = deletionReader({ client, userId, cache, signal });
      assertOrganizationReader(reader);
      try {
        const { data } = await postApiV1OrganizationDeletionReview({
          client,
          body: { organizationSlugId },
          signal,
          throwOnError: true,
        });
        return data;
      } finally {
        assertOrganizationReader(reader);
      }
    },
    staleTime: 0,
    gcTime: 0,
    ...safeReadRetry,
  });
}

export function organizationDeletionOutcomeOptions({
  client,
  userId,
  organizationSlugId,
  reviewProof,
}: Scope & { reviewProof: string }) {
  return queryOptions({
    queryKey: [organizationDeletionKey, userId, organizationSlugId, "outcome"],
    meta: { privateResultsUserId: userId },
    queryFn: async ({ client: cache, signal }) => {
      const reader = deletionReader({ client, userId, cache, signal });
      assertOrganizationReader(reader);
      try {
        const { data } = await postApiV1OrganizationDeletionOutcome({
          client,
          body: { organizationSlugId, reviewProof },
          signal,
          throwOnError: true,
        });
        return data;
      } finally {
        assertOrganizationReader(reader);
      }
    },
    staleTime: 0,
    gcTime: 0,
    ...safeReadRetry,
  });
}

export function pendingOrganizationDeletion({
  userId,
  organizationSlugId,
}: Omit<Scope, "client">) {
  const key = `agora.organization-deletion:${userId}:${organizationSlugId}`;
  return {
    read: () => {
      try {
        const proof = organizationDeletionProof.safeParse(
          sessionStorage.getItem(key),
        );
        if (proof.success) return proof.data;
        sessionStorage.removeItem(key);
      } catch {
        // The current visit can still check in memory.
      }
    },
    store: (proof?: string) => {
      try {
        if (proof) sessionStorage.setItem(key, proof);
        else sessionStorage.removeItem(key);
      } catch {
        // The current visit can still check in memory.
      }
    },
  };
}

export async function refreshAfterOrganizationDeletion({
  cache,
  userId,
  organizationSlugId,
}: Omit<Scope, "client"> & { cache: QueryClient }) {
  const membershipKey = organizationMembershipsKey(userId);
  reconcileOrganizationProjectAccess({
    cache,
    userId,
    organizationSlugId,
    role: undefined,
  });
  const roster: QueryFilters = {
    queryKey: [organizationRosterKey, userId],
    predicate: ({ queryKey }) => queryKey[3] === organizationSlugId,
  };
  await Promise.all([
    cache.cancelQueries({ queryKey: membershipKey }),
    cache.cancelQueries(roster),
  ]);
  cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
    { queryKey: membershipKey },
    (previous) =>
      previous && {
        organizations: previous.organizations.filter(
          (organization) =>
            organization.organizationSlugId !== organizationSlugId,
        ),
      },
  );
  cache.setQueriesData(roster, () => null);
  clearOrganizationProfileAccess({
    cache,
    userId,
    unavailable: (slugId) => slugId === organizationSlugId,
  });
  const affected = [
    { queryKey: ["organization-pages"] },
    { queryKey: ["participant-project-page"] },
  ];
  for (const filter of affected) {
    void cache.cancelQueries(filter);
    cache.removeQueries({ ...filter, type: "inactive" });
    void cache.invalidateQueries(filter);
  }
  void cache.invalidateQueries({ queryKey: membershipKey });
}
