import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { hasHttpStatus } from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1ProjectManagementOwnershipCancellation,
  postApiV1ProjectManagementOwnershipChange,
  postApiV1ProjectManagementOwnershipDecide,
  postApiV1ProjectManagementOwnershipEmail,
  postApiV1ProjectManagementOwnershipIncoming,
  postApiV1ProjectManagementOwnershipRead,
  postApiV1ProjectManagementOwnershipReview,
  postApiV1ProjectManagementOwnershipSearch,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1ProjectManagementOwnershipChangeData,
  PostApiV1ProjectManagementOwnershipDecideData,
  PostApiV1ProjectManagementOwnershipEmailData,
  PostApiV1ProjectManagementOwnershipIncomingResponse,
  PostApiV1ProjectManagementOwnershipReadResponse,
  PostApiV1ProjectManagementOwnershipReviewResponse,
} from "./generated/types.gen.js";
import { isTransientReadFailure, safeReadRetry } from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export const projectOwnershipKey = "project-ownership";
export type ProjectOwnershipState =
  PostApiV1ProjectManagementOwnershipReadResponse;

// Invitation details require an Admin grant on the sender or recipient,
// independently of ordinary project access through any other owner.
export function clearUnavailableOwnershipGrants({
  cache,
  userId,
  lostAdmin,
}: {
  cache: QueryClient;
  userId: string;
  lostAdmin: (organizationSlugId: string) => boolean;
}) {
  const filters = {
    queryKey: [projectOwnershipKey, userId],
    predicate: ({ queryKey, state }) => {
      const section = queryKey[2];
      if (section === "search")
        return typeof queryKey[4] === "string" && lostAdmin(queryKey[4]);
      if (section === "project") {
        const data = cache.getQueryData<ProjectOwnershipState>(queryKey);
        return (
          !!data?.senderSlugIds.some(lostAdmin) ||
          (state.fetchStatus !== "idle" &&
            (!data ||
              data.owners.some((owner) => lostAdmin(owner.organizationSlugId))))
        );
      }
      if (section === "incoming") {
        const rows =
          cache.getQueryData<PostApiV1ProjectManagementOwnershipIncomingResponse>(
            queryKey,
          );
        return (
          state.fetchStatus !== "idle" ||
          !!rows?.some(
            (row) =>
              row.recipient && lostAdmin(row.recipient.organizationSlugId),
          )
        );
      }
      if (section === "review") {
        const data =
          cache.getQueryData<PostApiV1ProjectManagementOwnershipReviewResponse>(
            queryKey,
          );
        if (state.fetchStatus !== "idle") return true;
        if (data?.status !== "pending") return false;
        return data.recipient
          ? lostAdmin(data.recipient.organizationSlugId)
          : !!data.organizations?.some((org) =>
              lostAdmin(org.organizationSlugId),
            );
      }
      return false;
    },
  } satisfies QueryFilters;
  // Reset changes the predicate's inputs. Refetch open panels by their
  // exact keys, so a newly empty query still gets its authorized projection.
  for (const { queryKey } of cache.getQueryCache().findAll(filters))
    void cache.resetQueries({ queryKey, exact: true });
}

interface ReadScope {
  session: {
    readonly client: Client | undefined;
    readonly userId: string | undefined;
    readonly reportSessionError: (error: unknown) => void;
  };
  locale: Locale;
}

