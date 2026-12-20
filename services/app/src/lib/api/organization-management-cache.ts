import type { QueryClient, QueryFilters } from "@tanstack/svelte-query";

import type {
  PostApiV1OrganizationMembersGetResponse,
  PostApiV1OrganizationMembershipsListResponse,
  PostApiV1OrganizationProfileEditGetResponse,
} from "./generated/types.gen.js";
import { clearUnavailableOwnershipGrants } from "./project-ownership.js";

export const organizationHandleKey = "organization-handle";
export const organizationProfileEditKey = "organization-profile-edit";
export const organizationRosterKey = "organization-roster";
export const organizationMembershipStatusKey = "organization-membership-status";
export const organizationMembershipsKey = (userId: string | undefined) =>
  [organizationRosterKey, userId, "memberships"] as const;

// A fresh page read supersedes any explanation of an earlier denial.
// Otherwise the older status response could cancel the new access check.
export function cancelMembershipStatus({
  cache,
  userId,
  organizationSlugId,
}: {
  cache: QueryClient;
  userId: string;
  organizationSlugId?: string;
}) {
  const prefix = [organizationMembershipStatusKey, userId];
  void cache.cancelQueries({
    queryKey:
      organizationSlugId === undefined
        ? prefix
        : [...prefix, organizationSlugId],
  });
}

// A released handle can already belong to another organization. Don't leave
// links pointing there while refreshing, including on Back in another language.
export async function refreshOrganizationHandle({
  cache,
  userId,
  organizationSlugId,
  organizationHandle,
}: {
  cache: QueryClient;
  userId: string;
  organizationSlugId: string;
  organizationHandle: string;
}) {
  const profile = {
    queryKey: [organizationProfileEditKey, userId, organizationSlugId],
  };
  const lists = { queryKey: organizationMembershipsKey(userId) };
  void cache.cancelQueries(profile);
  void cache.cancelQueries(lists);
  cache.setQueriesData<PostApiV1OrganizationProfileEditGetResponse | null>(
    profile,
    (previous) => previous && { ...previous, organizationHandle },
  );
  cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
    lists,
    (previous) =>
      previous && {
        ...previous,
        organizations: previous.organizations.map((org) =>
          org.organizationSlugId === organizationSlugId
            ? {
                ...org,
                organizationHandle,
                publicProfile: org.publicProfile && { organizationHandle },
              }
            : org,
        ),
      },
  );
  await Promise.all([
    cache.invalidateQueries(profile),
    cache.invalidateQueries(lists),
    cache.invalidateQueries({ queryKey: ["organization-pages"] }),
  ]);
}

export const rosterKey = (
  userId: string | undefined,
  organizationSlugId: string,
) => [organizationRosterKey, userId, "members", organizationSlugId] as const;
export const pendingInvitationsKey = (
  userId: string | undefined,
  organizationSlugId: string,
) =>
  [
    organizationRosterKey,
    userId,
    "pending-invitations",
    organizationSlugId,
  ] as const;

// Both private reads require organization_manage_profile. A denial on one
// must fence an older reply on the other, including when its screen is gone.
export function clearOrganizationProfileAccess({
  cache,
  userId,
  unavailable,
  except,
}: {
  cache: QueryClient;
  userId: string;
  unavailable: (organizationSlugId: string) => boolean;
  except?: typeof organizationHandleKey | typeof organizationProfileEditKey;
}) {
  const filters: QueryFilters = {
    predicate: ({ queryKey: [kind, owner, slugId] }) =>
      (kind === organizationHandleKey || kind === organizationProfileEditKey) &&
      kind !== except &&
      owner === userId &&
      typeof slugId === "string" &&
      unavailable(slugId),
  };
  void cache.cancelQueries(filters);
  cache.setQueriesData(filters, () => null);
}

export function denyOrganizationProfileAccess({
  cache,
  userId,
  organizationSlugId,
  except,
}: {
  cache: QueryClient;
  userId: string;
  organizationSlugId: string;
  except?:
    | typeof organizationHandleKey
    | typeof organizationProfileEditKey
    | "pending-invitations";
}) {
  clearOrganizationProfileAccess({
    cache,
    userId,
    except: except === "pending-invitations" ? undefined : except,
    unavailable: (id) => id === organizationSlugId,
  });
  // Profile management and pending addresses both require admin. Only a
  // roster or membership read can tell us the viewer's remaining role.
  clearUnavailableOwnershipGrants({
    cache,
    userId,
    lostAdmin: (id) => id === organizationSlugId,
  });
  if (except !== "pending-invitations") {
    const pending = {
      queryKey: pendingInvitationsKey(userId, organizationSlugId),
      exact: true,
    };
    void cache.cancelQueries(pending);
    cache.setQueriesData(pending, () => null);
  }
  const roster = {
    queryKey: rosterKey(userId, organizationSlugId),
    exact: true,
  };
  void cache.cancelQueries(roster);
  cache.setQueryData<PostApiV1OrganizationMembersGetResponse | null>(
    roster.queryKey,
    (previous) =>
      previous && {
        ...previous,
        members: previous.members.map(({ edit: _edit, ...member }) => member),
      },
  );
  void cache.invalidateQueries(roster);

  // The denial rules out an admin grant, not membership itself. Don't keep
  // advertising Edit on Back, or invent a new membership role from a 404.
  const lists = { queryKey: organizationMembershipsKey(userId) };
  const memberships =
    cache.getQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
      lists,
    );
  if (
    cache.isFetching(lists) ||
    memberships.some(([, data]) =>
      data?.organizations.some(
        (org) =>
          org.organizationSlugId === organizationSlugId && org.role === "admin",
      ),
    )
  )
    void cache.resetQueries(lists);
}
