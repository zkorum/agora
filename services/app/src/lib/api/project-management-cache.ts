import type {
  InfiniteData,
  Query,
  QueryClient,
  QueryFilters,
} from "@tanstack/svelte-query";

import type {
  PostApiV1ProjectManagementListResponse,
  PostApiV1ProjectManagementNavigationResponse,
  PostApiV1ProjectManagementOverviewResponse,
} from "./generated/types.gen.js";
import { projectOwnershipKey } from "./project-ownership.js";

export const projectManagementListKey = "project-management-list";
export const projectManagementNavigationKey = "project-management-navigation";
export const projectManagementSettingsKey = "project-management-settings";
export const projectConversationOrderKey = "project-conversation-order";

export function clearUnavailableNavigation({
  cache,
  filters,
  moderationUnavailable,
}: {
  cache: QueryClient;
  filters: QueryFilters;
  moderationUnavailable?: (id: string) => boolean;
}) {
  for (const query of cache.getQueryCache().findAll(filters)) {
    const id = query.queryKey[2];
    if (typeof id !== "string") continue;
    const previous =
      cache.getQueryData<PostApiV1ProjectManagementNavigationResponse | null>(
        query.queryKey,
      );
    const denied = moderationUnavailable?.(id);
    if (
      query.state.fetchStatus === "idle" &&
      (!previous || (!denied && previous.access === "moderating"))
    )
      continue;
    if (!denied) discardManagementQuery({ cache, query });
    else {
      query.reset();
      cache.setQueryData(query.queryKey, null);
    }
  }
}

export function clearUnavailableProjectOwnership({
  cache,
  userId,
  unavailable,
}: {
  cache: QueryClient;
  userId: string;
  unavailable: (projectManagementSlugId: string) => boolean;
}) {
  const filters = {
    queryKey: [projectOwnershipKey, userId],
    predicate: ({ queryKey: [, , section, projectId] }) =>
      (section === "project" || section === "search") &&
      typeof projectId === "string" &&
      unavailable(projectId),
  } satisfies QueryFilters;
  // Incoming invitations have their own authority, even for a non-owner.
  cache.removeQueries({ ...filters, type: "inactive" });
  void cache.resetQueries({ ...filters, type: "active" });
}

export function clearCachedProjectConversationOrders({
  cache,
  filters,
}: {
  cache: QueryClient;
  filters: QueryFilters;
}) {
  void cache.cancelQueries(filters);
  cache.removeQueries(filters);
}

export type ProjectListRead =
  PostApiV1ProjectManagementListResponse | "denied" | "rechecking";

function discardManagementQuery({
  cache,
  query,
}: {
  cache: QueryClient;
  query: Query;
}) {
  if (query.getObserversCount() === 0) {
    cache.getQueryCache().remove(query);
  } else {
    // Reset notifies mounted screens and lets active ones recheck access.
    void cache.resetQueries({ queryKey: query.queryKey, exact: true });
  }
}

export function clearCachedManagementOverviews({
  cache,
  filters,
}: {
  cache: QueryClient;
  filters: QueryFilters;
}) {
  for (const query of cache.getQueryCache().findAll(filters)) {
    const data = cache.getQueryData<
      InfiniteData<PostApiV1ProjectManagementOverviewResponse>
    >(query.queryKey);
    // A denied overview also refreshes the list. Leave settled, empty queries
    // alone so the two reads cannot keep restarting each other.
    if (query.state.fetchStatus !== "idle" || data?.pages.length)
      discardManagementQuery({ cache, query });
  }
}

export function clearCachedManagementSettings({
  cache,
  filters,
}: {
  cache: QueryClient;
  filters: QueryFilters;
}) {
  void cache.cancelQueries(filters);
  // Clear mounted observers before dropping inactive entries. The null value
  // indicates unavailable settings without restarting a denied request.
  cache.setQueriesData(filters, () => null);
  cache.removeQueries({ ...filters, type: "inactive" });
}

export function reconcileTranslatedProjectLists({
  cache,
  otherLists,
  availableProjects,
}: {
  cache: QueryClient;
  otherLists: QueryFilters;
  availableProjects: ReadonlyMap<
    string,
    PostApiV1ProjectManagementListResponse["projects"][number]
  >;
}) {
  for (const query of cache.getQueryCache().findAll(otherLists)) {
    const list = { queryKey: query.queryKey, exact: true };
    const wasFetching = query.state.fetchStatus !== "idle";
    // Even a first read with no cached rows can return an older access decision.
    if (wasFetching) void cache.cancelQueries(list);
    const previous = cache.getQueryData<ProjectListRead>(query.queryKey);
    if (!previous || typeof previous === "string") {
      if (wasFetching || previous !== undefined)
        void cache.invalidateQueries(list);
      continue;
    }

    // Keep translated titles, but never let an older locale restore an
    // organization grant removed while another grant still allowed access.
    const projects = previous.projects.flatMap((project) => {
      const current = availableProjects.get(project.projectManagementSlugId);
      if (current?.access !== project.access) return [];
      const { managementOrganizationSlugIds, moderationOrganizationSlugIds } =
        current;
      if (
        managementOrganizationSlugIds.join() ===
          project.managementOrganizationSlugIds.join() &&
        moderationOrganizationSlugIds?.join() ===
          project.moderationOrganizationSlugIds?.join()
      )
        return [project];
      return [
        {
          ...project,
          managementOrganizationSlugIds,
          moderationOrganizationSlugIds,
        },
      ];
    });
    if (projects.length === 0 && availableProjects.size > 0) {
      // Showing an empty state would be incorrect: this locale is missing
      // the translations of projects the account can manage.
      discardManagementQuery({ cache, query });
      continue;
    }
    if (
      projects.length !== previous.projects.length ||
      projects.some((project, index) => project !== previous.projects[index])
    ) {
      cache.setQueryData<PostApiV1ProjectManagementListResponse>(
        query.queryKey,
        { projects },
        { updatedAt: query.state.dataUpdatedAt },
      );
    }
    if (wasFetching || projects.length !== availableProjects.size)
      void cache.invalidateQueries(list);
  }
}

export function removeUnavailableProjectFromLists({
  cache,
  userId,
  projectManagementSlugId,
}: {
  cache: QueryClient;
  userId: string;
  projectManagementSlugId: string;
}) {
  const lists = { queryKey: [projectManagementListKey, userId] };
  // A list started before the denial could still contain the project. Keep
  // the other authorized cards visible while the sidebar rechecks access.
  void cache.cancelQueries(lists);
  cache.setQueriesData<ProjectListRead>(lists, (current) => {
    if (!current || typeof current === "string") return current;
    const projects = current.projects.filter(
      (project) => project.projectManagementSlugId !== projectManagementSlugId,
    );
    if (projects.length === current.projects.length) return current;
    // An overview only settles access to one project, never the whole list.
    return projects.length === 0 ? "rechecking" : { projects };
  });
  void cache.invalidateQueries(lists);
}
