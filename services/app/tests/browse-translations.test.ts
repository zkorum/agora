import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import { provisionSignedInDevice } from "./scenarios/workspace-session.js";

const sourceVersion = "1b907977-39d3-4dcc-a528-7dfb0e1e0001";
const projectSlugId = "qB-lWum";
const translationPath = "**/api/v1/participant/translation/request";
const alternate = { title: "Town garden", bodyPlainText: "Shared spaces" };
const showTranslation = {
  name: messages.participant_translation_show_translation,
};

test("the project list checks a lost translation reply on its own list; the overview switches locally", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const writes: unknown[] = [];
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?*",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.turnstile = {
          render(node, options) {
            if (options.action !== "content_translation" ||
                options.sitekey !== "test-site-key" ||
                options.appearance !== "interaction-only")
              throw Error("Expected Managed translation");
            queueMicrotask(() => options.callback("facilitator-token"));
            return "widget";
          },
          reset() {}, remove() {}
        };`,
      }),
  );
  let challenged = false;
  await page.route(translationPath, async (route) => {
    const token = await route.request().headerValue("x-turnstile-token");
    if (!challenged) {
      expect(token).toBeNull();
      challenged = true;
      return route.fulfill({ status: 428 });
    }
    expect(token).toBe("facilitator-token");
    writes.push(route.request().postDataJSON());
    await route.abort("connectionreset");
  });
  const original = "Jardin municipal";
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            projectSlugId,
            title: original,
            directoryVisibility: "unlisted",
            managingOrganizationNames: ["Town council"],
            access: "managing",
            managementOrganizationSlugIds: ["test-organization-slug"],
            conversationCount: 0,
            translation: writes.length
              ? {
                  sourceVersion,
                  status: "completed",
                  mode: "original",
                  alternate,
                }
              : { sourceVersion, status: "not_requested", mode: "original" },
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/project/management/overview", (route) =>
    route.fulfill({
      json: {
        title: original,
        draftCount: 0,
        publishedCount: 0,
        conversations: [],
        translation: {
          sourceVersion,
          status: "completed",
          mode: "original",
          alternate,
        },
      },
    }),
  );
  await page.goto("/manage");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: original })).toBeVisible();
  expect(writes).toEqual([]);
  await main.getByRole("button", showTranslation).click();
  await expect(main.getByText(alternate.bodyPlainText)).toBeVisible();
  await main.getByRole("link", { name: alternate.title }).click();
  await expect(main.getByRole("heading", { name: original })).toBeVisible();
  await main.getByRole("button", showTranslation).click();
  await expect(
    main.getByRole("heading", { name: alternate.title }),
  ).toBeVisible();
  expect(writes).toEqual([
    {
      subject: { kind: "managed_project", projectSlugId },
      sourceVersion,
    },
  ]);
});

test("Explore respects Retry-After and starts a fresh challenge only after a new 428", async ({
  page,
}) => {
  const writes: unknown[] = [];
  const tokens: (string | null)[] = [];
  let widgetLoads = 0;
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?*",
    (route) => {
      widgetLoads++;
      return route.fulfill({
        contentType: "application/javascript",
        body: `let issued = 0; window.turnstile = {
        render(node, options) {
          if (options.action !== "content_translation" || options.sitekey !== "test-site-key" ||
              options.appearance !== "interaction-only")
            throw Error("Unexpected challenge");
          queueMicrotask(() => options.callback("translation-token-" + ++issued));
          return "widget";
        },
        reset() {}, remove() {}
      };`,
      });
    },
  );
  const publicSlug = "town-garden";
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "visitor" } }),
  );
  await page.route(translationPath, async (route) => {
    writes.push(route.request().postDataJSON());
    tokens.push(await route.request().headerValue("x-turnstile-token"));
    if (writes.length === 1 || writes.length === 3)
      return route.fulfill({ status: 428 });
    if (writes.length === 2)
      return route.fulfill({
        status: 429,
        headers: {
          "Retry-After": "30",
          "Access-Control-Expose-Headers": "Retry-After",
        },
      });
    return route.fulfill({ json: { status: "available" } });
  });
  await page.route("**/api/v1/explore/projects/shelves", async (route) => {
    const project = {
      publicSlug,
      sourceVersion,
      title: "Jardin municipal",
      createdAt: "2026-01-08T12:00:00.000Z",
      conversationCount: 0,
      credits: [],
      translation:
        writes.length === 4
          ? { sourceVersion, status: "completed", mode: "original", alternate }
          : { sourceVersion, status: "not_requested", mode: "original" },
    };
    await route.fulfill({
      json: { active: { projects: [project] }, newest: { projects: [] } },
    });
  });
  await page.goto("/manage");
  await expect(
    page
      .getByRole("main")
      .getByRole("button", { name: messages.project_list_create }),
  ).toBeEnabled();
  await page
    .getByRole("link", { name: messages.app_nav_explore, exact: true })
    .first()
    .click();
  const main = page.getByRole("main");
  await expect(
    main.getByRole("link", { name: "Jardin municipal" }),
  ).toBeVisible();
  expect(writes).toEqual([]);
  expect(widgetLoads).toBe(0);
  await page.clock.install();
  const translate = main.getByRole("button", showTranslation);
  await translate.click();
  await expect(main.getByText(/Too many translation requests/)).toBeVisible();
  await page.clock.fastForward(20_000);
  await expect(translate).toBeDisabled();
  await page.clock.fastForward(11_000);
  await expect(translate).toBeEnabled();
  expect(tokens).toEqual([null, "translation-token-1"]);
  await translate.click();
  await expect(
    main.getByRole("link", { name: alternate.title }),
  ).toHaveAttribute("href", `/project/${publicSlug}`);
  await expect(main.getByText(alternate.bodyPlainText)).toBeVisible();
  expect(widgetLoads).toBe(1);
  expect(tokens).toEqual([
    null,
    "translation-token-1",
    null,
    "translation-token-2",
  ]);
  const request = {
    subject: { kind: "project", projectAddress: publicSlug },
    sourceVersion,
  };
  expect(writes).toEqual([request, request, request, request]);
});

test("History waits for a new participant read of the visited invitation before offering its alternate", async ({
  page,
}) => {
  const address = "p_abcdefg";
  const title = "Jardin municipal";
  const ready = Promise.withResolvers<undefined>();
  const readStarted = Promise.withResolvers<undefined>();
  let inHistory = false;
  const writes: unknown[] = [];
  await page.route("**/api/v1/participant/history/resolve", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      visits: [{ kind: "project", projectAddress: address }],
    });
    return route.fulfill({
      json: {
        visits: [
          {
            kind: "project",
            projectAddress: address,
            title,
            visitedAt: Date.now(),
            conversationCount: 0,
            participated: false,
          },
        ],
      },
    });
  });
  await page.route(translationPath, (route) => {
    writes.push(route.request().postDataJSON());
    return route.abort();
  });
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "visitor" } }),
  );
  await page.route(
    "**/api/v1/project/participant/page/fetch",
    async (route) => {
      expect(await route.request().headerValue("authorization")).toBeNull();
      expect(route.request().postDataJSON()).toEqual({
        projectAddress: address,
      });
      if (inHistory) {
        readStarted.resolve(undefined);
        await ready.promise;
      }
      await route.fulfill({
        json: {
          project: {
            sourceVersion,
            title,
            attributions: [],
            conversationCount: 0,
            participationCount: 0,
            voteCount: 0,
            translation: {
              sourceVersion,
              status: "completed",
              mode: "original",
              alternate: {
                title: inHistory ? alternate.title : "Earlier translation",
              },
            },
          },
          conversations: [],
        },
      });
    },
  );
  await page.goto("/history?tab=projects");
  await expect(page.getByRole("tab", { name: /Projects/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // This is an independently acquired participant address. Opening a document
  // would discard the device-local guest history that this test exercises.
  await page.evaluate((address) => {
    const anchor = document.createElement("a");
    anchor.href = `/project/${address}`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }, address);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: title })).toBeVisible();
  inHistory = true;
  await page.goBack();
  try {
    await readStarted.promise;
    await expect(main.getByRole("button", showTranslation)).toHaveCount(0);
  } finally {
    ready.resolve(undefined);
  }
  await main.getByRole("button", showTranslation).click();
  await expect(
    main.getByRole("link", { name: alternate.title }),
  ).toHaveAttribute("href", `/project/${address}`);
  expect(writes).toEqual([]);
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
  ).not.toContain(alternate.title);
});
