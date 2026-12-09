import type {
  ExploreOrganization,
  ExploreProject,
} from "#lib/api/agora/explore.js";
import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import {
  type ExplorePreviewSize,
  participantProjectHref,
} from "$logic/agora/participant-paths.js";
import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
import type { ProjectView } from "$ui/agora/view-types.js";

import { participantProjectContent } from "./participant-project-presentation.js";

// Discovery is a preview, not a paginated feed. Search and profiles use the full directory.
const pageSize = 6;

export const shelfTitle = {
  active: m.explore_active,
  newest: m.explore_new,
  organizations: m.explore_organizations,
};

export function shelfWindow<T>({
  items,
  limit,
}: {
  items: readonly T[];
  limit: number;
}) {
  return { items: items.slice(0, limit), hasMore: items.length > limit };
}
export function shelfPageLimit(pages: number) {
  return pages * pageSize;
}

export function exploreDirectory({
  exploreOrganizations,
  exploreProjects,
  previewSize = 4,
}: {
  exploreOrganizations: readonly ExploreOrganization[];
  exploreProjects: readonly ExploreProject[];
  previewSize?: ExplorePreviewSize;
}) {
  const locale = getLocale();
  const names = new Intl.ListFormat(locale);
  const compare = new Intl.Collator(locale).compare;
  const listed = new Map(
    exploreOrganizations.map((org) => [org.organizationSlug, org]),
  );
  const rows = exploreProjects
    .map(({ project, createdAt, weeklyParticipantCount, activityCount }) => {
      const { title, body } = participantProjectContent(project);
      // Resolve explicit public credits, never administrative owners or the member roster.
      const credits = project.credits.map((credit) => {
        const org =
          credit.organizationSlug && listed.get(credit.organizationSlug);
        return org
          ? {
              ...credit,
              name: org.name,
              initials: org.initials,
              logoFile: org.logoFile,
            }
          : credit;
      });
      return {
        href: participantProjectHref(project.projectSlug),
        credits,
        createdAt,
        weeklyParticipantCount,
        project: {
          id: project.projectSlug,
          title,
          description: getProjectBodyExcerpt(body),
          organization: names.format(credits.map(({ name }) => name)),
          coverImageSrc: project.headerBackgroundImageSrc,
          conversationCount: activityCount,
        } satisfies ProjectView,
      };
    })
    .sort(
      (a, b) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
        compare(a.project.title, b.project.title) ||
        compare(a.project.id, b.project.id),
    );
  // Index explicit credits once, retaining the directory's publication order.
  // A project may credit the same organization in more than one role.
  const projectsByOrganization = new Map<string, typeof rows>();
  for (const row of rows) {
    for (const { organizationSlug } of row.credits) {
      if (!organizationSlug) continue;
      const projects = projectsByOrganization.get(organizationSlug);
      if (!projects) projectsByOrganization.set(organizationSlug, [row]);
      else if (projects[projects.length - 1] !== row) projects.push(row);
    }
  }
  const organizations = [...exploreOrganizations]
    .sort(
      (a, b) =>
        compare(a.name, b.name) ||
        compare(a.organizationSlug, b.organizationSlug),
    )
    .map((org) => ({
      ...org,
      projects: projectsByOrganization.get(org.organizationSlug) ?? [],
    }));
  const active = rows
    .filter((row) => (row.weeklyParticipantCount ?? 0) > 0)
    .sort(
      (a, b) =>
        (b.weeklyParticipantCount ?? 0) - (a.weeklyParticipantCount ?? 0),
    );
  const activeSlugs = new Set(
    active.slice(0, previewSize).map((row) => row.project.id),
  );
  return {
    rows,
    organizations,
    shelves: {
      active,
      newest: rows.filter((row) => !activeSlugs.has(row.project.id)),
    },
  };
}

export type ExploreOrganizationRow = ReturnType<
  typeof exploreDirectory
>["organizations"][number];

export function exploreMatches(query: string) {
  const locale = getLocale();
  const normalize = (value: string) =>
    value.normalize().toLocaleLowerCase(locale);
  const needle = normalize(query.trim());
  return (value: string) => normalize(value).includes(needle);
}

export function searchExplore({
  directory,
  query,
}: {
  directory: ReturnType<typeof exploreDirectory>;
  query: string;
}) {
  const matches = exploreMatches(query);
  const compare = new Intl.Collator(getLocale()).compare;
  return {
    organizations: directory.organizations.filter((org) => matches(org.name)),
    projects: directory.rows
      .filter(
        (row) =>
          matches(row.project.title) ||
          matches(row.project.description) ||
          row.credits.some((credit) => matches(credit.name)),
      )
      .sort(
        (a, b) =>
          Number(matches(b.project.title)) - Number(matches(a.project.title)) ||
          compare(a.project.title, b.project.title),
      ),
  };
}
