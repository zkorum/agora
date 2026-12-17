import {
  type QueryFilters,
  queryOptions,
  skipToken,
} from "@tanstack/svelte-query";

import { getLocale, type Locale } from "#lib/paraglide/runtime.js";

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
} from "./generated/sdk.gen.js";
import type {
  PostApiV1OrganizationInvitationsCheckEmailData,
  PostApiV1OrganizationInvitationsCreateData,
  PostApiV1OrganizationInvitationsPendingResponse,
  PostApiV1OrganizationMembersChangeRoleData,
  PostApiV1OrganizationMembersGetResponse,
  PostApiV1OrganizationMembershipsListResponse,
} from "./generated/types.gen.js";
import {
  clearOrganizationProfileAccess,
  denyOrganizationProfileAccess,
  organizationMembershipsKey,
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
                const queryKey = rosterKey(userId, organizationSlugId);
                const cached = cache.getQueryData<OrganizationRoster | null>(
                  queryKey,
                );
                const fetching =
                  cache.getQueryState(queryKey)?.fetchStatus === "fetching";
                if (!fetching && (!cached || cached.viewerRole === role))
                  continue;
                // Back can show a cached roster while its refresh is offline.
                // A confirmed demotion must already be reflected in that view.
                const filter = { queryKey, exact: true };
                void cache.cancelQueries(filter);
                if (cached && cached.viewerRole !== role) {
                  cache.setQueryData<OrganizationRoster>(queryKey, {
                    ...cached,
                    viewerRole: role,
                    members: cached.members.map(
                      ({ edit: _edit, ...member }) => ({
                        ...member,
                        role: member.isViewer ? role : member.role,
                      }),
                    ),
                  });
                }
                if (fetching) void cache.invalidateQueries(filter);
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
            const clearPendingInvitations = () => {
              clearOrganizationProfileAccess({
                cache,
                userId,
                unavailable: (id) => id === organizationSlugId,
              });
              const queryKey = pendingInvitationsKey(
                userId,
                organizationSlugId,
              );
              void cache.cancelQueries({ queryKey, exact: true });
              if (cache.getQueryState(queryKey))
                cache.setQueryData(queryKey, null);
              cache.removeQueries({ queryKey, exact: true, type: "inactive" });
            };
            const reconcileMembership = (
              role: OrganizationRoster["viewerRole"] | undefined,
            ) => {
              reconcileOrganizationProjectAccess({
                cache,
                userId,
                organizationSlugId,
                role,
              });
              // Fence an older list reply before updating the role shown on
              // Back. Only a membership denial removes this organization.
              const filter = { queryKey: organizationMembershipsKey(userId) };
              const fetching = cache.isFetching(filter) > 0;
              if (fetching) void cache.cancelQueries(filter);
              cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
                filter,
                (previous) =>
                  previous && {
                    organizations: previous.organizations.flatMap((org) => {
                      if (org.organizationSlugId !== organizationSlugId)
                        return [org];
                      return role ? [{ ...org, role }] : [];
                    }),
                  },
              );
              if (fetching) void cache.invalidateQueries(filter);
            };
            try {
              const { data } = await postApiV1OrganizationMembersGet({
                client,
                body: { organizationSlugId },
                signal,
                throwOnError: true,
              });
              assertOrganizationReader(reader);
              if (data.viewerRole !== "admin") {
                clearPendingInvitations();
                reconcileMembership(data.viewerRole);
              }
              return data;
            } catch (error) {
              assertOrganizationReader(reader);
              onSessionError(error);
              if (hasHttpStatus(error, [401, 403, 404])) {
                clearPendingInvitations();
                reconcileMembership(undefined);
                return null;
              }
              if (hasHttpStatus(error, 400)) {
                clearPendingInvitations();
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
