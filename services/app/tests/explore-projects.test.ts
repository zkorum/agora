import { expect, test as base } from "@playwright/test";
import { json } from "node:stream/consumers";

import type {
  PostApiV1ExploreProjectsPageData,
  PostApiV1ExploreProjectsPageResponse,
  PostApiV1ExploreProjectsShelvesResponse,
  PostApiV1OrganizationDirectoryResponse,
  PostApiV1OrganizationProfileResponse,
  PostApiV1ProjectParticipantPageFetchResponse,
} from "#lib/api/generated/types.gen.js";

import {
  exploreProjectPageRequest,
  exploreProjectShelvesRequest,
} from "../../shared/src/types/explore-projects.js";
import messages from "../messages/en.json" with { type: "json" };
import {
  type ParticipantApiHandler,
  withParticipantApi,
} from "./scenarios/participant-api.js";
import { openInteractivePage } from "./scenarios/participant-navigation.js";
import { provisionSignedInDevice } from "./scenarios/workspace-session.js";

type Project = PostApiV1ExploreProjectsPageResponse["projects"][number];
const projects = Array.from({ length: 10 }, (_, index): Project => ({
  publicSlug: `river-project-${String(index)}`,
  title:
    index === 1
      ? "River project 1: a long title about making safer routes to the market and library"
      : `River project ${String(index)}`,
  description: "Help decide which parts of the riverside need attention.",
  sourceVersion: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
  createdAt: "2026-10-01T12:00:00.000Z",
  conversationCount: 3,
  weeklyParticipantCount: 20,
  credits: [
    {
      role: "project_owner",
      displayName: "River Council",
      organizationHandle: "river-council",
    },
    { role: "sponsor", displayName: "Community Fund" },
  ],
}));

interface ExploreApi {
  translation?: Project["translation"];
  projectBodyHtml?: string;
  shelfRequests: { size: number; authorization: string | undefined }[];
  pageRequests: PostApiV1ExploreProjectsPageData["body"][];
  failures: number;
}

const test = base.extend<{ exploreApi: ExploreApi }>({
  exploreApi: async ({ baseURL }, use) => {
    const api: ExploreApi = {
      shelfRequests: [],
      pageRequests: [],
      failures: 0,
    };
    const handle: ParticipantApiHandler = async ({ req, res }) => {
      switch (req.url) {
        case "/api/v1/organization/directory":
          res.end(
            JSON.stringify({
              organizations: [],
            } satisfies PostApiV1OrganizationDirectoryResponse),
          );
          return;
        case "/api/v1/organization/profile":
          res.end(
            JSON.stringify({
              found: true,
              profile: {
                organizationSlugId: "abcdefg",
                organizationHandle: "river-council",
                displayName: "River Council",
                projectCount: 0,
              },
              projects: [],
            } satisfies PostApiV1OrganizationProfileResponse),
          );
          return;
        case "/api/v1/explore/projects/shelves": {
          const parsed = exploreProjectShelvesRequest.safeParse(
            await json(req),
          );
          if (!parsed.success) {
            res.writeHead(400).end();
            return;
          }
          const { previewSize } = parsed.data;
          api.shelfRequests.push({
            size: previewSize,
            authorization: req.headers.authorization,
          });
          if (api.failures > 0) {
            api.failures--;
            res.writeHead(503).end("{}");
            return;
          }
          res.end(
            JSON.stringify({
              active: {
                projects: projects.slice(0, previewSize),
                start: "activeStart",
              },
              newest: {
                projects: projects.slice(previewSize, previewSize * 2),
                start: previewSize === 2 ? "mobileNew" : "desktopNew",
              },
            } satisfies PostApiV1ExploreProjectsShelvesResponse),
          );
          return;
        }
        case "/api/v1/explore/projects/page": {
          const parsed = exploreProjectPageRequest.safeParse(await json(req));
          if (!parsed.success) {
            res.writeHead(400).end();
            return;
          }
          const body = parsed.data;
          api.pageRequests.push(body);
          let result: PostApiV1ExploreProjectsPageResponse;
          if ("after" in body && body.after === "activeNext") {
            result = { projects: projects.slice(6) };
          } else if ("after" in body && body.after === "mobileNewNext") {
            result = { projects: projects.slice(8) };
          } else if (body.kind === "active") {
            result = {
              projects: projects.slice(0, 6).map((project) => ({
                ...project,
                translation: api.translation,
              })),
              next: "activeNext",
            };
          } else if (body.kind === "new") {
            const mobile =
              "after" in body
                ? body.after === "mobileNew"
                : body.previewSize === 2;
            result = mobile
              ? { projects: projects.slice(2, 8), next: "mobileNewNext" }
              : { projects: projects.slice(4) };
          } else {
            result = {
              projects: projects.filter(
                ({ title }) =>
                  "query" in body && title.toLowerCase().includes(body.query),
              ),
            };
          }
          res.end(JSON.stringify(result));
          return;
        }
        case "/api/v1/project/participant/page/fetch": {
          const body: unknown = await json(req);
          const project = projects.find(
            ({ publicSlug }) =>
              typeof body === "object" &&
              body !== null &&
              "projectAddress" in body &&
              body.projectAddress === publicSlug,
          );
          if (!project) {
            res.writeHead(404).end();
            return;
          }
          res.end(
            JSON.stringify({
              project: {
                sourceVersion: project.sourceVersion,
                title: project.title,
                bodyHtml: api.projectBodyHtml,
                attributions: [],
                conversationCount: 0,
                participationCount: 0,
                voteCount: 0,
              },
              conversations: [],
            } satisfies PostApiV1ProjectParticipantPageFetchResponse),
          );
          return;
        }
        default:
          res.writeHead(404).end();
      }
    };
    await withParticipantApi({
      baseURL,
      allowAuthorization: false,
      handle,
      run: () => use(api),
    });
  },
});

