import { expect, test } from "@playwright/test";

import type {
  PostApiV1AbuseReportMineResponse,
  PostApiV1AuthSessionResponse,
  PostApiV1ProjectManagementListResponse,
  PostApiV1ProjectManagementOverviewResponse,
  PostApiV1ProjectManagementSearchResponse,
} from "#lib/api/generated/types.gen.js";
import { app_account_menu_for } from "#lib/paraglide/messages.js";

import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import ja from "../messages/ja.json" with { type: "json" };
import { provisionExistingDevice } from "./scenarios/existing-device.js";
import {
  mockEmptyProjectList,
  mockSession,
  provisionSignedInDevice,
  signedInSession as signedIn,
} from "./scenarios/workspace-session.js";

const statusPath = "**/api/v1/auth/session";
const unknown = {
  kind: "visitor",
} satisfies PostApiV1AuthSessionResponse;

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

test("Try now opens signup once and Log in preserves the landing language", async ({
  page,
}) => {
  await mockSession({ page, session: unknown });
  await page.goto("/fr/");
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  await main.getByRole("link", { name: fr.landing_try_now }).click();
  await expect(page).toHaveURL("/fr/manage");
  await expect(dialog).toHaveAccessibleName(fr.auth_create_account);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/fr\/?$/);
  await page.goForward();
  await expect(page).toHaveURL("/fr/manage");
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await main
    .getByRole("link", { name: fr.app_account_login, exact: true })
    .click();
  await expect(page).toHaveURL("/fr/manage");
  await expect(dialog).toHaveAccessibleName(fr.app_account_login);
});

