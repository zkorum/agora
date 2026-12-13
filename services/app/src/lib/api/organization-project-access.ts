import type { QueryClient } from "@tanstack/svelte-query";

import {
  type OrganizationRole,
  organizationRoleHasCapability,
} from "../../../../shared/src/organizationAccess.js";
import type { PostApiV1OrganizationMembershipsListResponse } from "./generated/types.gen.js";
import { organizationMembershipsKey } from "./organization-management-cache.js";
import { projectCreationOptionsKey } from "./project-creation.js";
import {
  type ProjectListRead,
  projectManagementListKey,
} from "./project-management-cache.js";
import { clearUnavailableProjectAccess } from "./project-management-overview.js";
import { clearUnavailableOwnershipGrants } from "./project-ownership.js";

type Memberships =
  PostApiV1OrganizationMembershipsListResponse["organizations"];
type Change =
  | { organizations: Memberships }
  | { organizationSlugId: string; role: OrganizationRole | undefined };

// A roster settles one membership; the signed memberships list settles all.
// Neither can grant new project access. Keep only previously confirmed grants
// and let the next project list supply the correct counts and translations.
export function reconcileOrganizationProjectAccess({
  cache,
  userId,
  ...change
}: Change & { cache: QueryClient; userId: string }) {
  const complete = "organizations" in change;
  const roles = complete
    ? new Map(
        change.organizations.map((org) => [org.organizationSlugId, org.role]),
      )
    : new Map([[change.organizationSlugId, change.role]]);
  const previous = cache
    .getQueriesData<PostApiV1OrganizationMembershipsListResponse | null>({
      queryKey: organizationMembershipsKey(userId),
    })
    .flatMap(([, data]) => data?.organizations ?? []);
  const lostMembership = complete
    ? !roles.size || previous.some((org) => !roles.has(org.organizationSlugId))
    : change.role === undefined;
  const canManage = (id: string) => {
    if (!complete && !roles.has(id)) return true;
    const role = roles.get(id);
    return (
      !!role &&
      organizationRoleHasCapability({ role, capability: "project_update" })
    );
  };
  const canModerate = (id: string) =>
    (!complete && !roles.has(id)) || roles.get(id) !== undefined;
  if (complete || change.role !== "admin") {
    clearUnavailableOwnershipGrants({
      cache,
      userId,
      lostAdmin: (id) =>
        (complete || roles.has(id)) && roles.get(id) !== "admin",
    });
  }
  const noManagement =
    complete &&
    !change.organizations.some((org) => canManage(org.organizationSlugId));
  const lostManagement =
    noManagement ||
    lostMembership ||
    (complete
      ? previous.some(
          (org) =>
            org.role !== "moderator" && !canManage(org.organizationSlugId),
        )
      : !canManage(change.organizationSlugId));
  const lists = { queryKey: [projectManagementListKey, userId] };
  const managing = new Set<string>();
  const moderating = new Set<string>();
  const removed = new Set<string>();
  let changed = false;
  for (const [key, list] of cache.getQueriesData<ProjectListRead>(lists)) {
    if (!list || typeof list === "string") continue;
    const projects = list.projects.flatMap((project) => {
      const {
        projectManagementSlugId: id,
        managementOrganizationSlugIds: managers,
        moderationOrganizationSlugIds: moderators = [],
      } = project;
      const remaining = managers.filter(canManage);
      const queues = [
        ...moderators,
        ...managers.filter((org) => !canManage(org)),
      ].filter(canModerate);
      if (remaining.length) managing.add(id);
      if (remaining.length || queues.length) moderating.add(id);
      else removed.add(id);
      if (
        remaining.length === managers.length &&
        queues.length === moderators.length
      )
        return [project];
      // The managing card itself includes a draft count and manager translations.
      if (
        !remaining.length &&
        (project.access === "managing" || !queues.length)
      )
        return [];
      return [
        {
          ...project,
          managementOrganizationSlugIds: remaining,
          moderationOrganizationSlugIds: queues,
        },
      ];
    });
    if (
      projects.length === list.projects.length &&
      projects.every((row, i) => row === list.projects[i])
    )
      continue;
    changed = true;
    void cache.cancelQueries({ queryKey: key, exact: true });
    cache.setQueryData<ProjectListRead>(key, () =>
      projects.length ? { projects } : "rechecking",
    );
  }
  if (!changed && !lostManagement) {
    // On the first visit a membership read can beat the initial project
    // list. Recheck that older request before accepting its grant mapping.
    if (complete && !previous.length && cache.isFetching(lists)) {
      void cache.cancelQueries(lists);
      void cache.invalidateQueries(lists);
    }
    return;
  }
  // A grant can disappear while a translated list or bookmark is still in flight.
  void cache.cancelQueries(lists);
  clearUnavailableProjectAccess({
    cache,
    userId,
    unavailable: (id) => !managing.has(id),
    revokeAll: !roles.size ? "both" : noManagement ? "management" : undefined,
    // A prior downgrade may have retired the manager card while its
    // replacement was offline. A role change alone doesn't end moderation.
    moderationUnavailable: (id) =>
      !moderating.has(id) && (lostMembership || removed.has(id)),
  });
  void cache.resetQueries({ queryKey: [projectCreationOptionsKey, userId] });
  void cache.invalidateQueries(lists);
}
