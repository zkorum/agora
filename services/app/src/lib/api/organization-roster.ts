import {
  type QueryClient,
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import { getLocale, type Locale } from "#lib/paraglide/runtime.js";

import { organizationRosterRequest } from "../../../../shared/src/types/organization-roster.js";
import {
  ApiRequestError,
  hasHttpStatus,
  InvitationEmailRejectedError,
} from "./api-request-error.js";
import { apiLanguageHeaders } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1OrganizationInvitationsCheckEmail,
  postApiV1OrganizationInvitationsCreate,
  postApiV1OrganizationInvitationsPending,
  postApiV1OrganizationMembersChangeRole,
  postApiV1OrganizationMembersGet,
  postApiV1OrganizationMembershipsList,
  postApiV1OrganizationMembershipsStatus,
} from "./generated/sdk.gen.js";
import type {
  PostApiV1OrganizationInvitationsCheckEmailData,
  PostApiV1OrganizationInvitationsCreateData,
  PostApiV1OrganizationInvitationsPendingResponse,
  PostApiV1OrganizationMembersChangeRoleData,
  PostApiV1OrganizationMembersGetResponse,
  PostApiV1OrganizationMembershipsListResponse,
  PostApiV1OrganizationMembershipsStatusResponse,
} from "./generated/types.gen.js";
import {
  cancelMembershipStatus,
  clearOrganizationProfileAccess,
  denyOrganizationProfileAccess,
  organizationMembershipsKey,
  organizationMembershipStatusKey,
  organizationRosterKey,
  pendingInvitationsKey,
  rosterKey,
} from "./organization-management-cache.js";
import { reconcileOrganizationProjectAccess } from "./organization-project-access.js";
import {
  assertOrganizationReader,
  checkOrganizationReadSignal,
} from "./organization-read.js";
import { safeReadRetry } from "./safe-read-retry.js";

export type OrganizationMemberships =
  PostApiV1OrganizationMembershipsListResponse["organizations"];
export type OrganizationRoster = PostApiV1OrganizationMembersGetResponse;
export type OrganizationPendingInvitations =
  PostApiV1OrganizationInvitationsPendingResponse;

export async function checkOrganizationInvitationEmail({
  client,
  body,
  signal,
}: {
  client: Client;
  body: PostApiV1OrganizationInvitationsCheckEmailData["body"];
  signal: AbortSignal;
}) {
  checkOrganizationReadSignal(signal);
  try {
    const { data } = await postApiV1OrganizationInvitationsCheckEmail({
      client,
      body,
      signal,
      throwOnError: true,
    });
    return data;
  } finally {
    checkOrganizationReadSignal(signal);
  }
}

export async function createOrganizationInvitation({
  client,
  body,
  signal,
}: {
  client: Client;
  body: PostApiV1OrganizationInvitationsCreateData["body"];
  signal: AbortSignal;
}) {
  try {
    const { data } = await postApiV1OrganizationInvitationsCreate({
      client,
      body,
      signal,
      throwOnError: true,
    });
    if (data.email !== body.email || data.role !== body.role)
      throw new ApiRequestError({ kind: "invalid-response" });
    return { kind: "created", invitation: data } as const;
  } catch (error) {
    if (error instanceof InvitationEmailRejectedError)
      return { kind: "rejected", status: error.status } as const;
    throw error;
  }
}

export async function changeOrganizationMemberRole({
  client,
  body,
  signal,
}: {
  client: Client;
  body: PostApiV1OrganizationMembersChangeRoleData["body"];
  signal: AbortSignal;
}) {
  const { data } = await postApiV1OrganizationMembersChangeRole({
    client,
    body,
    signal,
    throwOnError: true,
  });
  if (
    data.organizationMembershipSlugId !== body.organizationMembershipSlugId ||
    data.role !== body.role
  )
    throw new ApiRequestError({ kind: "invalid-response" });
  return data;
}

interface Session {
  client: Client | undefined;
  getUserId: () => string | undefined;
  onSessionError: (error: unknown) => void;
}

function isAccessDenied(error: unknown) {
  return hasHttpStatus(error, [401, 403, 404]);
}

interface MembershipScope {
  cache: QueryClient;
  userId: string;
  organizationSlugId: string;
}

function clearAdminAccess({
  cache,
  userId,
  organizationSlugId,
}: MembershipScope) {
  clearOrganizationProfileAccess({
    cache,
    userId,
    unavailable: (id) => id === organizationSlugId,
  });
  const pending = {
    queryKey: pendingInvitationsKey(userId, organizationSlugId),
    exact: true,
  };
  void cache.cancelQueries(pending);
  cache.setQueriesData(pending, () => null);
  cache.removeQueries({ ...pending, type: "inactive" });
}

