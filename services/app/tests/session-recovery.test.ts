import { expect, type Page, test } from "@playwright/test";

import type { PostApiV1AuthCheckLoginStatusResponse } from "#lib/api/generated/types.gen.js";
import { app_account_menu_for } from "#lib/paraglide/messages.js";

import messages from "../messages/en.json" with { type: "json" };
import ja from "../messages/ja.json" with { type: "json" };
import { signInAsJamie } from "./scenarios/preview-sign-in.js";

const statusPath = "**/api/v1/auth/check-login-status";
const unknown = {
  isKnown: false,
  isRegistered: false,
  isLoggedIn: false,
  credentials: { email: null, phone: null, rarimo: null },
} satisfies PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];
const signedIn = {
  isKnown: true,
  isRegistered: true,
  isLoggedIn: true,
  userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
  credentials: { email: "person@example.org", phone: null, rarimo: null },
} satisfies PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/user/profile/get", (route) =>
    route.fulfill({
      json: {
        activePostCount: 0,
        createdAt: "2026-10-01T00:00:00Z",
        username: "town_reader",
        isSiteModerator: false,
        isSiteOrgAdmin: false,
        organizationList: [],
      },
    }),
  );
});

async function selectHistoryFilter({
  page,
  name,
}: {
  page: Page;
  name: string;
}) {
  await page
    .getByRole("combobox", { name: messages.collection_filter })
    .click();
  await page.getByRole("option", { name, exact: true }).click();
}

test("a confirmed real account never inherits Jamie’s preview memberships or pending invitation", async ({
  page,
}) => {
  let realAccount = false;
  await page.route(statusPath, (route) =>
    route.fulfill({
      json: {
        loggedInStatus: realAccount
          ? {
              ...signedIn,
              credentials: {
                ...signedIn.credentials,
                phone: { countryCallingCode: "1", lastTwoDigits: 3 },
              },
            }
          : unknown,
      },
    }),
  );
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({ json: { mode: "disabled" } }),
  );
  await page.goto("/organizations");
  await signInAsJamie(page);
  await page.getByRole("tab", { name: messages.org_invitations_tab }).click();
  await page.getByRole("link", { name: messages.org_review }).click();
  await expect(page.getByText("jamie@example.org")).toBeVisible();
  realAccount = true;
  await page.reload();
  const personalMenu = page.getByRole("button", {
    name: app_account_menu_for({ name: "town_reader" }),
  });
  await expect(personalMenu).toBeVisible();
  await personalMenu.click();
  await page.getByRole("menuitem", { name: /town_reader/ }).click();
  const details = page.getByRole("dialog");
  await expect(details.getByText("+1 ******03", { exact: true })).toBeVisible();
  await expect(
    details.getByText("person@example.org", { exact: true }),
  ).toBeVisible();
  await expect(details.getByText("town_reader", { exact: true })).toBeVisible();
  await expect(
    details.getByRole("link", { name: messages.settings_add_phone }),
  ).toHaveCount(0);
  await page.goBack();
  await expect(
    page.getByText(messages.org_invitation_unavailable),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.org_accept }),
  ).toHaveCount(0);
  await personalMenu.click();
  await page
    .getByRole("menuitem", { name: messages.app_account_organizations })
    .click();
  await expect(page).toHaveURL("/organizations");
  await expect(page.getByText(messages.org_unavailable)).toBeVisible();
  await expect(
    page.getByRole("tab", { name: messages.org_memberships }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("main").getByText("Civic Tomorrow Collective"),
  ).toHaveCount(0);
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", {
      name: messages.project_mock_default_project,
    })
    .click();
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  const projectSettings = page.getByRole("dialog", {
    name: messages.project_detail_settings,
    exact: true,
  });
  await expect(
    projectSettings.getByRole("heading", {
      name: messages.project_create_owner_heading,
    }),
  ).toBeVisible();
  await expect(
    projectSettings.getByRole("link", { name: messages.org_mine }),
  ).toHaveCount(0);
  await expect(
    projectSettings.locator('a[href*="/organizations/"]'),
  ).toHaveCount(0);
  await page.goto("/organizations/civic-tomorrow/members");
  await expect(page.getByText(messages.org_unavailable)).toBeVisible();
  await expect(page.getByText("jamie@example.org")).toHaveCount(0);
  realAccount = false;
  await page.reload();
  await expect(
    page.getByRole("heading", { name: messages.auth_login_required }),
  ).toBeVisible();
});

