import {
  expect,
  type Locator,
  type Page,
  test as base,
} from "@playwright/test";
import { json } from "node:stream/consumers";
import { z } from "zod";

import type {
  PostApiV1OrganizationDirectoryResponse,
  PostApiV1OrganizationMembershipsListResponse,
  PostApiV1OrganizationProfileResponse,
  PostApiV1ProjectManagementListResponse,
  PostApiV1ProjectParticipantPageFetchResponse,
} from "#lib/api/generated/types.gen.js";

import messages from "../messages/en.json" with { type: "json" };
import {
  type ParticipantApiHandler,
  withParticipantApi,
} from "./scenarios/participant-api.js";
import { openInteractivePage } from "./scenarios/participant-navigation.js";
import {
  expectBearerToken,
  mockReturningLogin,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const directory = "/api/v1/organization/directory";
const profilePath = "/api/v1/organization/profile";
const riverCover = "https://example.invalid/river-cover.webp";
const river = {
  organizationSlugId: "abcdefg",
  organizationHandle: "river_trust",
  displayName: "River Trust",
  description: "We care for our local waterways.",
  imageUrl: "https://example.invalid/river-logo.webp",
  websiteUrl: "https://example.org/river",
  projectCount: 0,
};
const riverCouncil = {
  organizationSlugId: "zyxwvut",
  organizationHandle: "river-council",
  displayName: "River Council",
  projectCount: 2,
};
const councilMembership = {
  organizationSlugId: riverCouncil.organizationSlugId,
  organizationHandle: riverCouncil.organizationHandle,
  name: riverCouncil.displayName,
};
const externalPartner = {
  displayName: "Waterways Trust",
  role: "partner" as const,
  websiteUrl: "https://waterways.example.org/",
};
const councilProjects = [
  {
    publicSlug: "river-project",
    sourceVersion: "0581fb22-f0a0-4790-9722-28a77c118851",
    title: "River restoration",
    description: "A plan for new habitats.",
    createdAt: "2026-10-01T12:00:00.000Z",
    conversationCount: 3,
  },
  {
    publicSlug: "bridge-project",
    sourceVersion: "bba43524-c61f-475b-a73b-5faaa03a3242",
    title: "Bridge repairs",
    description: "Safer crossings.",
    createdAt: "2026-09-01T12:00:00.000Z",
    conversationCount: 1,
  },
].map((project) => ({
  ...project,
  credits: [
    {
      role: "sponsor" as const,
      displayName: riverCouncil.displayName,
      organizationHandle: riverCouncil.organizationHandle,
      organizationSlugId: riverCouncil.organizationSlugId,
    },
    externalPartner,
  ],
}));
const bodySchema = z.object({
  query: z.string().optional(),
  after: z.string().optional(),
  organizationHandle: z.string().optional(),
});

interface RequestRecord {
  path: string;
  body: z.infer<typeof bodySchema>;
  language: string | undefined;
  authorization: string | undefined;
}

interface OrganizationApi {
  requests: RequestRecord[];
  failures: number;
  partnerWebsite: string;
  partnerImageUrl?: string;
}

const test = base.extend<{ organizationApi: OrganizationApi }>({
  organizationApi: async ({ baseURL }, use) => {
    const api: OrganizationApi = {
      requests: new Array<RequestRecord>(),
      failures: 0,
      partnerWebsite: externalPartner.websiteUrl,
    };
    const handle: ParticipantApiHandler = async ({ req, res }) => {
      if (req.url === "/api/v1/project/participant/page/fetch") {
        const result: PostApiV1ProjectParticipantPageFetchResponse = {
          project: {
            sourceVersion: "0581fb22-f0a0-4790-9722-28a77c118851",
            title: "River restoration",
            contact: {
              firstName: "Sam",
              lastName: "Rivers",
              affiliationName: "River Council",
              email: "sam@example.org",
              websiteUrl: "https://example.org/contact",
            },
            attributions: [
              {
                displayName: riverCouncil.displayName,
                initials: "RC",
                role: "sponsor",
                organizationHandle: riverCouncil.organizationHandle,
                organizationSlugId: riverCouncil.organizationSlugId,
                websiteUrl: "https://council.example.org/",
              },
              {
                ...externalPartner,
                websiteUrl: api.partnerWebsite,
                imageUrl: api.partnerImageUrl,
                initials: "WT",
              },
              { displayName: "Local club", initials: "LC", role: "partner" },
            ],
            conversationCount: 0,
            participationCount: 0,
            voteCount: 0,
          },
          conversations: [],
        };
        res.end(JSON.stringify(result));
        return;
      }
      if (req.url !== directory && req.url !== profilePath) {
        res.writeHead(404).end();
        return;
      }
      const body = bodySchema.safeParse(await json(req));
      if (!body.success) {
        res.writeHead(400).end();
        return;
      }
      api.requests.push({
        path: req.url,
        body: body.data,
        language: req.headers["accept-language"],
        authorization: req.headers.authorization,
      });
      if (api.failures > 0) {
        api.failures--;
        res.writeHead(503).end(JSON.stringify({ message: "Unavailable" }));
        return;
      }
      if (req.url === directory) {
        const organizations = [river, riverCouncil].filter((org) =>
          org.displayName
            .toLowerCase()
            .includes(body.data.query?.toLowerCase() ?? ""),
        );
        const start = body.data.after
          ? organizations.findIndex(
              (org) => org.organizationHandle === body.data.after,
            ) + 1
          : 0;
        const result: PostApiV1OrganizationDirectoryResponse = {
          organizations: organizations.slice(start, start + 1),
          next:
            organizations.length > start + 1
              ? organizations[start]?.organizationHandle
              : undefined,
        };
        res.end(JSON.stringify(result));
        return;
      }
      const org =
        body.data.organizationHandle === "old-river"
          ? river
          : [river, riverCouncil].find(
              ({ organizationHandle }) =>
                organizationHandle === body.data.organizationHandle,
            );
      const matches =
        org === riverCouncil
          ? councilProjects.filter(({ title }) =>
              title
                .toLowerCase()
                .includes(body.data.query?.toLowerCase() ?? ""),
            )
          : [];
      const offset = body.data.after === "riverNext" ? 1 : 0;
      const result: PostApiV1OrganizationProfileResponse = org
        ? {
            found: true,
            profile:
              org.organizationSlugId === river.organizationSlugId
                ? { ...org, coverImageUrl: riverCover }
                : org,
            projects: matches.slice(offset, offset + 1),
            next: matches.length > offset + 1 ? "riverNext" : undefined,
          }
        : { found: false };
      res.end(JSON.stringify(result));
    };
    await withParticipantApi({ baseURL, handle, run: () => use(api) });
  },
});

test("the localized directory renders on the first response without signing in", async ({
  request,
  organizationApi,
}) => {
  const response = await request.get("/de/explore/organizations?q=River");
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain(
    '/de/explore/organizations/river_trust"',
  );
  expect(organizationApi.requests).toEqual([
    {
      path: directory,
      body: { query: "River" },
      language: "de",
      authorization: undefined,
    },
  ]);
});

test("organization search keeps the exhausted server retry budget through hydration", async ({
  page,
  organizationApi,
}) => {
  organizationApi.failures = 2;
  await openInteractivePage({
    page,
    path: "/explore/search?tab=organizations&q=%20Council%20",
  });
  const main = page.getByRole("main");
  const retry = main.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeEnabled();
  expect(organizationApi.requests.map(({ body }) => body.query)).toEqual([
    "Council",
    "Council",
  ]);
  await retry.press("Enter");
  await expect(
    main.getByRole("link", { name: /^River Council/ }),
  ).toBeVisible();
  await expect(retry).toBeHidden();
  expect(organizationApi.requests).toHaveLength(3);
});

test("sign-in keeps the shallow directory filter through Escape and Forward", async ({
  page,
  organizationApi,
}) => {
  await mockReturningLogin(page);
  await openInteractivePage({ page, path: "/explore/organizations" });
  const search = page.getByRole("searchbox", { name: "Search organizations" });
  await search.fill("Council");
  await search.press("Enter");
  await expect
    .poll(() => organizationApi.requests.at(-1)?.body.query)
    .toBe("Council");
  let sends = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/email/authenticate")) sends++;
  });
  await page.getByRole("button", { name: messages.app_account_login }).click();
  const dialog = page.getByRole("dialog");
  const email = dialog.getByRole("textbox", { name: messages.auth_email });
  const code = dialog.getByRole("textbox", { name: messages.auth_code_label });
  await email.fill("member@example.org");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await code.fill("123");
  await page.keyboard.press("Escape");
  await expect(email).toBeFocused();
  await page.goForward();
  await expect(code).toBeFocused();
  await expect(code).toHaveValue("");
  await page.goBack();
  await expect(email).toHaveValue("member@example.org");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.goForward();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL("/explore/organizations?q=Council");
  await expect(search).toHaveValue("Council");
  expect(sends).toBe(1);
});