// Back can show a cached roster while its refresh is offline. A confirmed
// demotion must already be reflected in that view.
function reconcileNonAdminRoster({
  cache,
  userId,
  organizationSlugId,
  role,
}: MembershipScope & {
  role: Exclude<OrganizationRoster["viewerRole"], "admin">;
}) {
  const queryKey = rosterKey(userId, organizationSlugId);
  const cached = cache.getQueryData<OrganizationRoster | null>(queryKey);
  const fetching = cache.getQueryState(queryKey)?.fetchStatus === "fetching";
  if (!fetching && (!cached || cached.viewerRole === role)) return;
  const filter = { queryKey, exact: true };
  void cache.cancelQueries(filter);
  if (cached && cached.viewerRole !== role) {
    cache.setQueryData<OrganizationRoster>(queryKey, {
      ...cached,
      viewerRole: role,
      members: cached.members.map(({ edit: _edit, ...member }) => ({
        ...member,
        role: member.isViewer ? role : member.role,
      })),
    });
  }
  if (fetching) void cache.invalidateQueries(filter);
}

function reconcileMembership(
  scope: MembershipScope & {
    role: OrganizationRoster["viewerRole"] | undefined;
  },
) {
  reconcileOrganizationProjectAccess(scope);
  const { cache, userId, organizationSlugId, role } = scope;
  // Fence an older list reply before updating the role shown on Back.
  const lists = { queryKey: organizationMembershipsKey(userId) };
  const fetching = cache.isFetching(lists) > 0;
  if (fetching) void cache.cancelQueries(lists);
  cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
    lists,
    (previous) =>
      previous && {
        organizations: previous.organizations.flatMap((org) => {
          if (org.organizationSlugId !== organizationSlugId) return [org];
          return role ? [{ ...org, role }] : [];
        }),
      },
  );
  if (fetching) void cache.invalidateQueries(lists);
}

export function clearUnavailableOrganizationAccess({
  cache,
  userId,
  organizationSlugId,
  status,
}: MembershipScope & {
  status: Exclude<
    PostApiV1OrganizationMembershipsStatusResponse["status"],
    "active"
  >;
}) {
  reconcileMembership({ cache, userId, organizationSlugId, role: undefined });
  clearAdminAccess({ cache, userId, organizationSlugId });
  const roster = {
    queryKey: rosterKey(userId, organizationSlugId),
    exact: true,
  };
  void cache.cancelQueries(roster);
  cache.setQueriesData(roster, () => null);
  if (status === "organization_deleted") {
    for (const key of [
      "organization-pages",
      "participant-project-page",
      "explore-projects",
    ]) {
      const filter = { queryKey: [key] };
      void cache.cancelQueries(filter);
      cache.removeQueries({ ...filter, type: "inactive" });
      void cache.invalidateQueries(filter);
    }
  }
}

// A failed private read cannot distinguish a lost role from a deleted
// organization. Resolve the reason separately so the editor closes immediately.
export function organizationMembershipStatusQueryOptions({
  client,
  getUserId,
  onSessionError,
  organizationSlugId,
}: Session & { organizationSlugId: string }) {
  const userId = getUserId();
  return queryOptions({
    queryKey: [organizationMembershipStatusKey, userId, organizationSlugId],
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ signal, client: cache }) => {
            const reader = { userId, getUserId, signal };
            assertOrganizationReader(reader);
            const request = organizationRosterRequest.safeParse({
              organizationSlugId,
            });
            if (!request.success) return { status: "unavailable" } as const;
            try {
              const { data } = await postApiV1OrganizationMembershipsStatus({
                client,
                body: request.data,
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              const scope = { cache, userId, organizationSlugId };
              // A successful "unavailable" also rules out current access,
              // including after the membership history has been purged.
              if (data.status !== "active") {
                clearUnavailableOrganizationAccess({
                  ...scope,
                  status: data.status,
                });
              } else if (data.role !== "admin") {
                clearAdminAccess(scope);
                reconcileNonAdminRoster({ ...scope, role: data.role });
                reconcileMembership({ ...scope, role: data.role });
              }
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (isAccessDenied(error) || hasHttpStatus(error, 400))
                return { status: "unavailable" } as const;
              throw error;
            }
          }
        : skipToken,
    gcTime: 0,
    staleTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    ...safeReadRetry,
  });
}