function projectOwnershipQuery<T>({
  session,
  locale,
  key,
  read,
  reconcile,
}: ReadScope & {
  key: readonly string[];
  read:
    | ((options: {
        client: Client;
        headers: ReturnType<typeof apiLanguageHeaders>;
        signal: AbortSignal;
        throwOnError: true;
      }) => Promise<{ data: T }>)
    | undefined;
  reconcile?: (result: {
    cache: QueryClient;
    userId: string;
    data: T;
    previous: T | undefined;
    otherLocales: QueryFilters;
  }) => void;
}) {
  const { client, userId } = session;
  const headers = apiLanguageHeaders(locale);
  const resourceKey = [projectOwnershipKey, userId, ...key];
  const language = headers["Accept-Language"];
  return queryOptions({
    queryKey: [...resourceKey, language],
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId && read
        ? async ({ client: cache, signal, queryKey }) => {
            const otherLocales = {
              queryKey: resourceKey,
              predicate: (query) => query.queryKey.at(-1) !== language,
            } satisfies QueryFilters;
            try {
              const { data } = await read({
                client,
                headers,
                signal,
                throwOnError: true,
              });
              signal.throwIfAborted();
              if (session.userId !== userId) throw new SessionChangedError();
              reconcile?.({
                cache,
                userId,
                data,
                previous: cache.getQueryData<T>(queryKey),
                otherLocales,
              });
              return data;
            } catch (error) {
              if (!signal.aborted && session.userId === userId) {
                session.reportSessionError(error);
                if (
                  error instanceof Error &&
                  hasHttpStatus(error, [401, 403, 404])
                ) {
                  // A sender denial covers every search term for that sender.
                  const deniedKey =
                    key[0] === "search"
                      ? resourceKey.slice(0, -1)
                      : resourceKey;
                  const queries = cache
                    .getQueryCache()
                    .findAll({ queryKey: deniedKey });
                  if (key[0] === "project") {
                    queries.push(
                      ...cache.getQueryCache().findAll({
                        queryKey: [
                          projectOwnershipKey,
                          userId,
                          "search",
                          key[1],
                        ],
                      }),
                    );
                  }
                  for (const query of queries) {
                    if (query.queryKey !== queryKey)
                      void query.cancel({ silent: true });
                    // A later network failure must not reveal the last authorized data.
                    query.setState({
                      data: undefined,
                      dataUpdatedAt: 0,
                      error,
                      status: "error",
                      fetchStatus: "idle",
                    });
                  }
                }
              }
              throw error;
            }
          }
        : skipToken,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    ...safeReadRetry,
  });
}

export function projectOwnershipOptions(
  scope: ReadScope & { projectSlugId: string },
) {
  const { projectSlugId } = scope;
  return projectOwnershipQuery<ProjectOwnershipState>({
    ...scope,
    key: ["project", projectSlugId],
    reconcile: ({ cache, userId, data, otherLocales }) => {
      const senders = new Set(data.senderSlugIds);
      const invitations = new Set(
        data.invitations.map((item) => item.invitationSlugId),
      );
      // The project can remain visible after the account loses an owner's admin role.
      // Retain translated names, but never a sender or outgoing invitation no longer visible.
      void cache.cancelQueries(otherLocales);
      cache.setQueriesData<ProjectOwnershipState>(
        otherLocales,
        (previous) =>
          previous && {
            ...previous,
            senderSlugIds: previous.senderSlugIds.filter((slugId) =>
              senders.has(slugId),
            ),
            invitations: previous.invitations.filter((item) =>
              invitations.has(item.invitationSlugId),
            ),
            owners: previous.owners.filter((owner) =>
              data.owners.some(
                (item) => item.organizationSlugId === owner.organizationSlugId,
              ),
            ),
          },
      );
      cache.removeQueries({
        queryKey: [projectOwnershipKey, userId, "search", projectSlugId],
        predicate: ({ queryKey }) =>
          typeof queryKey[4] === "string" && !senders.has(queryKey[4]),
      });
    },
    read: (options) =>
      postApiV1ProjectManagementOwnershipRead({
        ...options,
        body: { projectSlugId },
      }),
  });
}

export function searchProjectOwnershipOptions(
  scope: ReadScope & {
    projectSlugId: string;
    senderSlugId: string | undefined;
    query: string;
  },
) {
  const { projectSlugId, senderSlugId, query } = scope;
  return projectOwnershipQuery({
    ...scope,
    key: ["search", projectSlugId, senderSlugId ?? "", query],
    read:
      !senderSlugId || !query
        ? undefined
        : async (options) => {
            // TanStack cancels the previous term as the input changes. Let it
            // settle before asking the API to search localized names and handles.
            await new Promise<void>((resolve) => setTimeout(resolve, 250));
            options.signal.throwIfAborted();
            return await postApiV1ProjectManagementOwnershipSearch({
              ...options,
              body: { projectSlugId, senderSlugId, query },
            });
          },
  });
}