test("Open app keeps Projects loading from session discovery through the first read", async ({
  page,
}) => {
  await provisionExistingDevice(page);
  const discovery = Promise.withResolvers<undefined>();
  const projects = Promise.withResolvers<undefined>();
  await page.route(statusPath, async (route) => {
    await discovery.promise;
    await route.fulfill({ json: signedIn });
  });
  await page.route("**/api/v1/project/management/list", async (route) => {
    await projects.promise;
    await route.fulfill({ json: { projects: [] } });
  });
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const main = page.getByRole("main");
  const loading = main.getByText(messages.project_create_loading);
  try {
    await page
      .getByRole("link", { name: messages.landing_try_now })
      .first()
      .press("Enter");
    await expect(page).toHaveURL("/manage");
    await expect(loading).toBeVisible();
    await expect(
      main.getByText(messages.project_list_sign_in_description),
    ).toHaveCount(0);
    const listRequest = page.waitForRequest(
      "**/api/v1/project/management/list",
    );
    discovery.resolve(undefined);
    await listRequest;
    expect(await loading.isVisible()).toBe(true);
  } finally {
    discovery.resolve(undefined);
    projects.resolve(undefined);
  }
  await expect(loading).toHaveCount(0);
  await expect(
    main.getByRole("heading", { name: messages.project_create_empty }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(
    main.getByRole("link", { name: messages.landing_open_app }),
  ).toHaveAttribute("href", "/manage");
  await expect(
    main.getByRole("link", { name: messages.landing_try_now }),
  ).toHaveCount(0);
});

test("planned maintenance clears without replaying the session request or reloading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await provisionExistingDevice(page);
  await page.clock.install();
  let attempts = 0;
  let checks = 0;
  await page.route(statusPath, (route) => {
    attempts++;
    return route.fulfill({
      status: 503,
      headers: {
        "X-Agora-Maintenance": "on",
        "Retry-After": "30",
        "Access-Control-Expose-Headers": "X-Agora-Maintenance, Retry-After",
      },
    });
  });
  await page.route("**/api/maintenance", (route) => {
    checks++;
    if (checks === 1) return route.abort();
    return route.fulfill({
      status: 204,
      headers: {
        "X-Agora-Maintenance": "off",
        "Access-Control-Expose-Headers": "X-Agora-Maintenance",
      },
    });
  });
  await page.goto("/manage");
  const toast = page.getByText(messages.planned_maintenance);
  await expect(toast).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect.poll(() => checks).toBe(1);
  await expect(toast).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(toast).toHaveCount(0);
  expect(checks).toBe(2);
  expect(attempts).toBe(1);
});

test("Create a project opens sign-in over Projects and Escape restores focus", async ({
  page,
}) => {
  await mockSession({ page, session: unknown });
  await page.goto("/manage");
  const projects = page.getByRole("heading", {
    name: messages.project_create_projects_heading,
  });
  const main = page.getByRole("main");
  const opener = main.getByRole("button", {
    name: messages.project_list_create,
  });
  await expect(opener).toBeEnabled();
  await expect(main.getByText(messages.org_mine)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await opener.press("Enter");
  const dialog = page.getByRole("dialog", { name: messages.app_account_login });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL("/manage");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page).toHaveURL("/manage");
  await expect(projects).toBeVisible();
  await expect(opener).toBeFocused();
});

test("a private project bookmark keeps its heading, navigation and address through the sign-in check", async ({
  page,
}) => {
  const url = "/manage/project/HomePro";
  const { promise, resolve } = Promise.withResolvers<boolean>();
  let unavailable = true;
  await provisionExistingDevice(page);
  await page.route(statusPath, async (route) => {
    await promise;
    await route.fulfill(
      unavailable
        ? { status: 503, headers: { "Retry-After": "90" } }
        : { json: unknown },
    );
  });
  const privateReads: string[] = [];
  await page.route("**/api/v1/project/management/**", (route) => {
    privateReads.push(route.request().url());
    return route.fulfill({ status: 403 });
  });
  const main = page.getByRole("main");
  try {
    await page.goto(url);
    await expect(
      main.getByRole("heading", {
        name: messages.collection_project,
        exact: true,
      }),
    ).toBeVisible();
    await expect(main.getByRole("link")).toHaveCount(0);
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", { name: messages.app_nav_projects }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    resolve(true);
  }
  const retry = main.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await expect(page.getByText(messages.planned_maintenance)).toHaveCount(0);
  unavailable = false;
  await retry.click();
  const login = main.getByRole("button", {
    name: messages.app_account_login,
    exact: true,
  });
  await expect(login).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await login.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(login).toBeFocused();
  await expect(page).toHaveURL(url);
  expect(privateReads).toEqual([]);
});

test("Back restores the project opener while activity search is still pending", async ({
  page,
}) => {
  const project = {
    projectSlugId: "tR4eeOT",
    title: "Budget consultation",
    directoryVisibility: "unlisted",
    managingOrganizationNames: ["Town council"],
    access: "managing",
    managementOrganizationSlugIds: ["testOrg"],
    conversationCount: 0,
  } satisfies PostApiV1ProjectManagementListResponse["projects"][number];
  await mockSession({ page, session: signedIn });
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [project],
      } satisfies PostApiV1ProjectManagementListResponse,
    }),
  );
  await page.route("**/api/v1/project/management/search", () => undefined);
  await page.route("**/api/v1/project/management/overview", (route) =>
    route.fulfill({
      json: {
        title: project.title,
        draftCount: 0,
        publishedCount: 0,
        conversations: [],
      } satisfies PostApiV1ProjectManagementOverviewResponse,
    }),
  );
  await page.goto("/manage");
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", {
    name: messages.history_search,
  });
  await search.fill("budget");
  const card = main.getByRole("link", { name: project.title, exact: true });
  await card.press("Enter");
  const href = `/manage/project/${project.projectSlugId}`;
  await expect(page).toHaveURL(href);
  await expect(
    main.getByRole("heading", { name: project.title }),
  ).toBeVisible();
  await page.getByRole("banner").locator('a[href="/manage"]').click();
  await expect(search).toHaveValue("budget");
  await expect(card).toBeFocused();
  await page.goForward();
  await expect(page).toHaveURL(href);
});

