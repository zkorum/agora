import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import {
  expectBearerToken,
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
            projectManagementSlugId: "tR4eeOTjts8T-Yin-MockQ",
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
