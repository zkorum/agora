import type {
  InfiniteData,
  QueryClient,
  QueryFilters,
} from "@tanstack/svelte-query";

import type {
  PostApiV1ExploreProjectsPageResponse,
  PostApiV1ExploreProjectsShelvesResponse,
  PostApiV1OrganizationDirectoryResponse,
  PostApiV1OrganizationMembersGetResponse,
  PostApiV1OrganizationMembershipsListResponse,
  PostApiV1OrganizationProfileEditGetResponse,
  PostApiV1OrganizationProfileEditSaveData,
  PostApiV1OrganizationProfileResponse,
} from "./generated/types.gen.js";
import type { ProjectRead } from "./participant-project-page.js";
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

const publicPages = {
  predicate: ({ queryKey }) =>
    queryKey[0] === "organization-pages" ||
    queryKey[0] === "participant-project-page" ||
    queryKey[0] === "explore-projects",
} satisfies QueryFilters;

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
  void cache.cancelQueries(publicPages);
  cache.removeQueries({ queryKey: ["organization-pages"], type: "inactive" });
  function rename<
    T extends { organizationSlugId?: string; organizationHandle?: string },
  >(credit: T) {
    return credit.organizationSlugId === organizationSlugId &&
      credit.organizationHandle
      ? { ...credit, organizationHandle }
      : credit;
  }
  updateProjectCredits({ cache, update: rename });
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
    cache.invalidateQueries(publicPages),
  ]);
}

export interface SavedProfile {
  submitted: PostApiV1OrganizationProfileEditSaveData["body"];
  previous: PostApiV1OrganizationProfileEditGetResponse;
  profile: PostApiV1OrganizationProfileEditGetResponse;
}

export function refreshOrganizationProfileReaders({
  cache,
  userId,
  saved,
}: {
  cache: QueryClient;
  userId: string | undefined;
  saved?: SavedProfile;
}) {
  const patch = saved?.submitted;
  const coverOnly =
    patch?.cover &&
    !patch.logo &&
    !patch.original &&
    !patch.localizations &&
    patch.websiteUrl === undefined;
  const readers = {
    predicate: (query) => {
      const [key, owner, handle] = query.queryKey;
      if (coverOnly)
        return (
          key === "organization-pages" &&
          (handle === saved?.profile.organizationHandle ||
            handle === saved?.previous.organizationHandle)
        );
      return (
        publicPages.predicate(query) ||
        (key === organizationRosterKey && owner === userId)
      );
    },
  } satisfies QueryFilters;
  void cache.cancelQueries(readers);
  if (saved) updateCachedImages({ cache, userId, readers, saved });
  void cache.invalidateQueries(readers);
}

function updateCachedImages({
  cache,
  userId,
  readers,
  saved,
}: {
  cache: QueryClient;
  userId: string | undefined;
  readers: QueryFilters;
  saved: SavedProfile;
}) {
  const { previous, profile, submitted } = saved;
  const oldLogo = submitted.logo && previous.logo?.url;
  const oldCover = submitted.cover && previous.cover?.url;
  if (!oldLogo && !oldCover) return;
  function updateLogo<
    T extends { organizationSlugId?: string; imageUrl?: string },
  >(org: T) {
    return oldLogo &&
      org.organizationSlugId === submitted.organizationSlugId &&
      org.imageUrl === oldLogo
      ? { ...org, imageUrl: profile.logo?.url }
      : org;
  }
  if (oldLogo) {
    cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
      { queryKey: organizationMembershipsKey(userId) },
      (data) =>
        data && {
          ...data,
          organizations: data.organizations.map(updateLogo),
        },
    );
    updateProjectCredits({ cache, update: updateLogo });
  }
  type Page =
    | PostApiV1OrganizationDirectoryResponse
    | PostApiV1OrganizationProfileResponse;
  function updatePage(page: Page): Page {
    if ("organizations" in page)
      return {
        ...page,
        organizations: page.organizations.map(updateLogo),
      };
    if (!page.found) return page;
    const identity = updateLogo(page.profile);
    return {
      ...page,
      profile:
        oldCover &&
        identity.organizationSlugId === submitted.organizationSlugId &&
        identity.coverImageUrl === oldCover
          ? { ...identity, coverImageUrl: profile.cover?.url }
          : identity,
      projects: oldLogo
        ? page.projects.map((project) => ({
            ...project,
            credits: project.credits.map(updateLogo),
          }))
        : page.projects,
    };
  }
  cache.setQueriesData<InfiniteData<Page>>(
    { ...readers, queryKey: ["organization-pages"] },
    (data) => data && { ...data, pages: data.pages.map(updatePage) },
  );
}

function updateProjectCredits({
  cache,
  update,
}: {
  cache: QueryClient;
  update: <
    T extends { organizationSlugId?: string; organizationHandle?: string },
  >(
    credit: T,
  ) => T;
}) {
  function updatePage(page: PostApiV1ExploreProjectsPageResponse) {
    return {
      ...page,
      projects: page.projects.map((project) => ({
        ...project,
        credits: project.credits.map(update),
      })),
    };
  }
  cache.setQueriesData<PostApiV1ExploreProjectsShelvesResponse | null>(
    { queryKey: ["explore-projects", "shelves"] },
    (data) =>
      data && {
        active: updatePage(data.active),
        newest: updatePage(data.newest),
      },
  );
  cache.setQueriesData<
    InfiniteData<PostApiV1ExploreProjectsPageResponse | null>
  >(
    { queryKey: ["explore-projects", "pages"] },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => page && updatePage(page)),
      },
  );
  cache.setQueriesData<InfiniteData<ProjectRead>>(
    { queryKey: ["participant-project-page"] },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => {
          if (page.kind !== "overview") return page;
          const { project } = page.data;
          return {
            ...page,
            data: {
              ...page.data,
              project: {
                ...project,
                attributions: project.attributions.map(update),
              },
            },
          };
        }),
      },
  );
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