test("Your Projects searches across projects and activities and recovers without losing the query", async ({
  page,
}) => {
  await mockSession({ page, session: signedIn });
  const project = {
    projectSlugId: "tR4eeOT",
    title: "School streets",
    directoryVisibility: "unlisted",
    managingOrganizationNames: ["Town council"],
    access: "managing",
    managementOrganizationSlugIds: ["testOrg"],
    conversationCount: 0,
  } satisfies PostApiV1ProjectManagementListResponse["projects"][number];
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          project,
          {
            ...project,
            projectSlugId: "bUdGet7",
            title: "Bike routes",
          },
        ],
      } satisfies PostApiV1ProjectManagementListResponse,
    }),
  );
  let reads = 0;
  const pending = Promise.withResolvers<boolean>();
  await page.route("**/api/v1/project/management/search", async (route) => {
    reads++;
    await pending.promise;
    if (reads <= 2) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        conversations: [
          {
            projectSlugId: project.projectSlugId,
            conversationSlugId: "bIkEs01",
            title: "Bike parking",
            status: "published",
          },
        ],
      } satisfies PostApiV1ProjectManagementSearchResponse,
    });
  });
  await page.goto("/manage");
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", { name: messages.history_search });
  await expect(search).toBeVisible();
  expect(reads).toBe(0);
  const tabs = main.getByRole("tablist");
  await expect(tabs).toHaveCount(0);
  await search.fill("bike");
  const projectLink = main.getByRole("link", { name: "Bike routes" });
  try {
    await expect(tabs).toBeVisible();
    await expect(projectLink).toBeVisible();
    await expect.poll(() => reads).toBe(1);
  } finally {
    pending.resolve(true);
  }
  const retry = main.getByRole("button", {
    name: messages.project_create_retry,
  });
  await expect(retry).toHaveAccessibleDescription(
    messages.project_activity_search_failed,
  );
  await expect(projectLink).toBeVisible();
  await retry.click();
  const activity = main.getByRole("link", { name: "Bike parking" });
  await expect(activity).toHaveAttribute("href", "/manage/activity/bIkEs01");
  await expect(activity).toContainText(project.title);
  await tabs
    .getByRole("tab", { name: messages.project_create_conversations })
    .click();
  await expect(projectLink).toHaveCount(0);
  await expect(search).toHaveValue("bike");
  await search.fill("parking");
  await expect(activity).toBeVisible();
  expect(reads).toBe(3);
  await search.clear();
  await expect(tabs).toHaveCount(0);
  await expect(main.getByRole("link", { name: project.title })).toBeVisible();
  await search.fill("bike");
  await expect(projectLink).toBeVisible();
  await expect(activity).toBeVisible();
});

test("stalled project reads stop and offer Retry while the account stays available", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await page.clock.install();
  let reads = 0;
  await page.route("**/api/v1/project/management/list", async (route) => {
    if (++reads <= 2) return;
    await route.fulfill({ json: { projects: [] } });
  });
  await page.goto("/manage");
  const account = page.getByRole("button", {
    name: app_account_menu_for({ name: "town_reader" }),
  });
  await expect(account).toBeVisible();
  const main = page.getByRole("main");
  for (const attempt of [1, 2]) {
    await expect.poll(() => reads).toBe(attempt);
    await expect(main.getByText(messages.project_create_loading)).toBeVisible();
    await page.clock.fastForward(10_000);
  }
  const retry = main.getByRole("button", {
    name: messages.project_create_retry,
  });
  await expect(retry).toBeEnabled();
  await expect(account).toBeVisible();
  await retry.press("Enter");
  await expect(main.getByText(messages.project_create_empty)).toBeVisible();
  expect(reads).toBe(3);
});

test("retrying the first project read keeps keyboard focus and blocks repeat activation", async ({
  page,
}) => {
  await mockSession({ page, session: signedIn });
  const reply = Promise.withResolvers<undefined>();
  let reads = 0;
  await page.route("**/api/v1/project/management/list", async (route) => {
    if (++reads <= 2) {
      await route.fulfill({ status: 503 });
      return;
    }
    await reply.promise;
    await route.fulfill({ json: { projects: [] } });
  });
  const main = page.getByRole("main");
  const retry = main.getByRole("button", {
    name: messages.project_create_retry,
  });
  try {
    await page.goto("/manage");
    await expect(retry).toBeEnabled();
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-busy", "true");
    await expect(retry).toBeFocused();
    await expect(retry).toBeDisabled();
    await expect(main.getByText(messages.project_create_loading)).toHaveCount(
      0,
    );
    await page.keyboard.press("Enter");
  } finally {
    reply.resolve(undefined);
  }
  await expect(main.getByText(messages.project_create_empty)).toBeVisible();
  expect(reads).toBe(3);
});

