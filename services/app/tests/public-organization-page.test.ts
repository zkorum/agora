import { expect, test as base } from "@playwright/test";
import { json } from "node:stream/consumers";
import { z } from "zod";

import type {
  PostApiV1OrganizationDirectoryResponse,
  PostApiV1OrganizationProfileResponse,
  PostApiV1ProjectParticipantPageFetchResponse,
} from "#lib/api/generated/types.gen.js";

import messages from "../messages/en.json" with { type: "json" };
import {
  type ParticipantApiHandler,
  withParticipantApi,
} from "./scenarios/participant-api.js";
import { openInteractivePage } from "./scenarios/participant-navigation.js";

const directory = "/api/v1/organization/directory";
const profilePath = "/api/v1/organization/profile";
const riverCover = "https://example.invalid/river-cover.webp";
const river = {
  organizationSlugId: "abcdefghijklmnopqrstuv",
  organizationHandle: "river_trust",
  displayName: "River Trust",
  projectCount: 0,
};
const riverCouncil = {
  organizationSlugId: "zyxwvutsrqponmlkjihgfe",
  organizationHandle: "river-council",
  displayName: "River Council",
  projectCount: 1,
};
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

const test = base.extend<{
  organizationApi: { requests: RequestRecord[]; failures: number };
}>({
  organizationApi: async ({ baseURL }, use) => {
    const api = { requests: new Array<RequestRecord>(), failures: 0 };
    const handle: ParticipantApiHandler = async ({ req, res }) => {
      if (req.url === "/api/v1/project/participant/page/fetch") {
        const result: PostApiV1ProjectParticipantPageFetchResponse = {
          project: {
            sourceVersion: "0581fb22-f0a0-4790-9722-28a77c118851",
            title: "River restoration",
            attributions: [
              {
                displayName: riverCouncil.displayName,
                initials: "RC",
                role: "sponsor",
                organizationHandle: riverCouncil.organizationHandle,
              },
            ],
            conversationCount: 0,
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
      const result: PostApiV1OrganizationProfileResponse = org
        ? {
            found: true,
            profile:
              org.organizationSlugId === river.organizationSlugId
                ? { ...org, coverImageUrl: riverCover }
                : org,
            projects: org.projectCount
              ? [
                  {
                    publicSlug: "river-project",
                    sourceVersion: "0581fb22-f0a0-4790-9722-28a77c118851",
                    title: "River restoration",
                  },
                ]
              : [],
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
  await page.goto("/explore/organizations/old-river");
  await expect(
    page.getByRole("heading", { name: "River Trust" }),
  ).toBeVisible();
  await expect(page.getByText("river_trust", { exact: true })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.agoracitizen.network/explore/organizations/river_trust",
  );
  await expect(page.locator("main header img")).toHaveAttribute(
    "src",
    riverCover,
  );
  await expect(
    page.getByText("No public projects credit this organization yet."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: messages.org_profile_edit }),
  ).toHaveCount(0);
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
  await page.getByRole("banner").getByRole("link", { name: "Explore" }).click();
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

test("a public project credit links to its organization by handle", async ({
  page,
  organizationApi,
}) => {
  await openInteractivePage({ page, path: "/project/river-project" });
  await page
    .getByRole("button", { name: "Public credits: River Council" })
    .click();
  const credit = page
    .getByRole("dialog")
    .getByRole("link", { name: "River Council" });
  await credit.click();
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
