import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import { parse } from "@ucans/ucans";

test("a retired device can sign in again, recover a lost verification response and save its username", async ({
  page,
}) => {
  const email = "participant@example.org";
  let retired: string | undefined;
  let active: string | undefined;
  let sessionUnavailable = false;
  let verifications = 0;
  const saved: unknown[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const header = await request.headerValue("authorization");
    if (!header?.startsWith("Bearer ")) {
      await route.fulfill({ status: 401 });
      return;
    }
    const { iss } = parse(header.slice(7)).payload;
    switch (new URL(request.url()).pathname) {
      case "/api/v1/auth/check-login-status": {
        if (sessionUnavailable) {
          await route.fulfill({ status: 503 });
          break;
        }
        retired ??= iss;
        const isLoggedIn = iss === active;
        const isKnown = isLoggedIn || iss === retired;
        await route.fulfill({
          json: {
            loggedInStatus: {
              isKnown,
              isRegistered: isKnown,
              isLoggedIn,
              ...(isKnown && {
                userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
              }),
              credentials: {
                email: isKnown ? email : null,
                phone: null,
                rarimo: null,
              },
            },
          },
        });
        break;
      }
      case "/api/v1/auth/email/authenticate": {
        expect(iss).not.toBe(retired);
        expect(request.postDataJSON()).toMatchObject({
          email,
          isRequestingNewCode: false,
        });
        await route.fulfill({
          json: {
            success: true,
            codeExpiry: new Date(Date.now() + 300_000).toISOString(),
            nextCodeSoonestTime: new Date(Date.now() + 60_000).toISOString(),
          },
        });
        break;
      }
      case "/api/v1/auth/email/verify-otp": {
        expect(request.postDataJSON()).toMatchObject({ email, code: 1234 });
        active = iss;
        sessionUnavailable = true;
        verifications++;
        await route.abort("connectionreset");
        break;
      }
      case "/api/v1/user/username/update":
        expect(iss).toBe(active);
        saved.push(request.postDataJSON());
        await route.abort("connectionreset");
        break;
      case "/api/v1/account/generate-unused-random-username":
        await route.fulfill({ json: "new_username" });
        break;
      case "/api/v1/user/profile/get":
        await route.fulfill({
          json: {
            activePostCount: 0,
            createdAt: new Date().toISOString(),
            username: saved.length ? "edited_username" : "existing_username",
            isSiteModerator: false,
            isSiteOrgAdmin: false,
            organizationList: [],
          },
        });
        break;
      default:
        await route.fulfill({ status: 404 });
    }
  });

  await page.goto("/home");
  await page
    .getByRole("button", { name: messages.app_account_login, exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: messages.auth_email }).fill(email);
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await dialog
    .getByRole("textbox", { name: messages.auth_code_label })
    .fill("001234");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  const checkAgain = dialog.getByRole("button", {
    name: messages.auth_retry,
  });
  await expect(checkAgain).toBeVisible();
  sessionUnavailable = false;
  await checkAgain.click();
  await expect(dialog).toHaveAccessibleName(messages.auth_username_title);
  const suggest = dialog.getByRole("button", { name: messages.auth_suggest });
  await suggest.press("Enter");
  const username = dialog.getByRole("textbox", {
    name: messages.settings_username,
  });
  await expect(username).toHaveValue("new_username");
  await expect(suggest).toBeFocused();
  await expect(dialog.getByRole("status")).toContainText("new_username");
  await username.fill("edited_username");
  await expect(dialog.getByRole("status")).toBeEmpty();
  await dialog.getByRole("button", { name: messages.auth_confirm }).click();
  await expect.poll(() => saved).toEqual([{ username: "edited_username" }]);
  await expect(dialog).not.toBeVisible();
  expect(verifications).toBe(1);
});

test("a failed sign-in preflight keeps the existing device key", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const issuers = new Set<string>();
  let failStatus = false;
  let requestsForCode = 0;
  await page.route("**/api/v1/auth/check-login-status", async (route) => {
    const header = await route.request().headerValue("authorization");
    if (!header?.startsWith("Bearer ")) throw new Error("Unsigned read");
    issuers.add(parse(header.slice(7)).payload.iss);
    if (failStatus) {
      await route.fulfill({ status: 503 });
      return;
    }
    await route.fulfill({
      json: {
        loggedInStatus: {
          isKnown: true,
          isRegistered: true,
          isLoggedIn: false,
          userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
          credentials: {
            email: "previous@example.org",
            phone: null,
            rarimo: null,
          },
        },
      },
    });
  });
  await page.route("**/api/v1/auth/email/authenticate", async (route) => {
    requestsForCode++;
    await route.fulfill({ status: 400 });
  });
  await page.goto("/projects");
  const headerLogin = page
    .getByRole("banner")
    .getByRole("button", { name: messages.app_account_login, exact: true });
  await expect(headerLogin).toBeEnabled();
  const navigation = page.getByRole("button", {
    name: messages.nav_open_menu,
    exact: true,
  });
  await navigation.click();
  const drawer = page.getByRole("dialog", { name: messages.app_nav_workspace });
  const login = drawer.getByRole("button", {
    name: messages.app_account_login,
    exact: true,
  });
  await login.click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("textbox", { name: messages.auth_email })
    .fill("next@example.org");
  failStatus = true;
  const check = page.waitForResponse("**/api/v1/auth/check-login-status");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  expect((await check).status()).toBe(503);
  await expect(dialog.getByRole("alert")).toBeVisible();
  failStatus = false;
  await page.reload();
  await expect(headerLogin).toBeEnabled();
  await navigation.click();
  await expect(login).toBeEnabled();
  expect(issuers.size).toBe(1);
  expect(requestsForCode).toBe(0);
});