test("Explore SSR shows distinct shelves and retries locally after an outage", async ({
  page,
  exploreApi,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  exploreApi.failures = 2;
  const response = await page.goto("/explore");
  expect(await response?.text()).toContain(messages.auth_retry);
  const active = page.getByRole("region", { name: messages.explore_active });
  const newest = page.getByRole("region", { name: messages.explore_new });
  const retry = page
    .getByRole("region", { name: messages.app_nav_projects, exact: true })
    .getByRole("button", { name: messages.auth_retry });
  await expect(active).toHaveCount(0);
  await expect(newest).toHaveCount(0);
  await expect(retry).toBeEnabled();
  await expect(retry).toHaveAccessibleDescription(
    messages.explore_projects_load_failed,
  );
  const release = Promise.withResolvers<undefined>();
  await page.route("**/api/v1/explore/projects/shelves", async (route) => {
    await release.promise;
    await route.continue();
  });
  try {
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-busy", "true");
    await expect(retry).toBeFocused();
    await page.keyboard.press("Enter");
  } finally {
    release.resolve(undefined);
  }
  await expect(active.locator('a[href^="/project/"]')).toHaveText([
    "River project 0",
    "River project 1: a long title about making safer routes to the market and library",
    "River project 2",
    "River project 3",
  ]);
  await expect(newest.locator('a[href^="/project/"]')).toHaveText([
    "River project 4",
    "River project 5",
    "River project 6",
    "River project 7",
  ]);
  await expect(
    newest.getByRole("link", { name: "River project 4" }),
  ).toBeFocused();
  expect(exploreApi.shelfRequests).toEqual([
    { size: 4, authorization: undefined },
    { size: 4, authorization: undefined },
    { size: 4, authorization: undefined },
  ]);
  const search = page.getByRole("searchbox", {
    name: messages.explore_search_hint,
  });
  await search.fill("river project 7");
  await expect(active.getByRole("article")).toHaveCount(4);
  expect(exploreApi.pageRequests).toEqual([]);
  await search.press("Enter");
  const result = page.getByRole("link", { name: "River project 7" });
  await expect(result).toBeVisible();
  await expect(page.getByRole("link", { name: "River project 0" })).toHaveCount(
    0,
  );
  await result.click();
  await expect(page).toHaveURL("/project/river-project-7");
  await page.goBack();
  await expect(result).toBeFocused();
});

test("mobile Explore keeps the server previews until the narrower shelves arrive", async ({
  page,
  exploreApi,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const release = Promise.withResolvers<undefined>();
  const request = page.waitForRequest("**/api/v1/explore/projects/shelves");
  await page.route("**/api/v1/explore/projects/shelves", async (route) => {
    await release.promise;
    await route.continue();
  });
  const newest = page.getByRole("region", { name: messages.explore_new });
  try {
    await page.goto("/explore");
    await request;
    await expect(newest.getByRole("article")).toHaveCount(4);
    await expect(newest.getByText("River project 4")).toBeVisible();
  } finally {
    release.resolve(undefined);
  }
  await expect(newest.getByRole("article")).toHaveCount(2);
  await expect(newest.getByText("River project 2")).toBeVisible();
  expect(exploreApi.shelfRequests.map(({ size }) => size)).toEqual([4, 2]);
});

test("links in a project description keep Agora visits in the same tab", async ({
  page,
  baseURL,
  exploreApi,
}) => {
  const internal = new URL("/project/river-project-1", baseURL).href;
  const external = "https://example.org/river";
  exploreApi.projectBodyHtml = `<p>${internal} ${external}</p>`;
  await page.goto("/project/river-project-0");
  const website = page.getByRole("link", { name: external });
  const project = page.getByRole("link", { name: internal });
  await expect(website).toHaveAttribute("target", "_blank");
  await expect(project).not.toHaveAttribute("target", "_blank");
  await website.focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(website).not.toHaveAttribute("target", "_blank");
  await expect(website).toBeFocused();
  await project.click();
  await expect(page).toHaveURL(internal);
});

test("keyboard paging keeps focus when IntersectionObserver is unavailable", async ({
  page,
  exploreApi,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/explore");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("link", {
      name: `${messages.explore_new} ${messages.explore_view_all}`,
    }),
  ).toHaveAttribute("href", "/explore/new?previews=2");
  const active = main.getByRole("link", {
    name: `${messages.explore_active} ${messages.explore_view_all}`,
  });
  await expect(active).toHaveAttribute("href", "/explore/active");
  await page.evaluate(() =>
    Object.defineProperty(window, "IntersectionObserver", { value: undefined }),
  );
  await active.press("Enter");
  const more = main.getByRole("button", { name: messages.explore_load_more });
  await expect(main.getByRole("article")).toHaveCount(6);
  await more.press("Enter");
  await expect(main.getByRole("article")).toHaveCount(10);
  await expect(more).toHaveCount(0);
  await expect(
    main.getByRole("link", { name: "River project 6" }),
  ).toBeFocused();
  expect(exploreApi.pageRequests).toContainEqual({
    kind: "active",
    after: "activeNext",
  });
  await page.getByRole("radio", { name: messages.collection_list }).click();
  const project = page.getByRole("link", { name: /^River project 1:/u });
  const row = main.getByRole("row").filter({ has: project });
  const metrics = row.getByRole("listitem");
  await expect(metrics).toHaveCount(3);
  const positions = await metrics.evaluateAll((elements) =>
    elements.map((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return { top, bottom };
    }),
  );
  expect(Math.max(...positions.map(({ top }) => top))).toBeLessThan(
    Math.min(...positions.map(({ bottom }) => bottom)),
  );
});