test("the directory pages matching organizations and restores the filter from a profile", async ({
  page,
  organizationApi,
}) => {
  await openInteractivePage({ page, path: "/explore/organizations" });
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", { name: "Search organizations" });
  await expect(
    main.getByRole("link", { name: /^River Council/ }),
  ).toBeVisible();
  await search.fill("River");
  await expect(page).toHaveURL("/explore/organizations");
  await search.press("Enter");
  await expect(page).toHaveURL("/explore/organizations?q=River");
  await expect
    .poll(() =>
      organizationApi.requests.some(({ body }) => body.query === "River"),
    )
    .toBe(true);
  await expect(search).toBeFocused();
  await expect
    .poll(() =>
      organizationApi.requests.some(
        ({ body }) =>
          body.query === "River" && body.after === river.organizationHandle,
      ),
    )
    .toBe(true);
  await main.getByRole("link", { name: /^River Council/ }).press("Enter");
  await expect(
    main.getByRole("link", { name: "River restoration" }),
  ).toHaveAttribute("href", "/project/river-project");
  await page.goBack();
  await expect(search).toHaveValue("River");
  await expect(
    main.getByRole("link", { name: /^River Council/ }),
  ).toBeVisible();
  await search.clear();
  await expect(page).toHaveURL("/explore/organizations");
});