test("a failed project access check on Back offers Retry after a previous denial", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  const navigation = "**/api/v1/project/management/navigation";
  await page.route(navigation, (route) => route.fulfill({ status: 404 }));
  await page.goto("/manage/project/tR4eeOT");
  const main = page.getByRole("main");
  const unavailable = main.getByRole("heading", {
    name: messages.management_unavailable_title,
  });
  await expect(unavailable).toBeVisible();
  await main
    .getByRole("link", { name: messages.management_go_to_projects })
    .click();
  await expect(page).toHaveURL("/manage");
  await page.route(navigation, (route) => route.fulfill({ status: 503 }), {
    times: 2,
  });
  await page.goBack();
  const retry = main.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await expect(unavailable).toHaveCount(0);
  await retry.press("Enter");
  await expect(unavailable).toBeVisible();
  await expect(retry).toHaveCount(0);
});

test("losing access to the only cached project does not confirm an empty list", async ({
  page,
}) => {
  const project = {
    projectSlugId: "tR4eeOT",
    title: "Budget consultation",
    directoryVisibility: "unlisted",
    managingOrganizationNames: [],
    access: "managing",
    managementOrganizationSlugIds: ["testOrg"],
    conversationCount: 0,
  } satisfies PostApiV1ProjectManagementListResponse["projects"][number];
  const refresh = Promise.withResolvers<undefined>();
  const reply = Promise.withResolvers<undefined>();
  let listState: "available" | "uncertain" | "empty" = "available";
  await mockSession({ page, session: signedIn });
  await page.route("**/api/v1/project/management/list", async (route) => {
    if (listState === "uncertain") {
      refresh.resolve(undefined);
      await reply.promise;
      await route.fulfill({ status: 503, headers: { "Retry-After": "30" } });
      return;
    }
    await route.fulfill({
      json: { projects: listState === "available" ? [project] : [] },
    });
  });
  await page.route("**/api/v1/project/management/overview", async (route) => {
    listState = "uncertain";
    await route.fulfill({ status: 404 });
  });
  try {
    await page.goto("/manage");
    const main = page.getByRole("main");
    await main.getByRole("link", { name: project.title, exact: true }).click();
    await expect(
      main.getByRole("heading", {
        name: messages.management_unavailable_title,
      }),
    ).toBeVisible();
    await refresh.promise;
    await page.goBack();
    await expect(main.getByText(messages.project_create_loading)).toBeVisible();
    await expect(main.getByText(messages.project_create_empty)).toHaveCount(0);
    reply.resolve(undefined);
    const retry = main.getByRole("button", {
      name: messages.project_create_retry,
    });
    await expect(retry).toBeEnabled();
    await expect(main.getByText(messages.project_create_empty)).toHaveCount(0);
    listState = "empty";
    await retry.click();
    await expect(main.getByText(messages.project_create_empty)).toBeVisible();
  } finally {
    reply.resolve(undefined);
  }
});

test("account settings retry failed reads together and keep focus after partial recovery", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockEmptyProjectList(page);
  await provisionSignedInDevice(page);
  const release = Promise.withResolvers<undefined>();
  let usernameRetries = 0;
  let contactRetries = 0;
  let retrying = false;
  await page.route("**/api/v1/user/profile/get", async (route) => {
    if (!retrying) return route.fulfill({ status: 503 });
    usernameRetries++;
    await release.promise;
    await route.fallback();
  });
  await page.route("**/api/v1/auth/check-login-status", async (route) => {
    if (retrying) {
      contactRetries++;
      await release.promise;
    }
    await route.fulfill({ status: 400 });
  });
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.goto("/manage?settings=account");
  const dialog = page.getByRole("dialog");
  const retry = dialog.getByRole("button", { name: messages.auth_retry });
  try {
    await expect(retry).toHaveAccessibleDescription(
      messages.account_details_load_failed,
    );
    retrying = true;
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-busy", "true");
    await expect(retry).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => [usernameRetries, contactRetries]).toEqual([1, 1]);
  } finally {
    release.resolve(undefined);
  }
  await expect(dialog.getByText("town_reader")).toBeVisible();
  await expect(retry).toHaveAccessibleDescription(
    messages.account_contacts_load_failed,
  );
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect.poll(() => contactRetries).toBe(2);
  expect(usernameRetries).toBe(1);
});

