import { expect, type Page, test as base } from "@playwright/test";
import { json } from "node:stream/consumers";
import { z } from "zod";

import type {
  PostApiV1AuthSessionResponse,
  PostApiV1ConversationPageBrandedResponse,
  PostApiV1ConversationPageFetchResponse,
  PostApiV1OrganizationProfileResponse,
  PostApiV1ParticipantHistoryListResponse,
  PostApiV1ParticipantHistoryRecordResponse,
  PostApiV1ParticipantHistoryResolveResponse,
  PostApiV1ProjectParticipantPageFetchResponse,
  PostApiV1UserProfileGetResponse,
} from "#lib/api/generated/types.gen.js";

import messages from "../messages/en.json" with { type: "json" };
import {
  type ParticipantApiHandler,
  withParticipantApi,
} from "./scenarios/participant-api.js";
import {
  openInteractivePage,
  openLink,
} from "./scenarios/participant-navigation.js";

const projectTitle = "River restoration";
const activityTitle = "Record river crossings";
const organizationName = "River Trust";
const publicSlug = "river-restoration";
const invitation = "p_abcdefg";
const conversationSlugId = "crossing";
const organizationHandle = "river-trust";
const projectUrl = `/project/${publicSlug}`;
const activityUrl = `/activity/${conversationSlugId}`;
const profileUrl = `/explore/organizations/${organizationHandle}`;

const project = {
  project: {
    sourceVersion: "1b907977-39d3-4dcc-a528-7dfb0e1e0002",
    publicSlug,
    projectSlugId: "abcdefg",
    title: projectTitle,
    attributions: [],
    conversationCount: 1,
    participationCount: 0,
    voteCount: 0,
  },
  conversations: [
    {
      contentVersion: "1b907977-39d3-4dcc-a528-7dfb0e1e0001",
      title: activityTitle,
      bodyPlainText: "Share what you noticed.",
      createdAt: "2026-10-01T12:00:00.000Z",
      method: "gathering",
      isClosed: false,
      isIndexed: true,
      conversationSlugId,
    },
  ],
} satisfies PostApiV1ProjectParticipantPageFetchResponse;

const activity = {
  conversationSlugId,
  presentation: { conversationType: "gathering" },
  participantStatements: { supported: false },
  preModerationEnabled: false,
  isClosed: false,
  projectTitle,
  publicProjectSlug: publicSlug,
  displayContent: {
    sourceVersion: "1b907977-39d3-4dcc-a528-7dfb0e1e0001",
    status: "available",
    mode: "original",
    content: { title: activityTitle, body: "<p>Share what you noticed.</p>" },
    translationControl: null,
  },
} satisfies PostApiV1ConversationPageFetchResponse;

const organization = {
  found: true,
  profile: {
    organizationSlugId: "abcdefg",
    organizationHandle,
    displayName: organizationName,
    projectCount: 1,
  },
  projects: [
    {
      publicSlug,
      sourceVersion: project.project.sourceVersion,
      title: projectTitle,
      createdAt: "2026-10-01T12:00:00.000Z",
      conversationCount: 0,
      credits: [
        { role: "partner", displayName: organizationName, organizationHandle },
      ],
    },
  ],
} satisfies PostApiV1OrganizationProfileResponse;

const publicRead = z.object({
  projectAddress: z.string().optional(),
  publicSlug: z.string().optional(),
  conversationSlugId: z.string().optional(),
  organizationHandle: z.string().optional(),
});