test("returning to a stale directory keeps its rows during an outage and refreshes on reconnect", async ({
  page,
  context,
  organizationApi,
}) => {
  await page.clock.install();
  await openInteractivePage({ page, path: "/explore/organizations" });
  const tile = page.getByRole("link", { name: /^River Trust/ });
  await tile.click();
  await expect(
    page.getByRole("heading", { name: "River Trust" }),
  ).toBeVisible();
  await page.clock.fastForward(20_000);
  organizationApi.failures = 2;
  await page.goBack();
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  await expect(tile).toBeVisible();
  await context.setOffline(true);
  const recovered = page.waitForResponse(
    (response) => response.url().endsWith(directory) && response.ok(),
  );
  await context.setOffline(false);
  await recovered;
  await expect(retry).toBeHidden();
  await expect(tile).toBeVisible();
});

test("an old handle resolves to the current signed-out profile", async ({
  page,
  organizationApi,
}) => {
  await page.route("https://example.invalid/river-*.webp", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
    }),
  );
  await openInteractivePage({ page, path: "/explore/organizations/old-river" });
  const header = page.locator("main header");
  await expect(
    header.getByRole("heading", { name: "River Trust", level: 1 }),
  ).toBeVisible();
  await expect(header.getByText("@river_trust", { exact: true })).toBeVisible();
  await expect(header.getByText(river.description)).toBeVisible();
  await expect(
    header.getByRole("link", { name: river.websiteUrl }),
  ).toHaveAttribute("href", river.websiteUrl);
  await expect(
    header.getByRole("button", { name: messages.abuse_actions }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.agoracitizen.network/explore/organizations/river_trust",
  );
  await expect(header.locator(`img[src="${riverCover}"]`)).toBeVisible();
  await expect(header.locator(`img[src="${river.imageUrl}"]`)).toBeVisible();
  await expect(
    page.getByText("No public projects credit this organization yet."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: messages.org_profile_edit }),
  ).toHaveCount(0);
  await expect(header.locator('a[href^="/organizations/"]')).toHaveCount(0);
  expect(organizationApi.requests[0]?.authorization).toBeUndefined();
});