test("account details recover on reconnect without closing settings", async ({
  page,
  context,
}) => {
  await mockEmptyProjectList(page);
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({
      json: {
        mode: "disabled",
        countryPolicy: {
          authenticationCountries: [],
          registrationCountries: [],
        },
      },
    }),
  );
  let available = false;
  await page.route("**/api/v1/auth/check-login-status", (route) => {
    if (!available) return route.abort();
    return route.fulfill({
      json: {
        loggedInStatus: {
          isRegistered: true,
          isLoggedIn: true,
          isKnown: true,
          userId: signedIn.userId,
          credentials: {
            email: "reader@example.org",
            phone: null,
            rarimo: null,
          },
        },
      },
    });
  });
  await page.goto("/manage?settings=account");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: messages.auth_retry }),
  ).toBeVisible();
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  available = true;
  await context.setOffline(false);
  await expect(dialog.getByText("reader@example.org")).toBeVisible();
  await expect(dialog.getByText("town_reader")).toBeVisible();
});

test("Forward after editing a credential never advertises the old code step", async ({
  page,
}) => {
  await mockEmptyProjectList(page);
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/auth/check-login-status", (route) =>
    route.fulfill({
      json: {
        loggedInStatus: {
          isRegistered: true,
          isLoggedIn: true,
          isKnown: true,
          userId: signedIn.userId,
          credentials: {
            email: null,
            rarimo: null,
            phone: { countryCallingCode: "1", lastTwoDigits: 3 },
          },
        },
      },
    }),
  );
  await page.route("**/api/v1/account/email/request-code", (route) =>
    route.fulfill({
      json: {
        success: true,
        codeExpiry: new Date(Date.now() + 300_000).toISOString(),
        nextCodeSoonestTime: new Date().toISOString(),
      },
    }),
  );
  await page.goto("/manage?settings=account");
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("link", { name: messages.notification_add_email })
    .click();
  const email = dialog.getByRole("textbox", { name: messages.auth_email });
  await email.fill("first@example.org");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await expect(dialog).toHaveAccessibleName(messages.auth_code_title);
  await page.goBack();
  await expect(email).toHaveValue("first@example.org");
  await page.goForward();
  await expect(dialog).toHaveAccessibleName(messages.auth_code_title);
  await dialog.getByTitle(messages.notification_add_email).click();
  await email.fill("second@example.org");
  await page.goForward();
  await expect(email).toHaveValue("second@example.org");
  await expect(dialog).toHaveAccessibleName(messages.notification_add_email);
  await dialog.getByTitle(messages.settings_account_details).click();
  await expect(
    dialog.getByRole("link", { name: messages.notification_add_email }),
  ).toBeVisible();
});