const test = base.extend<{ historyApi: undefined }>({
  historyApi: [
    async ({ baseURL }, use) => {
      const handle: ParticipantApiHandler = async ({ req, res }) => {
        if (req.method !== "POST") {
          res.writeHead(404).end();
          return;
        }
        if (req.url === "/api/v1/participant/history/resolve") {
          const { visits } = z
            .object({
              visits: z.array(
                z.object({
                  kind: z.enum(["project", "activity"]),
                  visitedAt: z.number(),
                  projectAddress: z.string().optional(),
                }),
              ),
            })
            .parse(await json(req));
          res.end(
            JSON.stringify({
              visits: visits.map(({ kind, visitedAt }) =>
                kind === "project"
                  ? {
                      kind,
                      visitedAt,
                      projectAddress: publicSlug,
                      projectSlugId: "abcdefg",
                      title: projectTitle,
                      conversationCount: 1,
                      participated: true,
                    }
                  : {
                      kind,
                      visitedAt,
                      conversationSlugId,
                      title: activityTitle,
                      conversationType: "gathering",
                      closed: false,
                      projectTitle,
                      projectAddress: publicSlug,
                      participated: false,
                    },
              ),
            } satisfies PostApiV1ParticipantHistoryResolveResponse),
          );
          return;
        }
        const body = publicRead.safeParse(await json(req));
        if (!body.success) {
          res.writeHead(400).end();
          return;
        }
        if (
          req.url === "/api/v1/project/participant/page/fetch" &&
          (body.data.projectAddress === invitation ||
            body.data.projectAddress === publicSlug)
        ) {
          res.end(JSON.stringify(project));
        } else if (
          req.url === "/api/v1/conversation/page/branded" &&
          body.data.publicSlug === publicSlug &&
          body.data.conversationSlugId === conversationSlugId
        ) {
          res.end(
            JSON.stringify({
              kind: "branded",
              conversation: activity,
            } satisfies PostApiV1ConversationPageBrandedResponse),
          );
        } else if (
          req.url === "/api/v1/conversation/page/fetch" &&
          body.data.conversationSlugId === conversationSlugId
        ) {
          res.end(JSON.stringify(activity));
        } else if (
          req.url === "/api/v1/organization/profile" &&
          body.data.organizationHandle === organizationHandle
        ) {
          res.end(JSON.stringify(organization));
        } else {
          res.writeHead(404).end();
        }
      };
      await withParticipantApi({ baseURL, handle, run: () => use(undefined) });
    },
    { auto: true },
  ],
});

test("guest History resolves a public visit by the content version that was opened", async ({
  page,
}) => {
  await openInteractivePage({ page, path: projectUrl });
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: projectTitle })).toBeVisible();
  const request = page.waitForRequest(
    (request) =>
      request.url().endsWith("/participant/history/resolve") &&
      request.method() === "POST",
  );
  await page.route("**/participant/history/resolve", (route) =>
    route.fulfill({ json: { visits: [] } }),
  );
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_history })
    .click();
  await expect(page).toHaveURL("/history?tab=projects");
  expect((await request).postDataJSON()).toMatchObject({
    visits: [
      {
        kind: "project",
        projectAddress: publicSlug,
        projectIdentity: project.project.sourceVersion,
      },
    ],
  });
  await expect(main.getByText(messages.history_no_projects)).toBeVisible();
});

test("the Back link from an organization restores History's exact fragment and preserves Forward", async ({
  page,
}) => {
  await openInteractivePage({ page, path: `/project/${invitation}` });
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: projectTitle })).toBeVisible();
  const banner = page.getByRole("banner");
  const backToHistory = banner.getByRole("link", {
    name: messages.app_nav_history,
    exact: true,
  });
  // Keep the exact entry, including an empty fragment from a bookmark.
  const historyUrl = "/history?tab=projects#";
  await openLink({ page, href: historyUrl });
  const projects = main.getByRole("tab", {
    name: new RegExp(messages.app_nav_projects),
  });
  await expect(projects).toHaveAttribute("aria-selected", "true");
  await expect(main.getByRole("link", { name: projectTitle })).toBeVisible();

  // Live History cards have no credits action. Follow an ordinary link so the
  // real router captures the History origin for the public organization page.
  await openLink({ page, href: profileUrl });
  const profile = main.getByRole("heading", { name: organizationName });
  await expect(profile).toBeVisible();
  await backToHistory.click();
  await expect(page).toHaveURL(historyUrl);
  await expect(projects).toHaveAttribute("aria-selected", "true");
  await expect(main.getByRole("link", { name: projectTitle })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(profileUrl);
  await expect(profile).toBeVisible();
});