test("an unavailable profile logo falls back to initials even when it fails before hydration", async ({
  page,
  organizationApi,
}) => {
  await page.route("https://example.invalid/river-*.webp", (route) =>
    route.fulfill({ status: 404 }),
  );
  await openInteractivePage({
    page,
    path: "/explore/organizations/river_trust",
  });
  const header = page.locator("main header");
  await expect(header.getByText("RT", { exact: true })).toBeVisible();
  await expect(header.locator(`img[src="${riverCover}"]`)).toHaveCount(0);
  expect(organizationApi.requests).toContainEqual(
    expect.objectContaining({ path: profilePath }),
  );
});

test("the public profile renders Explore cards on the server and pages them by keyboard", async ({
  page,
  organizationApi,
}) => {
  // Keep the automatic paging marker below the fold until Enter. Opening
  // the credits dialog first can scroll the marker into view.
  await page.setViewportSize({ width: 1024, height: 420 });
  const hydrated = page.waitForResponse("**/api/v1/auth/session");
  const response = await page.goto("/explore/organizations/river-council");
  const html = await response?.text();
  await hydrated;
  expect(html).toContain(
    `href="${new URL("/project/river-project", page.url()).href}"`,
  );
  expect(html).toContain('datetime="2026-10-01T12:00:00.000Z"');
  const main = page.getByRole("main");
  const card = main.getByRole("article").first();
  await expect(card.getByText("A plan for new habitats.")).toBeVisible();
  await expect(card.getByTitle("Activities (3)")).toBeVisible();
  await expect(
    card.getByRole("button", { name: messages.abuse_actions }),
  ).toBeVisible();
  const more = main.getByRole("button", { name: messages.explore_load_more });
  await more.evaluate((button) => {
    button.focus({ preventScroll: true });
  });
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    main.getByRole("link", { name: "Bridge repairs" }),
  ).toBeFocused();
  await expect(main.getByRole("article")).toHaveCount(2);
  expect(organizationApi.requests.map(({ body }) => body.after)).toEqual([
    undefined,
    "riverNext",
  ]);
  await card
    .getByRole("button", { name: "Public credits: River Council" })
    .click();
  await expect(
    page.getByRole("dialog").getByRole("link", { name: "River Council" }),
  ).toHaveAttribute("href", "/explore/organizations/river-council");
  const partner = page
    .getByRole("dialog")
    .getByRole("button", { name: /Waterways Trust/ });
  await partner.press("Enter");
  await expect(
    page.getByRole("link", { name: messages.project_credits_external_open }),
  ).toHaveAttribute("href", externalPartner.websiteUrl);
  await page.keyboard.press("Escape");
  await expect(partner).toBeFocused();
  await page.keyboard.press("Escape");
});

test("project searches keep the profile through failure and restore list view and focus on Back", async ({
  page,
  organizationApi,
}) => {
  const path = "/explore/organizations/river-council";
  await openInteractivePage({ page, path });
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", {
    name: messages.explore_org_search,
  });
  await main.getByRole("radio", { name: messages.collection_list }).click();
  await expect(
    main.getByRole("link", { name: "Bridge repairs" }),
  ).toBeVisible();
  organizationApi.failures = 2;
  await search.fill("restoration");
  await search.press("Enter");
  const retry = main.getByRole("button", {
    name: messages.auth_retry,
    exact: true,
  });
  await expect(retry).toHaveAccessibleDescription(
    messages.explore_projects_load_failed,
  );
  await expect(
    main.getByRole("heading", { name: riverCouncil.displayName }),
  ).toBeVisible();
  await expect(search).toBeFocused();
  await retry.press("Enter");
  const project = page.getByRole("link", { name: "River restoration" });
  await expect(main.getByRole("row").filter({ has: project })).toBeVisible();
  await expect(project).toBeFocused();
  await expect(main.getByRole("link", { name: "Bridge repairs" })).toHaveCount(
    0,
  );
  await project.press("Enter");
  await expect(page).toHaveURL("/project/river-project");
  await page
    .getByRole("banner")
    .getByRole("link", { name: riverCouncil.displayName, exact: true })
    .click();
  await expect(page).toHaveURL(`${path}?q=restoration`);
  await expect(search).toHaveValue("restoration");
  await expect(main.getByRole("row").filter({ has: project })).toBeVisible();
  await expect(project).toBeFocused();
  await search.fill("missing");
  await search.press("Enter");
  await expect(
    main.getByText(messages.project_create_search_empty),
  ).toBeVisible();
  await main
    .getByRole("button", { name: messages.org_public_clear_search })
    .click();
  await expect(page).toHaveURL(path);
  await expect(search).toBeFocused();
  await expect(
    main.getByRole("link", { name: "Bridge repairs" }),
  ).toBeVisible();
});