test("invitation sign-in keeps contact details private until requested", async ({
  page,
}) => {
  let realAccount = false;
  let contactReads = 0;
  await mockEmptyProjectList(page);
  await page.route(statusPath, (route) =>
    route.fulfill({ json: realAccount ? signedIn : unknown }),
  );
  await page.route("**/api/v1/auth/check-login-status", (route) => {
    contactReads++;
    return route.fulfill({
      json: {
        loggedInStatus: {
          isRegistered: true,
          isLoggedIn: true,
          isKnown: true,
          userId: signedIn.userId,
          credentials: {
            email: "person@example.org",
            rarimo: null,
            phone: { countryCallingCode: "1", lastTwoDigits: 3 },
          },
        },
      },
    });
  });
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({ json: { mode: "disabled" } }),
  );
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({ json: { organizations: [] } }),
  );
  await page.route("**/api/v1/organization/members/get", (route) =>
    route.fulfill({ status: 403, json: {} }),
  );
  await page.route("**/api/v1/organization/invitations/review", (route) =>
    route.fulfill({ json: { status: "unavailable" } }),
  );
  await page.goto("/invitations/fixtureInvite123456789");
  await expect(
    page.getByRole("region", { name: messages.auth_login_required }),
  ).toBeVisible();
  realAccount = true;
  await page.reload();
  const personalMenu = page.getByRole("button", {
    name: app_account_menu_for({ name: "town_reader" }),
  });
  await expect(personalMenu).toBeVisible();
  expect(contactReads).toBe(0);
  await personalMenu.click();
  await page.getByRole("menuitem", { name: /town_reader/ }).click();
  const details = page.getByRole("dialog");
  await expect(details.getByText("+1 ******03", { exact: true })).toBeVisible();
  expect(contactReads).toBe(1);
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
  await expect(page.getByText(messages.org_no_memberships)).toBeVisible();
  await expect(
    page.getByRole("tab", { name: messages.org_memberships }),
  ).toHaveCount(0);
  await page.route("**/api/v1/project/management/navigation", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto("/manage/project/tR4eeOT");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: messages.management_unavailable_title }),
  ).toBeVisible();
  await expect(
    main.getByRole("button", { name: messages.project_detail_settings }),
  ).toHaveCount(0);
  await expect(main.locator('a[href*="/organizations/"]')).toHaveCount(0);
  await page.goto("/organizations/civic-tomorrow/members");
  await expect(page.getByText(messages.org_unavailable)).toBeVisible();
  realAccount = false;
  await page.reload();
  await expect(
    page.getByRole("region", { name: messages.auth_login_required }),
  ).toBeVisible();
});

test("My reports shares the Settings dialog and restores the account link on Back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  await page.route("**/api/v1/abuse-report/mine", (route) =>
    route.fulfill({ json: { reports: [] } }),
  );
  await page.goto("/manage?settings=account");
  const dialog = page.getByRole("dialog");
  const reports = dialog.getByRole("link", { name: messages.abuse_history });
  await reports.press("Enter");
  await expect(dialog).toHaveAccessibleName(messages.abuse_history);
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(
    1,
  );
  await expect(dialog.getByText(messages.abuse_no_reports)).toBeVisible();
  await page.goBack();
  await expect(reports).toBeFocused();
  await page.goForward();
  await expect(dialog.getByText(messages.abuse_no_reports)).toBeVisible();
  await dialog.getByTitle(messages.settings_account_details).click();
  await expect(reports).toBeFocused();
});