test("another tab's new preview login cannot reuse a retired offline confirmation", async ({
  page,
  context,
}) => {
  await page.route(statusPath, (route) =>
    route.fulfill({ status: 503, headers: { "Retry-After": "90" } }),
  );
  await page.goto("/projects");
  await signInAsJamie(page);
  const other = await context.newPage();
  await other.route(statusPath, (route) =>
    route.fulfill({ json: { loggedInStatus: unknown } }),
  );
  await other.goto("/projects");
  await other
    .getByRole("button", { name: app_account_menu_for({ name: "jamie" }) })
    .click();
  await other
    .getByRole("menuitem", { name: messages.app_account_logout })
    .click();
  const login = page.getByRole("button", {
    name: messages.app_account_login,
    exact: true,
  });
  await expect(login).toBeEnabled();
  await signInAsJamie(other);
  await expect(
    other.getByRole("button", {
      name: app_account_menu_for({ name: "jamie" }),
    }),
  ).toBeVisible();
  await login.click();
  await expect(
    page.getByRole("button", { name: messages.auth_preview_jamie }),
  ).toBeVisible();
});

test("a known guest cannot access private account details or spoken languages", async ({
  page,
}) => {
  await page.route(statusPath, (route) =>
    route.fulfill({
      json: {
        loggedInStatus: {
          ...unknown,
          isKnown: true,
          userId: signedIn.userId,
        },
      },
    }),
  );
  const privateReads: string[] = [];
  await page.route("**/api/v1/user/**", (route) => {
    privateReads.push(route.request().url());
    return route.fulfill({ status: 403 });
  });
  await page.goto("/projects?settings=account&accountAction=username");
  await expect(
    page.getByRole("heading", { name: messages.auth_login_required }),
  ).toBeVisible();
  await page.goto("/projects");
  await expect(
    page.getByRole("button", { name: messages.app_account_login, exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: messages.app_account_settings, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("combobox", { name: messages.settings_display_language }),
  ).toBeVisible();
  await expect(
    dialog.getByText(messages.settings_spoken_languages),
  ).toHaveCount(0);
  await expect(dialog.getByText(messages.settings_account_details)).toHaveCount(
    0,
  );
  expect(privateReads).toEqual([]);
});

test("anonymous mock History starts with visits and marks only a submitted response as participation", async ({
  page,
}) => {
  await page.route(statusPath, (route) =>
    route.fulfill({ json: { loggedInStatus: unknown } }),
  );
  await page.goto("/history");
  const main = page.getByRole("main");
  const activity = "Pinpoint difficult crossings";
  const project = "Safer streets for Riverside";
  const back = page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_history, exact: true });
  for (const { tab, titles, empty } of [
    {
      tab: messages.project_create_conversations,
      titles: [activity, messages.draft_preview_pairwise],
      empty: messages.history_no_activities,
    },
    {
      tab: messages.app_nav_projects,
      titles: [project, messages.project_mock_default_project],
      empty: messages.history_no_projects,
    },
  ]) {
    await main.getByRole("tab", { name: tab }).click();
    await selectHistoryFilter({ page, name: messages.history_visited });
    for (const title of titles) {
      await expect(
        main.getByRole("link", { name: title, exact: true }),
      ).toBeVisible();
    }
    await selectHistoryFilter({ page, name: messages.history_participated });
    await expect(main.getByText(empty)).toBeVisible();
  }
  await selectHistoryFilter({ page, name: messages.history_visited });
  await main
    .getByRole("link", {
      name: messages.project_mock_default_project,
      exact: true,
    })
    .click();
  await expect(
    main.getByRole("heading", {
      name: messages.project_mock_default_project,
      exact: true,
    }),
  ).toBeVisible();
  await back.click();
  await main
    .getByRole("tab", { name: messages.project_create_conversations })
    .click();
  await main.getByRole("link", { name: activity }).click();
  await expect(main.getByRole("heading", { name: activity })).toBeVisible();
  await main
    .getByRole("textbox", { name: /Your suggestion/ })
    .fill("Improve the school crossing.");
  await main
    .getByRole("button", { name: messages.participant_gather_submit })
    .click();
  await expect(
    page.getByText(messages.participant_gather_submitted),
  ).toBeVisible();
  await back.click();
  await selectHistoryFilter({ page, name: messages.history_participated });
  await expect(main.getByRole("link", { name: activity })).toBeVisible();
  await main.getByRole("tab", { name: messages.app_nav_projects }).click();
  await expect(main.getByRole("link", { name: project })).toBeVisible();
  await expect(
    main.getByRole("link", { name: messages.project_mock_default_project }),
  ).toHaveCount(0);
});