test("mobile Back retraces project and activity links before filtering History for the direct visit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const entry = `/project/${invitation}#overview`;
  await openInteractivePage({ page, path: entry });
  const main = page.getByRole("main");
  const banner = page.getByRole("banner");
  const activityLink = main.getByRole("link", { name: activityTitle });
  const projectLink = main.getByRole("link", { name: projectTitle });
  await activityLink.click();
  await expect(page).toHaveURL(projectUrl + activityUrl);
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain(invitation);
  await projectLink.click();
  await expect(page).toHaveURL(projectUrl);
  await banner.getByRole("link", { name: activityTitle }).click();
  await expect(page).toHaveURL(projectUrl + activityUrl);
  await expect(projectLink).toBeFocused();
  await page.goForward();
  await expect(page).toHaveURL(projectUrl);
  await banner.getByRole("link", { name: activityTitle }).click();
  await banner.getByRole("link", { name: projectTitle }).click();
  await expect(page).toHaveURL(entry);
  await expect(activityLink).toBeFocused();
  await banner.getByRole("link", { name: messages.app_nav_history }).click();
  await expect(page).toHaveURL("/history?tab=projects");
  const search = main.getByRole("searchbox", { name: messages.history_search });
  await expect(search).toHaveValue(projectTitle);
  await expect(projectLink).toHaveAttribute("href", projectUrl);
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain(invitation);
  await projectLink.click();
  await expect(page).toHaveURL(projectUrl);
  await page.goBack();
  await expect(projectLink).toBeFocused();
  await expect(search).toHaveValue(projectTitle);
  await search.clear();
  await expect(projectLink).toHaveCount(1);
});

test("History keeps a project selected when an invitation resolves to its public link", async ({
  page,
}) => {
  await signedIn({ page, owner: () => firstUser });
  await page.route("**/participant/history/list", (route) =>
    route.fulfill({
      json: {
        visits: [publicSlug, "another-project"].map((projectAddress) => ({
          kind: "project",
          projectAddress,
          projectSlugId: projectAddress === publicSlug ? "abcdefg" : "another",
          title: projectTitle,
          visitedAt: Date.now(),
          conversationCount: 1,
          participated: false,
        })),
      } satisfies PostApiV1ParticipantHistoryListResponse,
    }),
  );
  await openInteractivePage({ page, path: `/project/${invitation}` });
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_history })
    .click();
  const main = page.getByRole("main");
  await expect(main.getByRole("searchbox")).toHaveValue(projectTitle);
  await expect(main.getByRole("link", { name: projectTitle })).toHaveAttribute(
    "href",
    projectUrl,
  );
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain(projectTitle);
});