test("managers see Manager view without a direct profile editor link", async ({
  page,
  organizationApi,
}) => {
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: {
        organizations: [{ ...councilMembership, role: "manager" }],
      } satisfies PostApiV1OrganizationMembershipsListResponse,
    }),
  );
  await openInteractivePage({
    page,
    path: "/explore/organizations/river-council",
  });
  const main = page.getByRole("main");
  await expect(
    main.getByRole("link", { name: messages.workspace_manager_view }),
  ).toHaveAttribute(
    "href",
    `/organizations/${riverCouncil.organizationSlugId}`,
  );
  await expect(
    main.getByRole("link", { name: messages.org_profile_edit }),
  ).toHaveCount(0);
  expect(organizationApi.requests[0]?.authorization).toBeUndefined();
});

test("admins see only Admin view for management and lose the link if membership verification fails", async ({
  page,
  organizationApi,
}) => {
  await provisionSignedInDevice(page);
  let checks = 0;
  await page.route("**/api/v1/organization/memberships/list", (route) => {
    expectBearerToken(route.request());
    checks++;
    return checks === 1
      ? route.fulfill({
          json: {
            organizations: [{ ...councilMembership, role: "admin" }],
          } satisfies PostApiV1OrganizationMembershipsListResponse,
        })
      : route.fulfill({ status: 503, json: {} });
  });
  const path = "/explore/organizations/river-council";
  await openInteractivePage({ page, path });
  const main = page.getByRole("main");
  const edit = main.getByRole("link", { name: messages.org_profile_edit });
  const adminView = main.getByRole("link", {
    name: messages.workspace_admin_view,
  });
  await expect(adminView).toHaveAttribute(
    "href",
    `/organizations/${riverCouncil.organizationSlugId}`,
  );
  await expect(edit).toHaveCount(0);
  await page.reload();
  await expect.poll(() => checks).toBe(3);
  await expect(edit).toHaveCount(0);
  await expect(adminView).toHaveCount(0);
  await expect(main.getByText(messages.authoring_action_failed)).toHaveCount(0);
  await expect(
    main.getByRole("button", { name: messages.auth_retry }),
  ).toHaveCount(0);
  await expect(
    main.getByRole("link", { name: "River restoration" }),
  ).toBeVisible();
  expect(
    organizationApi.requests.every(({ authorization }) => !authorization),
  ).toBe(true);
});

test("on mobile, Moderator view opens the right project even when titles match", async ({
  page,
  organizationApi,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: {
        organizations: [{ ...councilMembership, role: "moderator" }],
      } satisfies PostApiV1OrganizationMembershipsListResponse,
    }),
  );
  const project = {
    projectSlugId: "river01",
    sourceVersion: councilProjects[0].sourceVersion,
    title: "River restoration",
    access: "moderating",
    directoryVisibility: "listed",
    managingOrganizationNames: [riverCouncil.displayName],
    managementOrganizationSlugIds: [],
    moderationOrganizationSlugIds: [riverCouncil.organizationSlugId],
    conversationCount: 0,
  } satisfies PostApiV1ProjectManagementListResponse["projects"][number];
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            ...project,
            projectSlugId: "other01",
            sourceVersion: councilProjects[1].sourceVersion,
          },
          project,
        ],
      },
    }),
  );
  await page.route("**/api/v1/project/management/navigation", (route) =>
    route.fulfill({
      json: { access: project.access, title: project.title, conversations: [] },
    }),
  );
  await openInteractivePage({
    page,
    path: "/explore/organizations/river-council",
  });
  const main = page.getByRole("main");
  const moderatorView = main.getByRole("link", {
    name: messages.workspace_moderator_view,
  });
  await expect(moderatorView).toHaveAttribute(
    "href",
    `/organizations/${riverCouncil.organizationSlugId}`,
  );
  await expect(
    main.getByRole("link", { name: messages.org_profile_edit }),
  ).toHaveCount(0);
  await main.getByRole("link", { name: "River restoration" }).click();
  await expect(moderatorView).toHaveAttribute(
    "href",
    "/manage/project/river01",
  );
  await expect(moderatorView).toBeInViewport({ ratio: 1 });
  await moderatorView.press("Enter");
  await expect(page).toHaveURL("/manage/project/river01");
  await expect(
    main.getByText(messages.org_moderator, { exact: true }),
  ).toBeVisible();
  expect(organizationApi.requests[0]?.authorization).toBeUndefined();
});