test("mounted History follows other tabs and drops an expired visit without navigation", async ({
  page,
  context,
}) => {
  await context.route(statusPath, (route) =>
    route.fulfill({ json: { loggedInStatus: signedIn } }),
  );
  await page.clock.install();
  await page.goto("/history");
  const empty = page.getByText(messages.history_no_activities);
  const visited = page.getByRole("link", {
    name: /Where do we agree on a greener neighbourhood/,
  });
  await page
    .getByRole("searchbox", { name: messages.history_search })
    .fill("Where do we agree");
  await expect(empty).toBeVisible();
  const writer = await context.newPage();
  // Use the same origin, without mounting a second workspace that could
  // prune the test entry independently of the mounted History view.
  await writer.goto("/robots.txt");
  const key = `agora:participation-history:v1:${signedIn.userId}`;
  const visit = {
    projectSlug: "riverside-demo",
    conversationId: "dd21a9aa-edba-42ff-8701-000000000001",
    participated: false,
    visitedAt: await page.evaluate(() => Date.now()),
  };
  await writer.evaluate(
    ({ key, visit }) => {
      localStorage.setItem(key, JSON.stringify([visit]));
    },
    { key, visit },
  );
  await expect(visited).toBeVisible();
  await writer.evaluate(() => {
    localStorage.clear();
  });
  await expect(empty).toBeVisible();
  await writer.evaluate(
    ({ key, visit }) => {
      localStorage.setItem(key, JSON.stringify([visit]));
    },
    {
      key,
      visit: {
        ...visit,
        visitedAt: visit.visitedAt - 30 * 86_400_000 + 60_000,
      },
    },
  );
  await expect(visited).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(empty).toBeVisible();
  expect(await writer.evaluate((key) => localStorage.getItem(key), key)).toBe(
    "[]",
  );
});

test("local History survives reload for its account but not an account switch", async ({
  page,
}) => {
  const secondId = "858c19ba-e150-48cc-8f07-55a4f23d4a0a";
  let userId = signedIn.userId;
  await page.route(statusPath, (route) =>
    route.fulfill({ json: { loggedInStatus: { ...signedIn, userId } } }),
  );
  const title = "Pinpoint difficult crossings";
  await page.goto("/history");
  const back = page.getByRole("banner").getByRole("link", {
    name: messages.app_nav_history,
    exact: true,
  });
  await selectHistoryFilter({ page, name: messages.history_participated });
  const visited = page.getByRole("link", { name: title, exact: true });
  await expect(visited).toBeVisible();
  const key = `agora:participation-history:v1:${userId}`;
  expect(
    await page.evaluate((key) => localStorage.getItem(key), key),
  ).toBeNull();
  await visited.click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await back.click();
  await selectHistoryFilter({ page, name: messages.history_visited });
  await expect(visited).toBeVisible();
  await page.reload();
  await selectHistoryFilter({ page, name: messages.history_visited });
  await expect(visited).toBeVisible();
  const saved = await page.evaluate((key) => localStorage.getItem(key), key);
  expect(JSON.parse(saved ?? "[]")).toEqual([
    {
      projectSlug: "safer-streets",
      conversationId: "bdc68941-c2a7-45bd-a4f8-000000000001",
      visitedAt: expect.any(Number),
      participated: false,
    },
  ]);
  userId = secondId;
  await page.reload();
  await selectHistoryFilter({ page, name: messages.history_visited });
  await expect(
    page.getByRole("link", {
      name: messages.draft_preview_pairwise,
      exact: true,
    }),
  ).toBeVisible();
  await expect(visited).toHaveCount(0);
  await selectHistoryFilter({ page, name: messages.history_participated });
  await expect(visited).toBeVisible();
});