export function organizationMembershipsQueryOptions({
  client,
  getUserId,
  onSessionError,
  locale = getLocale(),
}: Session & { locale?: Locale }) {
  const userId = getUserId();
  const headers = apiLanguageHeaders(locale);
  const language = headers["Accept-Language"];
  const prefix = organizationMembershipsKey(userId);
  const otherLanguages: QueryFilters = {
    queryKey: prefix,
    predicate: ({ queryKey }) => queryKey.at(-1) !== language,
  };
  return queryOptions({
    queryKey: [...prefix, language],
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ client: cache, signal }) => {
            const reader = { userId, getUserId, signal };
            assertOrganizationReader(reader);
            cancelMembershipStatus({ cache, userId });
            const clearPrivateLists = (
              predicate?: QueryFilters["predicate"],
            ) => {
              const filter: QueryFilters = {
                queryKey: [organizationRosterKey, userId],
                predicate: (query) =>
                  query.queryKey[2] !== "memberships" &&
                  (predicate?.(query) ?? true),
              };
              void cache.cancelQueries(filter);
              cache.setQueriesData<
                | PostApiV1OrganizationMembersGetResponse
                | PostApiV1OrganizationInvitationsPendingResponse
                | null
              >(filter, () => null);
              cache.removeQueries({ ...filter, type: "inactive" });
            };
            try {
              const { data } = await postApiV1OrganizationMembershipsList({
                client,
                body: {},
                headers,
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              reconcileOrganizationProjectAccess({
                cache,
                userId,
                organizations: data.organizations,
              });
              // A new membership result settles access in every language.
              // Never copy localized profile text into another language's list.
              const current = new Map(
                data.organizations.map((org) => [org.organizationSlugId, org]),
              );
              void cache.cancelQueries(otherLanguages);
              cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
                otherLanguages,
                (previous) =>
                  previous && {
                    organizations: previous.organizations.flatMap((org) => {
                      const row = current.get(org.organizationSlugId);
                      if (!row) return [];
                      return [
                        {
                          ...org,
                          role: row.role,
                          organizationHandle: row.organizationHandle,
                          publicProfile: row.publicProfile,
                        },
                      ];
                    }),
                  },
              );
              const adminMemberships = new Set(
                data.organizations.flatMap(({ organizationSlugId, role }) =>
                  role === "admin" ? [organizationSlugId] : [],
                ),
              );
              clearOrganizationProfileAccess({
                cache,
                userId,
                unavailable: (id) => !adminMemberships.has(id),
              });
              clearPrivateLists(
                ({ queryKey: [, , section, slugId] }) =>
                  typeof slugId === "string" &&
                  (!current.has(slugId) ||
                    (section === "pending-invitations" &&
                      !adminMemberships.has(slugId))),
              );
              for (const { organizationSlugId, role } of data.organizations) {
                if (role === "admin") continue;
                reconcileNonAdminRoster({
                  cache,
                  userId,
                  organizationSlugId,
                  role,
                });
              }
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (!isAccessDenied(error)) throw error;
              reconcileOrganizationProjectAccess({
                cache,
                userId,
                organizations: [],
              });
              void cache.cancelQueries(otherLanguages);
              cache.setQueriesData(otherLanguages, () => null);
              clearOrganizationProfileAccess({
                cache,
                userId,
                unavailable: () => true,
              });
              clearPrivateLists();
              return null;
            }
          }
        : skipToken,
    ...safeReadRetry,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function organizationPendingInvitationsQueryOptions({
  client,
  getUserId,
  onSessionError,
  organizationSlugId,
}: Session & { organizationSlugId: string }) {
  const userId = getUserId();
  return queryOptions({
    queryKey: pendingInvitationsKey(userId, organizationSlugId),
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ client: cache, signal }) => {
            const reader = { userId, getUserId, signal };
            assertOrganizationReader(reader);
            try {
              const { data } = await postApiV1OrganizationInvitationsPending({
                client,
                body: { organizationSlugId },
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (!isAccessDenied(error)) throw error;
              denyOrganizationProfileAccess({
                cache,
                userId,
                organizationSlugId,
                except: "pending-invitations",
              });
              return null;
            }
          }
        : skipToken,
    ...safeReadRetry,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function organizationRosterQueryOptions({
  client,
  getUserId,
  onSessionError,
  organizationSlugId,
}: Session & { organizationSlugId: string }) {
  const userId = getUserId();
  return queryOptions({
    queryKey: rosterKey(userId, organizationSlugId),
    meta: { privateResultsUserId: userId },
    queryFn:
      client && userId
        ? async ({ client: cache, signal }) => {
            const reader = { userId, getUserId, signal };
            assertOrganizationReader(reader);
            const scope = { cache, userId, organizationSlugId };
            cancelMembershipStatus(scope);
            try {
              const { data } = await postApiV1OrganizationMembersGet({
                client,
                body: { organizationSlugId },
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              if (data.viewerRole !== "admin") {
                clearAdminAccess(scope);
                reconcileMembership({ ...scope, role: data.viewerRole });
              }
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (isAccessDenied(error)) {
                clearAdminAccess(scope);
                reconcileMembership({ ...scope, role: undefined });
                return null;
              }
              if (hasHttpStatus(error, 400)) {
                clearAdminAccess(scope);
                return null;
              }
              throw error;
            }
          }
        : skipToken,
    ...safeReadRetry,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}