test("a branded visit returns through its parent and keeps separate History links", async ({
  page,
}) => {
  await openInteractivePage({ page, path: projectUrl + activityUrl });
  const main = page.getByRole("main");
  const activityHeading = main.getByRole("heading", { name: activityTitle });
  await expect(activityHeading).toBeVisible();
  await expect(
    main.getByRole("button", {
      name: messages.project_detail_share,
      exact: true,
    }),
  ).toBeEnabled();
  await page
    .getByRole("banner")
    .getByRole("link", { name: projectTitle })
    .click();
  await expect(page).toHaveURL(projectUrl);
  const backToHistory = page.getByRole("banner").getByRole("link", {
    name: messages.app_nav_history,
    exact: true,
  });
  await backToHistory.click();
  await expect(page).toHaveURL("/history?tab=projects");
  await main.getByRole("tab").first().click();
  await main.getByRole("searchbox", { name: messages.history_search }).clear();
  await expect(
    main.getByRole("link", { name: activityTitle, exact: true }),
  ).toBeVisible();
  await main.getByRole("button", { name: messages.collection_filters }).click();
  await page
    .getByRole("radio", { name: messages.history_participated, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(main.getByText(messages.history_no_activities)).toBeVisible();
  await main.getByRole("button", { name: messages.history_clear }).click();
  await main.getByRole("radio", { name: messages.collection_list }).click();
  const row = main.getByRole("row").filter({
    has: page.getByRole("link", { name: activityTitle, exact: true }),
  });
  const projectLink = row.getByRole("link", {
    name: projectTitle,
    exact: true,
  });

  // Both navigations must keep the document that owns the guest's visits.
  const openedAt = await page.evaluate(() => performance.timeOrigin);
  await projectLink.click();
  await expect(page).toHaveURL(projectUrl);
  await expect(main.getByRole("heading", { name: projectTitle })).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(openedAt);
  await page.goBack();
  await expect(page).toHaveURL("/history");
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(openedAt);
  await expect(projectLink).toBeFocused();

  await row.click({ position: { x: 4, y: 4 } });
  await expect(page).toHaveURL(projectUrl + activityUrl);
  await expect(activityHeading).toBeVisible();
  await backToHistory.click();
  await expect(page).toHaveURL("/history");
  await expect(row).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(projectUrl + activityUrl);
  await expect(activityHeading).toBeVisible();
});

const firstUser = "09c2a7e3-aa70-49fd-bec1-74ab970850b9";
async function signedIn({ page, owner }: { page: Page; owner: () => string }) {
  await page.route("**/auth/session", (route) =>
    route.fulfill({
      json: {
        kind: "signed-in",
        userId: owner(),
      } satisfies PostApiV1AuthSessionResponse,
    }),
  );
  await page.route("**/user/profile/get", (route) =>
    route.fulfill({
      json: {
        activePostCount: 0,
        createdAt: "2026-10-01T00:00:00Z",
        username: "town_reader",
        isSiteModerator: false,
        isSiteOrgAdmin: false,
        organizationList: [],
      } satisfies PostApiV1UserProfileGetResponse,
    }),
  );
}

async function openPagedHistory({
  page,
  failSecondPage = false,
}: {
  page: Page;
  failSecondPage?: boolean;
}) {
  await signedIn({ page, owner: () => firstUser });
  const visitedAt = Date.now();
  let attempts = 0;
  await page.route("**/participant/history/list", async (route) => {
    const { before } = z
      .object({ before: z.number().optional() })
      .parse(route.request().postDataJSON());
    if (before && failSecondPage && ++attempts <= 2) {
      await route.fulfill({ status: 503, json: {} });
      return;
    }
    const visits: PostApiV1ParticipantHistoryListResponse["visits"] =
      Array.from({ length: before ? 1 : 40 }, (_, i) => ({
        kind: "activity",
        conversationSlugId: before ? conversationSlugId : `row${String(i)}`,
        title: before
          ? activityTitle
          : `${i % 2 ? "Lake" : "River"} ${String(i)}`,
        conversationType: "gathering",
        closed: false,
        participated: !!before,
        visitedAt: visitedAt - (before ? 40 : i),
      }));
    await route.fulfill({
      json: {
        visits,
        next: before ? undefined : 123,
      } satisfies PostApiV1ParticipantHistoryListResponse,
    });
  });
  await page.goto("/history");
  const main = page.getByRole("main");
  await expect(main.getByRole("tab", { name: /Activities.*40/ })).toBeVisible();
  return main;
}

test("recent History pages survive repeated focus and reconnect without replaying every cursor", async ({
  page,
}) => {
  await page.clock.install();
  let reads = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/participant/history/list")
    )
      reads++;
  });
  const main = await openPagedHistory({ page });
  await main.getByRole("button", { name: messages.explore_load_more }).click();
  const all = main.getByRole("tab", { name: /Activities.*41/ });
  await expect(all).toBeVisible();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await page.clock.fastForward(31_000);
  await expect(all).toBeVisible();
  expect(reads).toBe(2);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
  );
  await expect.poll(() => reads).toBe(4);
  await expect(all).toBeVisible();
});

test("History retains keyboard focus through a failed page and retry in list view", async ({
  page,
}) => {
  const main = await openPagedHistory({ page, failSecondPage: true });
  await main.getByRole("radio", { name: messages.collection_list }).click();
  await expect(main.getByRole("row")).toHaveCount(41);
  const more = main.getByRole("button", { name: messages.explore_load_more });
  await more.focus();
  await page.keyboard.press("Enter");
  const retry = main.getByRole("button", {
    name: messages.project_create_retry,
    exact: true,
  });
  await expect(retry).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    main
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: activityTitle }) }),
  ).toBeFocused();
  await expect(main.getByRole("tab", { name: /Activities.*41/ })).toBeVisible();
});