test("visitor session recovery preserves unsaved text and the previously saved draft", async ({
  page,
}) => {
  let reachable = true;
  await page.route(statusPath, (route) =>
    reachable
      ? route.fulfill({ json: { loggedInStatus: unknown } })
      : route.fulfill({ status: 503, headers: { "Retry-After": "90" } }),
  );
  await page.goto("/projects");
  const project = page.getByRole("main").getByRole("link", {
    name: messages.project_mock_default_project,
    exact: true,
  });
  const href = await project.getAttribute("href");
  if (!href?.startsWith("/project/")) throw new Error("Missing project link");
  await page.goto(href.replace("/project/", "/participate/"));
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();

  const add = page.getByRole("button", {
    name: messages.participant_statement_add,
    exact: true,
  });
  const editor = page.getByRole("textbox");
  const save = page.getByRole("button", {
    name: messages.participant_statement_draft_save,
  });
  const original = "Extend the riverside path.";
  await add.click();
  await editor.fill(original);
  await page.keyboard.press("Escape");
  await save.click();
  await expect(editor).toBeHidden();

  reachable = false;
  await page.reload();
  await expect(add).toBeEnabled();
  await expect(page.getByText(messages.auth_session_error)).toBeHidden();
  await add.click();
  await expect(editor).toHaveText("");
  await expect(page.getByRole("alert")).toBeHidden();
  const unsaved = "Plant trees along the path.";
  await editor.fill(unsaved);
  await page.keyboard.press("Escape");
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(editor).toHaveText(unsaved);

  reachable = true;
  await page.context().setOffline(true);
  const recovered = page.waitForResponse(
    (response) =>
      response.url().endsWith("/check-login-status") && response.ok(),
  );
  await page.context().setOffline(false);
  await recovered;
  await expect(editor).toHaveText(unsaved);
  await page.keyboard.press("Escape");
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByRole("button", { name: messages.participant_statement_draft_discard })
    .click();
  await add.click();
  await expect(editor).toHaveText(original);
});

