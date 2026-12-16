import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import { provisionExistingDevice } from "./scenarios/existing-device.js";
import {
  expectBearerToken,
  mockSession,
  provisionSignedInDevice,
  signedInSession,
} from "./scenarios/workspace-session.js";

async function openConfirmation(page: Page) {
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/user/delete/review", (route) =>
    route.fulfill({ json: { blockingOrganizations: [] } }),
  );
  await page.goto("/manage?settings=account");
  await page
    .getByRole("button", { name: messages.settings_delete_account })
    .click();
  const confirmation = page.getByRole("dialog", {
    name: messages.account_deletion_confirm_title,
  });
  await confirmation.getByRole("textbox").fill(messages.account_deletion_token);
  return confirmation.getByRole("button", {
    name: messages.settings_delete_account,
  });
}

test("mobile deletion stays in Settings and Forward rechecks eligibility", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openConfirmation(page);
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(
    1,
  );
  await page.goBack();
  const details = page.getByRole("dialog", {
    name: messages.settings_account_details,
  });
  const trigger = details.getByRole("button", {
    name: messages.settings_delete_account,
  });
  await expect(trigger).toBeFocused();

  await page.route("**/api/v1/user/delete/review", (route) =>
    route.fulfill({
      json: {
        blockingOrganizations: [
          { organizationSlugId: "test-organization-slug", name: "Town hall" },
        ],
      },
    }),
  );
  await page.goForward();
  const confirmation = page.getByRole("dialog", {
    name: messages.account_deletion_confirm_title,
  });
  await expect(
    confirmation.getByRole("link", { name: messages.org_members }),
  ).toBeVisible();
  await expect(confirmation.getByRole("textbox")).toHaveCount(0);
  await confirmation
    .getByRole("button", { name: messages.settings_account_details })
    .click();
  await expect(trigger).toBeFocused();
});

test("guest Forward reopens deletion after going back to the Settings index", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await provisionExistingDevice(page);
  await mockSession({
    page,
    session: { kind: "guest", userId: signedInSession.userId },
  });
  await page.route("**/api/v1/user/delete/review", (route) =>
    route.fulfill({ json: { blockingOrganizations: [] } }),
  );
  await page.goto("/history");
  await expect(page.getByRole("tablist")).toBeVisible();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button(messages.nav_open_menu).click();
  await button(messages.app_account_settings).click();
  await button(messages.account_deletion_danger_zone).click();
  await button(messages.settings_delete_account).click();
  const input = page.getByRole("dialog").getByRole("textbox");
  await input.fill(messages.account_deletion_token);
  await page.goBack();
  await expect(button(messages.settings_delete_account)).toBeFocused();
  await page.goBack();
  await expect(button(messages.account_deletion_danger_zone)).toBeFocused();
  await expect(button(messages.settings_delete_account)).toBeHidden();
  await page.goForward();
  await expect(button(messages.settings_delete_account)).toBeVisible();
  await page.goForward();
  await expect(input).toHaveValue("");
});

test("a lost deletion reply protects both tabs before the signed check finishes, and Retry only reads", async ({
  page,
  context,
}) => {
  let writes = 0;
  const waiting = Promise.withResolvers<undefined>();
  let deleted = false;
  await page.route("**/api/v1/user/delete", (route) => {
    writes++;
    return route.abort("connectionreset");
  });
  await page.route("**/api/v1/user/delete/outcome", async (route) => {
    expectBearerToken(route.request());
    await waiting.promise;
    await route.fulfill(
      deleted
        ? { json: { kind: "deleted" } }
        : { status: 503, headers: { "Retry-After": "90" } },
    );
  });
  const submit = await openConfirmation(page);
  const other = await context.newPage();
  await other.route("**/api/v1/auth/session", (route) =>
    route.fulfill(
      writes
        ? { status: 503, headers: { "Retry-After": "90" } }
        : { json: signedInSession },
    ),
  );
  await other.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            projectSlugId: "tR4eeOT",
            title: "Private budget",
            directoryVisibility: "unlisted",
            managingOrganizationNames: [],
            managementOrganizationSlugIds: ["test-organization-slug"],
            access: "managing",
            conversationCount: 0,
          },
        ],
      },
    }),
  );
  await other.goto("/manage");
  const project = other.getByRole("main").getByText("Private budget");
  await expect(project).toBeVisible();
  try {
    await submit.click();
    await expect(other.getByText(messages.auth_session_error)).toBeVisible();
    await expect(project).toBeHidden();
    await expect(submit).toBeHidden();
  } finally {
    waiting.resolve(undefined);
  }
  const retry = page
    .getByRole("dialog", { name: messages.auth_session_error })
    .getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByText(messages.account_deletion_confirm_title),
  ).toBeHidden();
  deleted = true;
  await retry.click();
  await expect(page).toHaveURL("/manage");
  await expect(page.getByText(messages.account_deletion_done)).toBeVisible();
  await expect(page.getByText(messages.auth_logout_done)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: messages.app_account_login, exact: true }),
  ).toBeVisible();
  expect(writes).toBe(1);
});

test("an expired deletion receipt requires a fresh session even after a logout event", async ({
  page,
}) => {
  let writes = 0;
  let expired = false;
  await page.route("**/api/v1/user/delete", (route) => {
    writes++;
    return route.abort("connectionreset");
  });
  await page.route("**/api/v1/user/delete/outcome", (route) => {
    expectBearerToken(route.request());
    return route.fulfill(
      expired
        ? { json: { kind: "unconfirmed" } }
        : { status: 503, headers: { "Retry-After": "90" } },
    );
  });
  const submit = await openConfirmation(page);
  const fresh = Promise.withResolvers<undefined>();
  await page.route("**/api/v1/auth/session", async (route) => {
    await fresh.promise;
    await route.fulfill({ json: { kind: "signed-out" } });
  });
  await submit.click();
  await expect(
    page.getByRole("dialog", { name: messages.auth_session_error }),
  ).toBeVisible();
  expired = true;
  const sessionRead = page.waitForRequest("**/api/v1/auth/session");
  try {
    await page.evaluate(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "agora:device-logout",
          newValue: "confirmed",
        }),
      );
    });
    await sessionRead;
    await expect(
      page.getByText(messages.account_deletion_confirm_title),
    ).toBeHidden();
  } finally {
    fresh.resolve(undefined);
  }
  await expect(
    page.getByRole("region", { name: messages.auth_login_required }),
  ).toBeVisible();
  await expect(page.getByText(messages.account_deletion_done)).toBeHidden();
  expect(writes).toBe(1);
});