test("desktop Settings keeps keyboard focus through a report retry and browser Back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1150, height: 450 });
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  const first = {
    reportSlugId: crypto.randomUUID(),
    kind: "organization",
    reason: "spam",
    createdAt: "2026-10-01T00:00:00Z",
    siteStatus: "received",
  } satisfies PostApiV1AbuseReportMineResponse["reports"][number];
  const second = { ...first, reportSlugId: crypto.randomUUID() };
  let unavailable = true;
  await page.route("**/api/v1/abuse-report/mine", (route) => {
    if (!route.request().postData()?.includes(first.reportSlugId)) {
      return route.fulfill({
        json: { reports: [first], next: first.reportSlugId },
      });
    }
    return route.fulfill(
      unavailable ? { status: 503 } : { json: { reports: [second] } },
    );
  });
  await page.goto("/manage");
  await expect(
    page.getByRole("button", {
      name: app_account_menu_for({ name: "town_reader" }),
    }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: messages.app_account_settings, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const reports = dialog.getByRole("link", { name: messages.abuse_history });
  await reports.press("Enter");
  await dialog
    .getByRole("button", { name: messages.abuse_more })
    .press("Enter");
  const retry = dialog.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeFocused();
  await expect(dialog.getByText(first.reportSlugId)).toBeVisible();
  unavailable = false;
  await retry.press("Enter");
  await expect(
    dialog.getByRole("article").filter({ hasText: second.reportSlugId }),
  ).toBeFocused();
  await expect(dialog.getByText(first.reportSlugId)).toBeVisible();
  await page.goBack();
  await expect(reports).toBeFocused();
});

test("a known guest cannot access private account details or spoken languages", async ({
  page,
}) => {
  await mockSession({
    page,
    session: { kind: "guest", userId: signedIn.userId },
  });
  const privateReads: string[] = [];
  await page.route("**/api/v1/user/**", (route) => {
    // The guest menu reads the current device's username.
    if (route.request().url().endsWith("/user/profile/get"))
      return route.fallback();
    privateReads.push(route.request().url());
    return route.fulfill({ status: 403 });
  });
  await page.goto("/history?settings=account&accountAction=username");
  await expect(
    page
      .getByRole("region", { name: messages.auth_login_required })
      .getByRole("button", { name: messages.app_account_link_guest }),
  ).toBeEnabled();
  await page.goto("/history");
  await expect(
    page.getByRole("button", {
      name: app_account_menu_for({ name: "town_reader" }),
    }),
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

test("an account click during guest discovery opens the guest dialog and restores focus", async ({
  page,
}) => {
  await provisionExistingDevice(page);
  const release = Promise.withResolvers<undefined>();
  await page.route(statusPath, async (route) => {
    await release.promise;
    await route.fulfill({ json: { kind: "guest", userId: signedIn.userId } });
  });
  await page.goto("/history");
  const account = page.getByRole("button", {
    name: messages.app_account_menu,
    exact: true,
  });
  try {
    await expect(account).toBeEnabled();
    await account.press("Enter");
    await expect(account).toHaveAttribute("aria-busy", "true");
  } finally {
    release.resolve(undefined);
  }
  const dialog = page.getByRole("dialog", {
    name: messages.app_account_link_guest,
  });
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_email }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", {
      name: app_account_menu_for({ name: "town_reader" }),
    }),
  ).toBeFocused();
});

test("a returning device can retry an unavailable session without leaving Projects", async ({
  page,
}) => {
  await provisionExistingDevice(page);
  const discovery = Promise.withResolvers<undefined>();
  const recovery = Promise.withResolvers<undefined>();
  let reads = 0;
  await page.route(statusPath, async (route) => {
    if (++reads <= 2) {
      await discovery.promise;
      await route.fulfill({ status: 503 });
      return;
    }
    await recovery.promise;
    await route.fulfill({ json: signedIn });
  });
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({ json: { projects: [] } }),
  );
  const main = page.getByRole("main");
  const retry = page.getByRole("button", { name: messages.auth_retry });
  const login = page.getByRole("button", { name: messages.app_account_login });
  try {
    await page.goto("/manage");
    await expect.poll(() => reads).toBe(1);
    await expect(main.getByText(messages.project_create_loading)).toBeVisible();
    await expect(login).toHaveCount(0);
    await expect(
      main.getByText(messages.project_list_sign_in_description),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: messages.app_account_menu, exact: true })
      .press("Enter");
  } finally {
    discovery.resolve(undefined);
  }
  await expect(main.getByText(messages.auth_session_error)).toBeVisible();
  await expect(main).toBeFocused();
  await expect(login).toHaveCount(0);
  await expect(
    main.getByText(messages.project_list_sign_in_description),
  ).toHaveCount(0);
  try {
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-busy", "true");
    await expect(login).toHaveCount(0);
  } finally {
    recovery.resolve(undefined);
  }
  await expect(
    page.getByRole("button", {
      name: app_account_menu_for({ name: "town_reader" }),
    }),
  ).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(main).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL("/manage");
  expect(reads).toBe(3);
});

