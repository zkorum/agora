import { expect, test } from "vitest";

import {
  emailUpdateBackLink,
  emailUpdateBookmarkUrl,
  readEmailUpdateRoute,
} from "./email-update-navigation.js";

const projectSlug = "riverside";
const activity = {
  id: "dd21a9aa-edba-42ff-8701-000000000001",
  title: "Budget",
  kind: "polis",
} as const;
function read(search: string, view?: string) {
  return readEmailUpdateRoute({
    projectSlug,
    view,
    searchParams: new URLSearchParams(search),
    activities: [activity],
  });
}

test("the activity shortcut only suggests an audience, including after visiting sent details", () => {
  const search = `activity=${activity.id}&tab=analysis&from=activity`;
  const detail = read(`${search}&via=create`, "detail");
  expect(detail.scope.activityId).toBeUndefined();
  const back = (route: typeof detail, view?: string) =>
    emailUpdateBackLink({ route, view, projectTitle: "Riverside" }).href;
  const path = `/project/riverside/email-updates`;
  expect(back(detail, "detail")).toBe(`${path}?${search}&via=create`);
  expect(back(read(`${search}&via=create`))).toBe(`${path}/new?${search}`);
  expect(back(read(search, "new"), "new")).toBe(
    `/project/riverside/draft/${activity.id}?tab=analysis`,
  );
});

test("older links from sent activity updates keep their fixed audience", () => {
  const route = read(`activity=${activity.id}&from=sent`, "new");
  expect(route).toMatchObject({
    origin: "settings",
    via: "sent",
    scope: { projectSlug, activityId: activity.id },
  });
});

test("conflicting origin, visit or scope values are rejected rather than widening the audience", () => {
  for (const search of [
    `activity=${activity.id}&from=project`,
    `activity=${activity.id}&tab=unknown`,
    "tab=setup",
    "from=project&from=activity",
    "from=sent&via=sent",
    "via=create",
    "via=sent&via=sent",
  ]) {
    expect(read(search, "new").origin, search).toBe("invalid");
  }
});

test("bookmarking settings preserves the original activity entry's unrelated query", () => {
  const current = new URL(
    "https://example.test/fr/project/riverside/draft/a?display=compact",
  );
  const scope = { projectSlug, activityId: "a", tab: "analysis" } as const;
  const bookmark = emailUpdateBookmarkUrl({ current, scope, settings: true });
  expect(bookmark.href).toBe(`${current.href}&tab=analysis#email-updates`);
});
