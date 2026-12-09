import { expect, test } from "vitest";

import type { ExploreProject } from "#lib/api/agora/explore.js";

import {
  exploreDirectory,
  searchExplore,
  shelfWindow,
} from "./explore-directory.js";

test("New excludes only the visible Active preview, without truncating full lists, search or profiles", () => {
  const organizations = Array.from({ length: 8 }, (_, n) => ({
    organizationSlug: `org-${n}`,
    name: `Organization ${n}`,
    initials: "O",
  }));
  const projects = Array.from({ length: 15 }, (_, n): ExploreProject => ({
    project: {
      projectSlug: `project-${n}`,
      projectTitle: `Project ${n}`,
      body: "",
      credits: [
        { organizationSlug: "org-7", name: "Organization 7", role: "partner" },
        { organizationSlug: "org-7", name: "Organization 7", role: "sponsor" },
      ],
      contentLocalizations: [],
      directoryVisibility: "listed",
      authentication: "guest",
    },
    activityCount: 1,
    createdAt: `2026-12-${String(30 - n).padStart(2, "0")}T00:00:00Z`,
    weeklyParticipantCount: n < 8 ? n + 1 : 0,
  }));
  const directory = exploreDirectory({
    exploreProjects: projects,
    exploreOrganizations: organizations,
  });
  expect(
    directory.shelves.active.slice(0, 4).map((row) => row.project.id),
  ).toEqual(["project-7", "project-6", "project-5", "project-4"]);
  expect(
    directory.shelves.newest.slice(0, 4).map((row) => row.project.id),
  ).toEqual(["project-0", "project-1", "project-2", "project-3"]);
  const narrow = exploreDirectory({
    exploreProjects: projects,
    exploreOrganizations: organizations,
    previewSize: 2,
  });
  expect(narrow.shelves.newest).toHaveLength(13);
  expect(narrow.shelves.newest.map((row) => row.project.id)).toContain(
    "project-5",
  );
  expect(directory.shelves.newest).toHaveLength(11);
  expect(directory.organizations).toHaveLength(8);
  expect(
    directory.organizations.find((org) => org.organizationSlug === "org-7")
      ?.projects,
  ).toHaveLength(15);
  const results = searchExplore({ directory, query: "Organization" });
  expect(results.organizations).toHaveLength(8);
  expect(results.projects).toHaveLength(15);
});

test.each([
  [2, false, false],
  [3, true, false],
  [4, true, false],
  [5, true, true],
] as const)(
  "View all at the two and four item breakpoints for %i results",
  (size, phone, desktop) => {
    const items = Array.from({ length: size }, (_, i) => i);
    expect(shelfWindow({ items, limit: 2 }).hasMore).toBe(phone);
    expect(shelfWindow({ items, limit: 4 }).hasMore).toBe(desktop);
  },
);