for (const status of [unknown, signedIn]) {
  test(`one Log in click after an outage ${status.isLoggedIn ? "restores the account without a dialog" : "opens the email dialog"}`, async ({
    page,
  }) => {
    let reachable = false;
    const release = Promise.withResolvers<boolean>();
    let recoveredReads = 0;
    await page.route(statusPath, async (route) => {
      if (!reachable) {
        // No automatic retry on a long Retry-After.
        await route.fulfill({ status: 503, headers: { "Retry-After": "90" } });
        return;
      }
      recoveredReads++;
      await release.promise;
      await route.fulfill({ json: { loggedInStatus: status } });
    });
    const failed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/check-login-status") &&
        response.status() === 503,
    );
    await page.goto("/projects");
    await failed;
    const sidebar = page.getByRole("complementary", {
      name: messages.app_nav_workspace,
    });
    const login = sidebar.getByRole("button", {
      name: messages.app_account_login,
      exact: true,
    });
    const dialog = page.getByRole("dialog");
    await expect(login).toBeEnabled();
    await expect(
      sidebar.getByRole("button", { name: messages.auth_retry }),
    ).toHaveCount(0);
    if (!status.isLoggedIn) {
      await login.click();
      await expect(
        page.getByText(messages.auth_login_unreachable),
      ).toBeVisible();
      // This is the mock-enabled dev shell. The offline preview is optional;
      // dismissing it must leave the real sign-in flow unchanged.
      await expect(
        dialog.getByRole("button", { name: messages.auth_preview_jamie }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(login).toBeEnabled();
    }
    reachable = true;
    try {
      await login.press("Enter");
      await expect.poll(() => recoveredReads).toBe(1);
      await expect(login).toHaveAttribute("aria-busy", "true");
      await expect(dialog).toHaveCount(0);
    } finally {
      release.resolve(true);
    }
    if (status.isLoggedIn) {
      await expect(
        sidebar.getByRole("button", {
          name: app_account_menu_for({ name: "town_reader" }),
          exact: true,
        }),
      ).toBeFocused();
      await expect(
        page.getByText(messages.auth_already_signed_in),
      ).toBeVisible();
      await expect(dialog).toHaveCount(0);
    } else {
      await expect(
        dialog.getByRole("textbox", { name: messages.auth_email }),
      ).toBeFocused();
    }
    expect(recoveredReads).toBe(1);
  });
}

test("an active session found during the retired-device check closes sign-in without an OTP or reload", async ({
  page,
}) => {
  let isLoggedIn = false;
  let submissions = 0;
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documents.push(request.url());
  });
  await page.route(statusPath, (route) =>
    route.fulfill({
      json: { loggedInStatus: { ...signedIn, isLoggedIn } },
    }),
  );
  await page.route("**/api/v1/auth/email/authenticate", (route) => {
    submissions++;
    return route.fulfill({ status: 400 });
  });
  await page.goto("/projects");
  const sidebar = page.getByRole("complementary", {
    name: messages.app_nav_workspace,
  });
  await sidebar
    .getByRole("button", { name: messages.app_account_login, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("textbox", { name: messages.auth_email })
    .fill("next@example.org");
  documents.length = 0;
  isLoggedIn = true;
  await dialog
    .getByRole("button", { name: messages.auth_continue, exact: true })
    .click();
  await expect(
    sidebar.getByRole("button", {
      name: app_account_menu_for({ name: "town_reader" }),
      exact: true,
    }),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(submissions).toBe(0);
  expect(documents).toEqual([]);
});

test("a background session outage keeps the last confirmed account and the current page", async ({
  page,
  context,
}) => {
  await page.clock.install();
  let reachable = true;
  await page.route(statusPath, (route) =>
    route.fulfill(
      reachable
        ? { json: { loggedInStatus: signedIn } }
        : { status: 503, headers: { "Retry-After": "90" } },
    ),
  );
  await page.goto("/ja/projects");
  const sidebar = page.getByRole("complementary", {
    name: ja.app_nav_workspace,
  });
  const account = sidebar.getByRole("button", {
    name: app_account_menu_for({ name: "town_reader" }, { locale: "ja" }),
    exact: true,
  });
  await expect(account).toBeVisible();
  reachable = false;
  await page.clock.fastForward(31_000);
  await context.setOffline(true);
  const failed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/check-login-status") &&
      response.status() === 503,
  );
  await context.setOffline(false);
  await failed;
  await expect(account).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name: ja.auth_retry }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: ja.project_create_projects_heading,
    }),
  ).toBeVisible();
});

for (const httpStatus of [401, 403]) {
  test(`a signed request returning ${String(httpStatus)} is not replayed`, async ({
    page,
  }) => {
    let reads = 0;
    let writes = 0;
    await page.route(statusPath, (route) => {
      reads++;
      return route.fulfill({
        json: { loggedInStatus: writes ? signedIn : unknown },
      });
    });
    await page.route("**/api/v1/auth/email/authenticate", (route) => {
      writes++;
      return route.fulfill({ status: httpStatus });
    });
    await page.goto("/projects");
    const sidebar = page.getByRole("complementary", {
      name: messages.app_nav_workspace,
    });
    await sidebar
      .getByRole("button", { name: messages.app_account_login, exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("textbox", { name: messages.auth_email })
      .fill("person@example.org");
    const initialReads = reads;
    await dialog
      .getByRole("button", { name: messages.auth_continue, exact: true })
      .click();
    if (httpStatus === 401) {
      await expect(
        sidebar.getByRole("button", {
          name: app_account_menu_for({ name: "town_reader" }),
          exact: true,
        }),
      ).toBeVisible();
      await expect(dialog).toHaveCount(0);
      expect(reads).toBe(initialReads + 1);
    } else {
      await expect(dialog.getByRole("alert")).toBeVisible();
      expect(reads).toBe(initialReads);
    }
    expect(writes).toBe(1);
  });
}
