import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import type { Locale } from "#lib/paraglide/runtime.js";

import { throwIfAborted } from "../../../../shared/src/browser/abort.js";
import { ApiRequestError, hasHttpStatus } from "./api-request-error.js";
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
  PostApiV1ProjectManagementOwnershipEmailData,
  PostApiV1ProjectManagementOwnershipIncomingResponse,
  PostApiV1ProjectManagementOwnershipReadResponse,
  PostApiV1ProjectManagementOwnershipReviewResponse,
} from "./generated/types.gen.js";
import {
  isTransientReadFailure,
  safeReadRetry,
  waitForRead,
} from "./safe-read-retry.js";
import { SessionChangedError } from "./session-changed-error.js";

export const projectOwnershipKey = "project-ownership";
type Incoming = PostApiV1ProjectManagementOwnershipIncomingResponse[number];
type Pending = Extract<
  PostApiV1ProjectManagementOwnershipReviewResponse,
  { status: "pending" }
>;

// OpenAPI loses the recipient exclusivity refinements. Only senders see
// an email address; only the recipient's pending review has a choice list.
export type ProjectOwnershipInvitation<EmailFields = unknown> = Omit<
  Incoming,
  "recipient"
> &
  (
    | {
        recipientKind: "organization";
        recipient: NonNullable<Incoming["recipient"]>;
      }
    | ({ recipientKind: "email" } & EmailFields)
  );
type OutgoingInvitation = ProjectOwnershipInvitation<{
  recipientEmail: string;
}>;
export type ProjectOwnershipState = Omit<
  PostApiV1ProjectManagementOwnershipReadResponse,
  "invitations"
> & { invitations: OutgoingInvitation[] };
type ProjectOwnershipReview =
  | Exclude<PostApiV1ProjectManagementOwnershipReviewResponse, Pending>
  | ({ status: "pending" } & ProjectOwnershipInvitation<{
      organizations: NonNullable<Pending["organizations"]>;
    }>);

function outgoingInvitation({
  recipient,
  recipientEmail,
  ...invitation
}: PostApiV1ProjectManagementOwnershipReadResponse["invitations"][number]): OutgoingInvitation {
  if (recipient && recipientEmail === undefined)
    return { ...invitation, recipientKind: "organization", recipient };
  if (!recipient && recipientEmail !== undefined)
    return { ...invitation, recipientKind: "email", recipientEmail };
  throw new ApiRequestError({ kind: "invalid-response" });
}

function ownershipReview(
  data: PostApiV1ProjectManagementOwnershipReviewResponse,
): ProjectOwnershipReview {
  if (data.status !== "pending") return data;
  const { recipient, organizations, ...invitation } = data;
  if (recipient && organizations === undefined)
    return { ...invitation, recipientKind: "organization", recipient };
  if (!recipient && organizations !== undefined)
    return { ...invitation, recipientKind: "email", organizations };
  throw new ApiRequestError({ kind: "invalid-response" });
}

export type ProjectOwnershipDecision = { invitationSlugId: string } & (
  | { decision: "decline" }
  | {
      decision: "accept";
      recipientKind: "organization" | "email";
      targetSlugId: string;
    }
);

export function confirmsOwnershipDecision({
  review,
  submitted,
}: {
  review: ProjectOwnershipReview;
  submitted: ProjectOwnershipDecision;
}) {
  if (
    review.status === "unavailable" ||
    review.invitationSlugId !== submitted.invitationSlugId
  )
    return false;
  if (submitted.decision === "decline") return review.status === "declined";
  // Older receipts omitted the target. Only a fixed recipient is implicit.
  return (
    review.status === "accepted" &&
    (review.targetSlugId === submitted.targetSlugId ||
      (review.targetSlugId === undefined &&
        submitted.recipientKind === "organization"))
  );
}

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
        const rows = cache.getQueryData<ProjectOwnershipInvitation[]>(queryKey);
        return (
          state.fetchStatus !== "idle" ||
          !!rows?.some(
            (row) =>
              row.recipientKind === "organization" &&
              lostAdmin(row.recipient.organizationSlugId),
          )
        );
      }
      if (section === "review") {
        const data = cache.getQueryData<ProjectOwnershipReview>(queryKey);
        if (state.fetchStatus !== "idle") return true;
        if (data?.status === "accepted")
          return (
            data.targetSlugId === undefined || lostAdmin(data.targetSlugId)
          );
        if (data?.status !== "pending") return false;
        return data.recipientKind === "organization"
          ? lostAdmin(data.recipient.organizationSlugId)
          : data.organizations.some((org) => lostAdmin(org.organizationSlugId));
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
  key: readonly (string | undefined)[];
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
              throwIfAborted(signal);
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
    read: async (options) => {
      const { data } = await postApiV1ProjectManagementOwnershipRead({
        ...options,
        body: { projectSlugId },
      });
      return {
        data: {
          ...data,
          invitations: data.invitations.map(outgoingInvitation),
        },
      };
    },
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
    key: ["search", projectSlugId, senderSlugId, query],
    read:
      !senderSlugId || !query
        ? undefined
        : async (options) => {
            // TanStack cancels the previous term as the input changes. Let it
            // settle before asking the API to search localized names and handles.
            await waitForRead({ delayMs: 250, signal: options.signal });
            throwIfAborted(options.signal);
            return await postApiV1ProjectManagementOwnershipSearch({
              ...options,
              body: { projectSlugId, senderSlugId, query },
            });
          },
  });
}