test("History searches beyond the loaded rows and restores the filtered list on Back", async ({
  page,
}) => {
  await page.route("**/participant/history/record", (route) =>
    route.fulfill({
      json: {
        confirmed: true,
      } satisfies PostApiV1ParticipantHistoryRecordResponse,
    }),
  );
  const main = await openPagedHistory({ page });
  const search = main.getByRole("searchbox", { name: messages.history_search });
  await search.fill("river");
  await expect(main.getByRole("article")).toHaveCount(21);
  const link = main.getByRole("link", { name: activityTitle });
  await link.scrollIntoViewIfNeeded();
  const top = await main.evaluate((element) => element.scrollTop);
  expect(top).toBeGreaterThan(0);
  await link.click();
  await expect(page).toHaveURL(activityUrl);
  await page.goBack();
  await expect(search).toHaveValue("river");
  await expect(link).toBeFocused();
  await expect
    .poll(async () => await main.evaluate((element) => element.scrollTop))
    .toBe(top);
});

test("Back from an activity keeps History usable through a stalled refresh", async ({
  page,
}) => {
  await page.clock.install();
  const main = await openPagedHistory({ page });
  await openLink({ page, href: activityUrl });
  await expect(
    main.getByRole("heading", { name: activityTitle }),
  ).toBeVisible();
  await page.clock.fastForward(31_000);
  let attempts = 0;
  await page.route("**/participant/history/list", async (route) => {
    if (++attempts === 1) return;
    await route.fulfill({ json: { visits: [] } });
  });
  await page.goBack();
  await expect.poll(() => attempts).toBe(1);
  await expect(main.getByRole("tab", { name: /Activities.*40/ })).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(main.getByText(messages.history_no_activities)).toBeVisible();
  expect(attempts).toBe(2);
});

test("History drops its private pages on denial even if Retry goes offline", async ({
  page,
}) => {
  const main = await openPagedHistory({ page });
  let status = 403;
  let unavailable = 0;
  await page.route("**/participant/history/list", (route) => {
    if (status === 503) unavailable++;
    return route.fulfill({ status, json: {} });
  });
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  const retry = main.getByRole("button", {
    name: messages.project_create_retry,
  });
  await expect(retry).toBeVisible();
  await expect(main.getByRole("article")).toHaveCount(0);
  status = 503;
  await retry.click();
  await expect.poll(() => unavailable).toBe(2);
  await expect(retry).toBeEnabled();
  await expect(
    main.getByRole("tab", { name: /Activities\s*0$/ }),
  ).toBeVisible();
  await expect(main.getByRole("article")).toHaveCount(0);
});

test("signed-in History refreshes across tabs, expires in place, and follows the active account", async ({
  page,
  context,
}) => {
  let userId = firstUser;
  await page.clock.install();
  const now = await page.evaluate(() => Date.now());
  await signedIn({ page, owner: () => userId });
  let visitedAt = now - 30 * 86_400_000 + 60_000;
  await page.route("**/participant/history/list", (route) =>
    route.fulfill({
      json: {
        visits:
          userId === firstUser
            ? [
                {
                  kind: "activity",
                  visitedAt,
                  conversationSlugId,
                  title: activityTitle,
                  projectTitle,
                  projectAddress: invitation,
                  projectSlugId: "abcdefg",
                  conversationType: "gathering",
                  closed: false,
                  participated: true,
                },
              ]
            : [],
      } satisfies PostApiV1ParticipantHistoryListResponse,
    }),
  );
  await page.goto("/history");
  const main = page.getByRole("main");
  const activity = main.getByRole("link", { name: activityTitle, exact: true });
  await expect(activity).toBeVisible();
  await expect(
    main.getByText(messages.history_participated, { exact: false }).first(),
  ).toBeVisible();
  const parent = main.getByRole("link", { name: projectTitle });
  await expect(parent).toHaveAttribute("href", `/project/${invitation}`);
  await expect(activity).toHaveAttribute("href", activityUrl);
  await page.clock.fastForward(31_000);
  await expect(parent).toBeVisible();
  await expect(activity).toBeVisible();
  await page.clock.fastForward(30_000);
  await expect(main.getByText(messages.history_no_activities)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  visitedAt = now;
  await other.evaluate(() => {
    const channel = new BroadcastChannel("participant-history");
    channel.postMessage("refresh");
    channel.close();
  });
  await expect(activity).toBeVisible();
  await expect(parent).toBeVisible();
  await page.reload();
  await expect(activity).toBeVisible();
  userId = "858c19ba-e150-48cc-8f07-55a4f23d4a0a";
  await page.reload();
  await expect(main.getByText(messages.history_no_activities)).toBeVisible();
  await expect(activity).toHaveCount(0);
});