test("Explore links organization search results to their public profile and back", async ({
  page,
  organizationApi,
}) => {
  const search = "/explore/search?q=Council&tab=organizations";
  await openInteractivePage({ page, path: search });
  const serverNavigations: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.isNavigationRequest() || path.endsWith("/__data.json"))
      serverNavigations.push(path);
  });
  const tile = page.getByRole("link", { name: /^River Council/ });
  await expect(tile).toBeVisible();
  await tile.press("Enter");
  await expect(
    page.getByRole("heading", { name: "River Council" }),
  ).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", {
      name: messages.explore_results.replace("{query}", "Council"),
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(search);
  await expect(tile).toBeVisible();
  expect(serverNavigations).toEqual([]);
  expect(
    organizationApi.requests.some(({ body }) => body.query === "Council"),
  ).toBe(true);
});

test("a failed directory search offers retry without clearing the filter", async ({
  page,
  organizationApi,
}) => {
  await openInteractivePage({ page, path: "/explore/organizations" });
  await expect(
    page.getByRole("link", { name: /^River Council/ }),
  ).toBeVisible();
  organizationApi.failures = 2;
  const search = page.getByRole("searchbox");
  await search.fill("Council");
  await page
    .getByRole("button", { name: messages.explore_search, exact: true })
    .click();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /^River Council/ }),
  ).toBeVisible();
  await expect(search).toHaveValue("Council");
  expect(
    organizationApi.requests.filter(({ body }) => body.query === "Council"),
  ).toHaveLength(3);
});

async function refreshProject(page: Page) {
  await page.clock.install();
  await page.clock.fastForward(31_000);
  const refresh = page.waitForResponse(
    "**/api/v1/project/participant/page/fetch",
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await refresh;
}

test("public credits use the managed logo and recover to the master on failure", async ({
  page,
  baseURL,
  organizationApi,
}) => {
  const master = new URL(
    "/api/v1/media/images/abcdefghijklmnopqrstuv",
    baseURL,
  );
  master.port = String(Number(master.port) + 1);
  organizationApi.partnerImageUrl = master.href;
  const variant = `${master.href}/logo-v1`;
  await page.route(variant, (route) => route.fulfill({ status: 503 }));
  await page.route(master.href, (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><rect width="100" height="40"/></svg>',
    }),
  );
  const attempt = page.waitForRequest(variant);
  await openInteractivePage({ page, path: "/project/river-project" });
  await attempt;
  const credits = page.getByRole("button", {
    name: /Public credits: River Council/,
  });
  await expect(credits.locator("img")).toHaveAttribute("src", master.href);
  await expect(credits.locator("img")).toHaveJSProperty("naturalWidth", 100);
});