test("the mobile New shelf preserves its cursor, Back focus and Forward history", async ({
  page,
  exploreApi,
}) => {
  await page.setViewportSize({ width: 375, height: 480 });
  await page.goto("/explore");
  const main = page.getByRole("main");
  const shelf = main.getByRole("link", {
    name: `${messages.explore_new} ${messages.explore_view_all}`,
  });
  const shelfUrl = "/explore/new?previews=2";
  await expect(shelf).toHaveAttribute("href", shelfUrl);
  await shelf.press("Enter");
  await expect(page).toHaveURL(shelfUrl);
  const first = main.getByRole("link", {
    name: "River project 2",
    exact: true,
  });
  await expect(first).toBeVisible();
  expect(exploreApi.pageRequests).toContainEqual({
    kind: "new",
    after: "mobileNew",
  });
  await page.setViewportSize({ width: 1280, height: 480 });
  await expect(first).toBeVisible();
  await main.evaluate((pane) => {
    pane.scrollTop = pane.scrollHeight;
  });
  const project = main.getByRole("link", {
    name: "River project 9",
    exact: true,
  });
  await project.scrollIntoViewIfNeeded();
  const scroll = await main.evaluate((pane) => pane.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  const loadedPages = exploreApi.pageRequests.length;
  await project.press("Enter");
  await expect(page).toHaveURL("/project/river-project-9");
  const banner = page.getByRole("banner");
  const back = banner.getByRole("link", {
    name: messages.explore_new,
    exact: true,
  });
  await back.click();
  await expect(page).toHaveURL(shelfUrl);
  await expect(project).toBeFocused();
  await expect.poll(() => main.evaluate((pane) => pane.scrollTop)).toBe(scroll);
  expect(exploreApi.pageRequests).toHaveLength(loadedPages);
  await banner
    .getByRole("link", {
      name: messages.participant_activity_back,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL("/explore");
  await expect(shelf).toHaveAttribute("href", "/explore/new");
  await page.goForward();
  await expect(page).toHaveURL(shelfUrl);
  await page.goForward();
  await expect(page).toHaveURL("/project/river-project-9");
});

test("the mobile Explore menu preserves scroll and keyboard scroll-to-top returns focus", async ({
  page,
  exploreApi,
}) => {
  await page.setViewportSize({ width: 375, height: 480 });
  await page.goto("/explore");
  const main = page.getByRole("main");
  const header = page.getByRole("banner");
  await expect(
    main.getByRole("link", {
      name: `${messages.explore_new} ${messages.explore_view_all}`,
    }),
  ).toHaveAttribute("href", "/explore/new?previews=2");
  await expect(
    main.getByRole("link", { name: "River project 0" }),
  ).toBeVisible();
  const top = await main.evaluate((pane) => {
    pane.scrollTop = pane.scrollHeight;
    return pane.scrollTop;
  });
  expect(top).toBeGreaterThan(0);
  const scrollToTop = header.getByRole("button", {
    name: messages.app_nav_scroll_to_top,
  });
  await header.getByRole("button", { name: messages.nav_open_menu }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect.poll(() => main.evaluate((pane) => pane.scrollTop)).toBe(top);
  await scrollToTop.press("Enter");
  await expect.poll(() => main.evaluate((pane) => pane.scrollTop)).toBe(0);
  await expect(scrollToTop).toBeFocused();
  expect(exploreApi.shelfRequests).toContainEqual({
    size: 2,
    authorization: undefined,
  });
});

test("Explore reports capture the project text in the selected language", async ({
  page,
  exploreApi,
}) => {
  await provisionSignedInDevice(page);
  exploreApi.translation = {
    sourceVersion: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
    mode: "translated",
    status: "completed",
    alternate: { title: "La rivière", bodyPlainText: "Notre projet." },
  };
  const submit = "**/abuse-report/submit";
  await page.route(submit, (route) => route.fulfill({ status: 409 }));
  await openInteractivePage({ page, path: "/explore/active" });
  for (const layout of ["article", "row"] as const) {
    if (layout === "row")
      await page.getByRole("radio", { name: messages.collection_list }).click();
    const project = page
      .getByRole(layout)
      .filter({ hasText: "River project 0" });
    await project
      .getByRole("button", {
        name: messages.participant_translation_show_original,
      })
      .click();
    const original = page.getByRole(layout).filter({ hasText: "La rivière" });
    await expect(original).toBeVisible();
    const trigger = original.getByRole("button", {
      name: messages.abuse_actions,
    });
    await trigger.click();
    await page.getByRole("menuitem", { name: messages.abuse_project }).click();
    const dialog = page.getByRole("dialog", { name: messages.abuse_project });
    await dialog.getByRole("combobox", { name: messages.abuse_what }).click();
    await page
      .getByRole("option", { name: messages.abuse_description })
      .click();
    await dialog.getByRole("combobox", { name: messages.abuse_reason }).click();
    await page.getByRole("option", { name: messages.abuse_spam }).click();
    const submitted = page.waitForRequest(submit);
    await dialog.getByRole("button", { name: messages.abuse_send }).click();
    expect((await submitted).postDataJSON()).toMatchObject({
      target: {
        kind: "project",
        projectAddress: "river-project-0",
        field: "description",
      },
      displayedText: "La rivière\nNotre projet.",
    });
    await expect(dialog.getByRole("alert")).toHaveText(messages.abuse_changed);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
});

test("public credits retain their own navigation in a grid and a mobile list", async ({
  page,
  exploreApi,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/explore/active");
  await expect(
    page.getByRole("button", { name: messages.explore_load_more }),
  ).toBeEnabled();
  const search = page.getByRole("searchbox", {
    name: messages.explore_search_hint,
  });
  await search.fill("river project 1");
  await page
    .getByRole("button", { name: messages.explore_search, exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore\/search\?q=river\+project\+1/u);
  const project = page.getByRole("link", { name: /^River project 1:/u });
  const creditButton = {
    name: `${messages.project_create_credits}: River Council + 1`,
    exact: true,
  };
  const credits = page
    .getByRole("article")
    .filter({ has: project })
    .getByRole("button", creditButton);
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_credits,
  });
  await credits.click();
  await expect(
    dialog.getByText("Community Fund", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "Community Fund" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(credits).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(project).toBeFocused();
  await project.press("Enter");
  await expect(page).toHaveURL("/project/river-project-1");
  await page.goBack();

  await page.getByRole("radio", { name: messages.collection_list }).click();
  const row = page.getByRole("row").filter({ has: project });
  await expect(row).toBeVisible();
  await row.getByRole("button", creditButton).press("Enter");
  await dialog
    .getByRole("link", { name: "River Council", exact: true })
    .click();
  await expect(page).toHaveURL("/explore/organizations/river-council");
  await page
    .getByRole("banner")
    .getByRole("link", {
      name: messages.explore_results.replace("{query}", "river project 1"),
      exact: true,
    })
    .click();
  await expect(row).toBeVisible();
  await row.click({ position: { x: 4, y: 4 } });
  await expect(page).toHaveURL("/project/river-project-1");
  expect(exploreApi.pageRequests).toContainEqual({
    kind: "search",
    query: "river project 1",
  });
});