// A legacy UUID and the current invitation slug can open the same review.
export function retireOwnershipInvitation({
  cache,
  userId,
  reference,
  invitationSlugId,
  outcome,
  readingLocale,
}: {
  cache: QueryClient;
  userId: string;
  reference: string;
  invitationSlugId: string;
  outcome: Exclude<ProjectOwnershipReview, { status: "pending" }>;
  readingLocale?: Locale;
}) {
  const language =
    readingLocale && apiLanguageHeaders(readingLocale)["Accept-Language"];
  const reviews = {
    queryKey: [projectOwnershipKey, userId, "review"],
    predicate: ({ queryKey }) => {
      if (queryKey[3] === reference) return queryKey.at(-1) !== language;
      if (queryKey[3] === invitationSlugId) return true;
      const cached = cache.getQueryData<ProjectOwnershipReview>(queryKey);
      return (
        !!cached &&
        cached.status !== "unavailable" &&
        cached.invitationSlugId === invitationSlugId
      );
    },
  } satisfies QueryFilters;
  void cache.cancelQueries(reviews);
  cache.setQueriesData<ProjectOwnershipReview>(reviews, outcome);
  const lists = { queryKey: [projectOwnershipKey, userId, "incoming"] };
  void cache.cancelQueries(lists);
  cache.setQueriesData<ProjectOwnershipInvitation[]>(lists, (rows) =>
    rows?.filter((row) => row.invitationSlugId !== invitationSlugId),
  );
  void cache.invalidateQueries(lists);
}

export function reviewProjectOwnershipOptions(
  scope: ReadScope & { invitationSlugId: string; enabled: boolean },
) {
  return projectOwnershipQuery<ProjectOwnershipReview>({
    ...scope,
    key: ["review", scope.invitationSlugId],
    reconcile: ({ cache, userId, data, previous }) => {
      if (data.status === "pending") return;
      retireOwnershipInvitation({
        cache,
        userId,
        reference: scope.invitationSlugId,
        invitationSlugId:
          data.status !== "unavailable"
            ? data.invitationSlugId
            : previous && previous.status !== "unavailable"
              ? previous.invitationSlugId
              : scope.invitationSlugId,
        outcome: data,
        readingLocale: scope.locale,
      });
    },
    read: scope.enabled
      ? async (options) => {
          try {
            const { data } = await postApiV1ProjectManagementOwnershipReview({
              ...options,
              body: { invitationSlugId: scope.invitationSlugId },
            });
            return { data: ownershipReview(data) };
          } catch (error) {
            if (!hasHttpStatus(error, [403, 404])) throw error;
            return { data: { status: "unavailable" } };
          }
        }
      : undefined,
  });
}

export function incomingProjectOwnershipOptions(scope: ReadScope) {
  return projectOwnershipQuery<ProjectOwnershipInvitation[]>({
    ...scope,
    key: ["incoming"],
    reconcile: ({ cache, userId, data, otherLocales }) => {
      const pending = new Set(data.map((row) => row.invitationSlugId));
      void cache.cancelQueries(otherLocales);
      cache.setQueriesData<ProjectOwnershipInvitation[]>(otherLocales, (rows) =>
        rows?.filter((row) => pending.has(row.invitationSlugId)),
      );
      const filters = { queryKey: [projectOwnershipKey, userId, "review"] };
      for (const [
        queryKey,
        review,
      ] of cache.getQueriesData<ProjectOwnershipReview>(filters)) {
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
    read: async (options) => {
      const { data } = await postApiV1ProjectManagementOwnershipIncoming({
        ...options,
        body: {},
      });
      return {
        data: data.map(
          ({ recipient, ...invitation }): ProjectOwnershipInvitation =>
            recipient
              ? { ...invitation, recipientKind: "organization", recipient }
              : { ...invitation, recipientKind: "email" },
        ),
      };
    },
  });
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
  body:
    ProjectOwnershipDecision | { decision: "cancel"; invitationSlugId: string };
}) {
  const { data } = await postApiV1ProjectManagementOwnershipDecide({
    client,
    body: {
      invitationSlugId: body.invitationSlugId,
      decision: body.decision,
      ...(body.decision === "accept" && body.recipientKind === "email"
        ? { targetSlugId: body.targetSlugId }
        : {}),
    },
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