test("public credits fit a wide logo inside a tall transparent canvas in both views", async ({
  page,
  baseURL,
  organizationApi,
}) => {
  const logo = new URL("/api/v1/media/images/partner", baseURL);
  logo.port = String(Number(logo.port) + 1);
  organizationApi.partnerImageUrl = logo.href;
  await page.route(logo.href, (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="400"><rect x="20" y="100" width="160" height="40"/></svg>',
    }),
  );
  await page.setViewportSize({ width: 375, height: 700 });
  await openInteractivePage({ page, path: "/project/river-project" });
  const credits = page.getByRole("button", {
    name: /Public credits: River Council/,
  });
  async function expectWideLogo(view: Locator) {
    const image = view.locator("img");
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate(
          (element) =>
            element instanceof HTMLImageElement &&
            element.naturalWidth > 3 * element.naturalHeight &&
            element.clientWidth > element.clientHeight,
        ),
      )
      .toBe(true);
  }
  await expectWideLogo(credits);
  await credits.click();
  const dialog = page.getByRole("dialog");
  await expectWideLogo(dialog);
  await expect(dialog.getByText(externalPartner.displayName)).toBeVisible();
});

test("public credits keep the organization name and website actions visible at double text size", async ({
  page,
  organizationApi,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openInteractivePage({ page, path: "/project/river-project" });
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  const credits = page.getByRole("button", {
    name: /Public credits: River Council/,
  });
  await expect(credits.getByText(riverCouncil.displayName)).toBeVisible();
  await credits.click();
  const dialog = page.getByRole("dialog");
  const partner = dialog.getByRole("button", { name: /Waterways Trust/ });
  await partner.scrollIntoViewIfNeeded();
  await expect(partner).toBeInViewport({ ratio: 1 });
  await partner.click();
  const destination = dialog.getByText(
    new URL(organizationApi.partnerWebsite).host,
  );
  await destination.scrollIntoViewIfNeeded();
  await expect(destination).toBeInViewport({ ratio: 1 });
  const openWebsite = dialog.getByRole("link", {
    name: messages.project_credits_external_open,
  });
  await openWebsite.scrollIntoViewIfNeeded();
  await expect(openWebsite).toBeInViewport({ ratio: 1 });
});

test("public credits ask before opening an outside website in a new tab", async ({
  page,
  organizationApi,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openInteractivePage({ page, path: "/project/river-project" });
  await page
    .getByRole("button", { name: "Public credits: River Council" })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(externalPartner.displayName)).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: /Waterways Trust/ }),
  ).toHaveCount(0);
  const partner = dialog.getByRole("button", { name: /Waterways Trust/ });
  const visit = dialog.getByRole("link", {
    name: messages.project_credits_external_open,
  });
  const visits: string[] = [];
  await page.context().route("https://*.example.org/**", (route) => {
    visits.push(route.request().url());
    return route.fulfill({ body: "Waterways Trust" });
  });
  await partner.click();
  await expect(dialog).toHaveAccessibleName(
    messages.project_credits_external_title,
  );
  await expect(
    dialog.getByText("waterways.example.org", { exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(partner).toBeFocused();
  expect(visits).toEqual([]);
  await partner.click();
  organizationApi.partnerWebsite = "https://replacement.example.org/";
  await refreshProject(page);
  await expect(visit).toHaveAttribute("href", externalPartner.websiteUrl);
  await expect(visit).toHaveAttribute("target", "_blank");
  await expect(visit).toHaveAttribute("rel", "noopener noreferrer");
  const popup = page.waitForEvent("popup");
  await visit.click();
  const website = await popup;
  await expect(website).toHaveURL(externalPartner.websiteUrl);
  await website.close();
  expect(visits).toEqual([externalPartner.websiteUrl]);
  await expect(dialog).toHaveAccessibleName(messages.project_create_credits);
  await partner.click();
  await expect(visit).toHaveAttribute("href", organizationApi.partnerWebsite);
  expect(organizationApi.requests).toEqual([]);
});

test("public credits link to the organization and show the project contact below it", async ({
  page,
  organizationApi,
}) => {
  await openInteractivePage({ page, path: "/project/river-project" });
  await expect(
    page.locator('main header a[href^="/manage/project/"]'),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Public credits: River Council" })
    .click();
  const dialog = page.getByRole("dialog");
  const credit = dialog.getByRole("link", { name: "River Council" });
  await expect(credit).not.toHaveAttribute("target", "_blank");
  await expect(dialog.getByText("Local club")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Local club/ })).toHaveCount(0);
  await expect(
    dialog.getByText(messages.project_create_credit_website, { exact: true }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("heading").last()).toHaveText(
    messages.project_create_contact_heading,
  );
  await expect(dialog.getByText("Sam Rivers")).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: messages.project_create_contact_email }),
  ).toHaveAttribute("href", "mailto:sam@example.org");
  const contactWebsite = dialog.getByRole("button", {
    name: messages.project_create_contact_website,
  });
  await contactWebsite.click();
  const openWebsite = dialog.getByRole("link", {
    name: messages.project_credits_external_open,
  });
  await expect(openWebsite).toHaveAttribute(
    "href",
    "https://example.org/contact",
  );
  await page.goBack();
  await expect(contactWebsite).toBeFocused();
  await page.goForward();
  await expect(openWebsite).toHaveAttribute(
    "href",
    "https://example.org/contact",
  );
  await page.goBack();
  await expect(contactWebsite).toBeFocused();
  await credit.getByText("RC", { exact: true }).click();
  await expect(page).toHaveURL("/explore/organizations/river-council");
  await expect(
    page.getByRole("heading", { name: "River Council" }),
  ).toBeVisible();
  expect(
    organizationApi.requests.some(
      ({ body }) => body.organizationHandle === "river-council",
    ),
  ).toBe(true);
});