export function reviewProjectOwnershipOptions(
  scope: ReadScope & { invitationSlugId: string; enabled: boolean },
) {
  return projectOwnershipQuery<PostApiV1ProjectManagementOwnershipReviewResponse>(
    {
      ...scope,
      key: ["review", scope.invitationSlugId],
      reconcile: ({ cache, userId, data, previous }) => {
        if (data.status === "pending") return;
        const slug =
          data.status !== "unavailable"
            ? data.invitationSlugId
            : previous && previous.status !== "unavailable"
              ? previous.invitationSlugId
              : scope.invitationSlugId;
        // A legacy UUID and the current invitation slug can open the same review.
        const language = apiLanguageHeaders(scope.locale)["Accept-Language"];
        const otherReviews = {
          queryKey: [projectOwnershipKey, userId, "review"],
          predicate: ({ queryKey }) => {
            const reference = queryKey[3];
            if (reference === scope.invitationSlugId)
              return queryKey.at(-1) !== language;
            if (reference === slug) return true;
            const cached =
              cache.getQueryData<PostApiV1ProjectManagementOwnershipReviewResponse>(
                queryKey,
              );
            return (
              !!cached &&
              cached.status !== "unavailable" &&
              cached.invitationSlugId === slug
            );
          },
        } satisfies QueryFilters;
        void cache.cancelQueries(otherReviews);
        cache.setQueriesData<PostApiV1ProjectManagementOwnershipReviewResponse>(
          otherReviews,
          () => data,
        );
        const lists = { queryKey: [projectOwnershipKey, userId, "incoming"] };
        void cache.cancelQueries(lists);
        cache.setQueriesData<PostApiV1ProjectManagementOwnershipIncomingResponse>(
          lists,
          (rows) => rows?.filter((row) => row.invitationSlugId !== slug),
        );
        void cache.invalidateQueries(lists);
      },
      read: scope.enabled
        ? (options) =>
            postApiV1ProjectManagementOwnershipReview({
              ...options,
              body: { invitationSlugId: scope.invitationSlugId },
            })
        : undefined,
    },
  );
}

export function incomingProjectOwnershipOptions(scope: ReadScope) {
  return projectOwnershipQuery<PostApiV1ProjectManagementOwnershipIncomingResponse>(
    {
      ...scope,
      key: ["incoming"],
      reconcile: ({ cache, userId, data, otherLocales }) => {
        const pending = new Set(data.map((row) => row.invitationSlugId));
        void cache.cancelQueries(otherLocales);
        cache.setQueriesData<PostApiV1ProjectManagementOwnershipIncomingResponse>(
          otherLocales,
          (rows) => rows?.filter((row) => pending.has(row.invitationSlugId)),
        );
        const filters = { queryKey: [projectOwnershipKey, userId, "review"] };
        for (const [
          queryKey,
          review,
        ] of cache.getQueriesData<PostApiV1ProjectManagementOwnershipReviewResponse>(
          filters,
        )) {
          if (
            review?.status !== "pending" ||
            pending.has(review.invitationSlugId)
          )
            continue;
          // The list does not distinguish a decision from lost recipient access.
          // Discard the pending details and let an open review check its receipt.
          const exact = { queryKey, exact: true };
          cache.removeQueries({ ...exact, type: "inactive" });
          void cache.resetQueries({ ...exact, type: "active" });
        }
      },
      read: (options) =>
        postApiV1ProjectManagementOwnershipIncoming({ ...options, body: {} }),
    },
  );
}

export async function changeProjectOwnership({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ProjectManagementOwnershipChangeData["body"];
}) {
  const { data } = await postApiV1ProjectManagementOwnershipChange({
    client,
    body,
    throwOnError: true,
  });
  return data;
}

export async function inviteProjectOwnerByEmail({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ProjectManagementOwnershipEmailData["body"];
}) {
  const { data } = await postApiV1ProjectManagementOwnershipEmail({
    client,
    body,
    throwOnError: true,
  });
  return data;
}

export async function decideProjectOwnership({
  client,
  body,
}: {
  client: Client;
  body: PostApiV1ProjectManagementOwnershipDecideData["body"];
}) {
  const { data } = await postApiV1ProjectManagementOwnershipDecide({
    client,
    body,
    throwOnError: true,
  });
  return data;
}

export async function checkProjectOwnershipCancellation({
  client,
  invitationSlugId,
}: {
  client: Client;
  invitationSlugId: string;
}) {
  const { data } = await postApiV1ProjectManagementOwnershipCancellation({
    client,
    body: { invitationSlugId },
    throwOnError: true,
  });
  return data.revoked;
}

export function visibleOwnershipData<T>({
  query,
  userId,
}: {
  query: { data: T | undefined; isError: boolean; error: unknown };
  userId: string | undefined;
}) {
  return userId && (!query.isError || isTransientReadFailure(query.error))
    ? query.data
    : undefined;
}

export function ownershipOrganizationLabel({
  name,
  organizationHandle,
}: {
  name: string;
  organizationHandle?: string;
}) {
  return organizationHandle ? `${name} (@${organizationHandle})` : name;
}