for (const status of [unknown, signedIn]) {
  test(`one Log in click after an outage ${status.kind === "signed-in" ? "restores the account without a dialog" : "opens the email dialog"}`, async ({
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
      await route.fulfill({ json: status });
    });
    const failed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/auth/session") && response.status() === 503,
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
    if (status.kind === "visitor") {
      await login.click();
      await expect(
        page.getByText(messages.auth_login_unreachable),
      ).toBeVisible();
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
    if (status.kind === "signed-in") {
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
  await provisionExistingDevice(page);
  let submissions = 0;
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documents.push(request.url());
  });
  await page.route(statusPath, (route) =>
    route.fulfill({
      json: isLoggedIn ? signedIn : { kind: "signed-out" },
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
        ? { json: signedIn }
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
  await expect(page.getByText(ja.workspace_offline)).toBeVisible();
  const failed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/session") && response.status() === 503,
  );
  await context.setOffline(false);
  await failed;
  await expect(page.getByText(ja.workspace_offline)).toBeHidden();
  await expect(page.getByText(ja.auth_session_ended)).toBeHidden();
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

test("an expired session explains the change without claiming the user logged out", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await page.goto("/manage");
  await expect(
    page.getByRole("button", {
      name: app_account_menu_for({ name: "town_reader" }),
    }),
  ).toBeVisible();
  await mockSession({ page, session: { kind: "signed-out" } });
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  const notice = page.getByText(messages.auth_session_ended);
  await expect(notice).toBeVisible();
  await expect(page.getByText(messages.auth_logout_done)).toHaveCount(0);
  await page
    .getByRole("button", {
      name: messages.project_workspace_dismiss_notification,
    })
    .click();
  await expect(notice).toBeHidden();
});

test("a restored page keeps private content hidden until the session is confirmed", async ({
  page,
}) => {
  let reachable = true;
  await page.route(statusPath, (route) =>
    route.fulfill(
      reachable
        ? { json: signedIn }
        : { status: 503, headers: { "Retry-After": "90" } },
    ),
  );
  await page.goto("/manage");
  const account = page.getByRole("button", {
    name: app_account_menu_for({ name: "town_reader" }),
  });
  await account.focus();
  reachable = false;
  // Playwright disables the browser's page cache by default.
  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    );
  });
  await expect(account).toBeHidden();
  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  });
  const retry = page.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(account).toBeHidden();
  reachable = true;
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await expect(account).toBeFocused();
});

test("a lost logout reply protects another open tab until a fresh session check", async ({
  page,
  context,
}) => {
  let revoked = false;
  await context.route(statusPath, (route) =>
    route.fulfill(
      revoked
        ? { status: 503, headers: { "Retry-After": "90" } }
        : { json: signedIn },
    ),
  );
  await page.route("**/api/v1/auth/logout", async (route) => {
    revoked = true;
    await route.abort("connectionreset");
  });
  await page.goto("/manage");
  const menu = page.getByRole("button", {
    name: app_account_menu_for({ name: "town_reader" }),
  });
  await expect(menu).toBeVisible();
  const other = await context.newPage();
  await other.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            projectSlugId: "tR4eeOT",
            title: "Private budget",
            directoryVisibility: "unlisted",
            managingOrganizationNames: [],
            access: "managing",
            managementOrganizationSlugIds: ["testOrg"],
            conversationCount: 0,
          },
        ],
      } satisfies PostApiV1ProjectManagementListResponse,
    }),
  );
  await other.goto("/manage");
  const project = other.getByRole("main").getByText("Private budget");
  await expect(project).toBeVisible();
  await menu.click();
  await page
    .getByRole("menuitem", { name: messages.app_account_logout })
    .click();
  await expect(other.getByText(messages.auth_session_error)).toBeVisible();
  await expect(page.getByText(messages.auth_logout_done)).toHaveCount(0);
  await expect(project).toBeHidden();
  await mockSession({ page: other, session: { kind: "signed-out" } });
  await other.getByRole("button", { name: messages.auth_retry }).click();
  await expect(
    other.getByRole("button", {
      name: messages.app_account_login,
      exact: true,
    }),
  ).toBeVisible();
  await expect(project).toBeHidden();
  await expect(other.getByText(messages.auth_logout_done)).toHaveCount(0);
  await expect(other.getByText(messages.auth_session_ended)).toHaveCount(0);
  await mockSession({ page, session: { kind: "signed-out" } });
  await page.getByRole("button", { name: messages.auth_retry }).click();
  await expect(page.getByText(messages.auth_logout_done)).toBeVisible();
  await expect(page.getByText(messages.auth_session_ended)).toHaveCount(0);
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
        json: writes ? signedIn : unknown,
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