test("credit reports stay in one sheet and identify the project behind an external link", async ({
  page,
  organizationApi,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await provisionSignedInDevice(page);
  const submit = "**/api/v1/abuse-report/submit";
  await page.route(submit, (route) => route.fulfill({ status: 409 }));
  await openInteractivePage({ page, path: "/project/river-project" });
  const opener = page.getByRole("button", {
    name: /Public credits: River Council/,
  });
  await opener.click();
  const dialog = page.getByRole("dialog");
  const actions = (name: string) =>
    dialog
      .getByRole("listitem")
      .filter({ hasText: name })
      .getByRole("button", { name: messages.abuse_actions });
  const council = actions(riverCouncil.displayName);
  await council.press("Enter");
  await page
    .getByRole("menuitem", { name: messages.abuse_organization })
    .click();
  await expect(dialog).toHaveAccessibleName(messages.abuse_organization);
  await dialog
    .getByRole("button", { name: messages.project_create_credits })
    .click();
  await expect(council).toBeFocused();

  await actions(externalPartner.displayName).click();
  await page.getByRole("menuitem", { name: messages.abuse_project }).click();
  await expect(dialog).toHaveAccessibleName(messages.abuse_project);
  await expect(
    dialog
      .getByRole("paragraph")
      .filter({ hasText: externalPartner.displayName }),
  ).toBeVisible();
  await expect(dialog.getByText(messages.abuse_credit)).toBeVisible();
  await dialog.getByRole("combobox", { name: messages.abuse_reason }).click();
  await page.getByRole("option", { name: messages.abuse_malicious }).click();
  const explanation = dialog.getByRole("textbox");
  await explanation.fill("Unexpected redirect");
  organizationApi.partnerWebsite = "https://replacement.example.org/";
  await refreshProject(page);
  await expect(explanation).toHaveValue("Unexpected redirect");
  await expect(dialog.getByText(externalPartner.websiteUrl)).toBeVisible();
  const submitted = page.waitForRequest(submit);
  await dialog.getByRole("button", { name: messages.abuse_send }).click();
  expect((await submitted).postDataJSON()).toMatchObject({
    target: {
      kind: "project",
      projectAddress: "river-project",
      sourceVersion: "0581fb22-f0a0-4790-9722-28a77c118851",
      field: "credit",
    },
    reason: "malicious_link",
    explanation: "Unexpected redirect",
    displayedText: "Waterways Trust\nhttps://waterways.example.org/",
  });
  await expect(dialog.getByRole("alert")).toHaveText(messages.abuse_changed);
  await dialog
    .getByRole("button", { name: messages.workspace_dialog_close })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await dialog.getByRole("button", { name: /Waterways Trust/ }).click();
  await expect(
    dialog.getByRole("link", { name: messages.project_credits_external_open }),
  ).toHaveAttribute("href", organizationApi.partnerWebsite);
  expect(organizationApi.requests).toEqual([]);
});
