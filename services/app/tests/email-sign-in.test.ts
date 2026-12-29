import { expect, test } from "@playwright/test";

import type { PostApiV1ProjectManagementSettingsGetResponse } from "#lib/api/generated/types.gen.js";

import messages from "../messages/en.json" with { type: "json" };
import french from "../messages/fr.json" with { type: "json" };
import { parse } from "@ucans/ucans";
import { z } from "zod";
import { provisionExistingDevice } from "./scenarios/existing-device.js";

for (const transition of [
  "merge",
  "Back during merge",
  "purged receipt",
  "purged receipt on reload",
  "login",
  "different session",
  "failed Escape cancellation",
  "lost Close cancellation",
]) {
  test(`saved guest statements after ${transition}`, async ({ page }) => {
    const guest = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const account = "09c2a7e3-aa70-49fd-bec1-74ab970850b9";
    const current =
      transition === "different session"
        ? "e5364960-2bc0-4103-9c46-50df19002dd4"
        : account;
    const prefix = "agora:participant:statement-draft:user:";
    let verified = false;
    let decisions = 0;
    const navigatingBack = transition === "Back during merge";
    const reload = transition === "purged receipt on reload";
    const purged = transition === "purged receipt" || reload;
    const escape = transition === "failed Escape cancellation";
    const close = transition === "lost Close cancellation";
    const decisionStarted = Promise.withResolvers<boolean>();
    const releaseDecision = Promise.withResolvers<boolean>();
    let attemptId: string | undefined;
    await provisionExistingDevice(page);
    await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404 }));
    await page.route("**/api/v1/auth/session", (route) =>
      route.fulfill({
        json: verified
          ? { kind: "signed-in", userId: current }
          : { kind: "guest", userId: guest },
      }),
    );
    await page.route("**/api/v1/auth/email/authenticate", (route) =>
      route.fulfill({
        json: {
          success: true,
          codeExpiry: new Date(Date.now() + 300_000).toISOString(),
          nextCodeSoonestTime: new Date().toISOString(),
        },
      }),
    );
    await page.route("**/api/v1/auth/signup/verify", (route) => {
      if (transition !== "login") {
        attemptId = z
          .object({ attemptId: z.uuid() })
          .parse(route.request().postDataJSON()).attemptId;
        return route.fulfill({
          json: { success: false, reason: "guest_review", attemptId },
        });
      }
      verified = true;
      return route.fulfill({
        json: {
          success: true,
          userId: account,
          accountMerged: false,
        },
      });
    });
    const review = "a".repeat(64);
    await page.route("**/api/v1/auth/guest/outcome", (route) => {
      expect(route.request().postDataJSON()).toEqual({ attemptId });
      if (purged && verified)
        return route.fulfill({ json: { kind: "unavailable" } });
      if (close && decisions)
        return route.fulfill({ json: { kind: "cancelled" } });
      return route.fulfill({
        json: verified
          ? { kind: "merged", guestUserId: guest, userId: account }
          : {
              kind: "review",
              review,
              counts: [{ category: "votes", transfer: 1, conflict: 1 }],
            },
      });
    });
    await page.route("**/api/v1/auth/guest/decide", async (route) => {
      decisions++;
      decisionStarted.resolve(true);
      if (navigatingBack || escape || close) await releaseDecision.promise;
      if (escape || close) {
        expect(route.request().postDataJSON()).toEqual({
          attemptId,
          action: "cancel",
        });
        await route.abort();
        return;
      }
      expect(route.request().postDataJSON()).toEqual({
        attemptId,
        action: "merge",
        review,
      });
      verified = true;
      if (reload) await releaseDecision.promise;
      if (purged) {
        await route.abort();
        return;
      }
      await page.evaluate((key) => {
        localStorage.removeItem(key);
      }, `${prefix}${guest}:one`);
      await route.abort();
    });
    await page.route("**/api/v1/auth/signup/outcome", (route) => {
      expect(purged).toBe(false);
      return route.fulfill({ json: { kind: "no-signup" } });
    });
    if (navigatingBack) {
      await page.goto("/organizations");
      await page.locator('a[href="/manage"]').first().click();
    } else await page.goto("/manage");
    await page
      .getByRole("button", { name: messages.project_list_create })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("textbox", { name: messages.auth_email })
      .fill("member@example.org");
    await dialog.getByRole("button", { name: messages.auth_continue }).click();
    await dialog
      .getByRole("textbox", { name: messages.auth_code_label })
      .fill("001234");
    await page.evaluate(
      ({ prefix, guest, account }) => {
        localStorage.setItem(`${prefix}${guest}:one`, "guest draft");
        localStorage.setItem(`${prefix}${guest}:two`, "guest conflict");
        localStorage.setItem(`${prefix}${account}:two`, "account draft");
      },
      { prefix, guest, account },
    );
    await dialog.getByRole("button", { name: messages.auth_continue }).click();
    if (escape || close) {
      await expect(
        dialog.getByRole("button", { name: messages.auth_guest_merge }),
      ).toBeVisible();
      if (escape) await page.keyboard.press("Escape");
      else
        await dialog
          .getByRole("button", { name: messages.workspace_dialog_close })
          .click();
      try {
        await decisionStarted.promise;
        await expect(
          dialog.getByRole("button", { name: messages.auth_guest_cancel }),
        ).toBeDisabled();
      } finally {
        releaseDecision.resolve(true);
      }
      if (escape) {
        await expect(dialog.getByRole("alert")).toHaveText(
          messages.auth_request_error,
        );
        await page.keyboard.press("Escape");
      }
      await expect(dialog).toHaveCount(0);
      expect(decisions).toBe(1);
      expect(
        await page.evaluate(
          (key) => localStorage.getItem(key),
          `${prefix}${guest}:one`,
        ),
      ).toBe("guest draft");
      return;
    }
    if (transition !== "login") {
      await dialog
        .getByRole("button", { name: messages.auth_guest_merge })
        .click();
    }
    if (navigatingBack) {
      try {
        await decisionStarted.promise;
        await page.goBack();
        await expect(page).toHaveURL("/organizations");
        await expect(dialog).toHaveCount(0);
      } finally {
        releaseDecision.resolve(true);
      }
    }
    if (purged) {
      if (reload) {
        try {
          await decisionStarted.promise;
          await page.reload();
        } finally {
          releaseDecision.resolve(true);
        }
      }
      await expect(
        page.getByRole("button", {
          name: messages.app_account_menu,
          exact: true,
        }),
      ).toBeVisible();
      await expect(dialog).toHaveCount(0);
      await expect
        .poll(() =>
          page.evaluate(() => sessionStorage.getItem("agora.pending-signup")),
        )
        .toBeNull();
      await expect(
        page.getByText(messages.auth_guest_deleted_done),
      ).toHaveCount(0);
      await expect(page.getByText(messages.auth_guest_merged_done)).toHaveCount(
        0,
      );
      expect(
        await page.evaluate(
          (key) => localStorage.getItem(key),
          `${prefix}${account}:one`,
        ),
      ).toBeNull();
      expect(decisions).toBe(1);
      return;
    }
    await expect
      .poll(() =>
        page.evaluate(
          (p) =>
            Object.fromEntries(
              Object.entries(localStorage).filter(([key]) => key.startsWith(p)),
            ),
          prefix,
        ),
      )
      .toEqual({
        [`${prefix}${account}:two`]: "account draft",
        ...((transition === "merge" || navigatingBack) && {
          [`${prefix}${account}:one`]: "guest draft",
        }),
      });
    expect(decisions).toBe(transition === "login" ? 0 : 1);
    const merged = page.getByText(messages.auth_guest_merged_done);
    if (transition === "merge" || navigatingBack)
      await expect(merged).toBeVisible();
    else await expect(merged).toHaveCount(0);
  });
}

for (const recovery of [
  "retry",
  "reload",
  "My Organizations after reload",
  "invitation review",
  "a different saved username",
  "another account after reload",
] as const) {
  test(`signup from Log in recovers a lost verification reply by ${recovery}`, async ({
    page,
  }) => {
    const email = "participant@example.org";
    const labels = recovery === "reload" ? french : messages;
    let retired: string | undefined;
    let active: string | undefined;
    let sessionUnavailable = false;
    let codeRequests = 0;
    let verifications = 0;
    const projectSlugId = "signupP";
    let attemptId: string | undefined;
    let switchedAccount = false;
    const invitationSlugId = "signupInvite1234567890";
    let invitationDecisions = 0;
    const saved: unknown[] = [];
    await provisionExistingDevice(page);
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request();
      const header = await request.headerValue("authorization");
      if (!header?.startsWith("Bearer ")) {
        await route.fulfill({ status: 401 });
        return;
      }
      const { iss } = parse(header.slice(7)).payload;
      switch (new URL(request.url()).pathname) {
        case "/api/v1/auth/session": {
          retired ??= iss;
          const session =
            iss === active
              ? {
                  kind: "signed-in",
                  userId: switchedAccount
                    ? "e5364960-2bc0-4103-9c46-50df19002dd4"
                    : "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
                }
              : { kind: iss === retired ? "signed-out" : "visitor" };
          await route.fulfill(
            sessionUnavailable ? { status: 503 } : { json: session },
          );
          break;
        }
        case "/api/v1/auth/check-login-status": {
          if (sessionUnavailable) {
            await route.fulfill({ status: 503 });
            break;
          }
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
          codeRequests++;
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
        case "/api/v1/auth/signup/verify": {
          expect(request.postDataJSON()).toMatchObject({
            method: "email",
            email,
            code: 1234,
          });
          ({ attemptId } = z
            .object({ attemptId: z.uuid() })
            .parse(request.postDataJSON()));
          active = iss;
          sessionUnavailable = true;
          verifications++;
          await route.abort("connectionreset");
          break;
        }
        case "/api/v1/auth/signup/outcome":
          expect(iss).toBe(active);
          expect(request.postDataJSON()).toEqual({ attemptId });
          await route.fulfill({
            json: switchedAccount
              ? { kind: "no-signup" }
              : {
                  kind: "signup",
                  userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
                  projectSlugId,
                  usernameConfirmed: saved.length > 0,
                },
          });
          break;
        // These reads also determine access. A 404 would revoke the project
        // immediately after the signup redirect opens it.
        case "/api/v1/project/management/list":
          await route.fulfill({
            json: {
              projects:
                switchedAccount || iss !== active
                  ? []
                  : [
                      {
                        projectSlugId,
                        title: "Untitled project",
                        access: "managing",
                        directoryVisibility: "unlisted",
                        managingOrganizationNames: [],
                        managementOrganizationSlugIds: [],
                        conversationCount: 0,
                      },
                    ],
            },
          });
          break;
        case "/api/v1/project/management/attributions/read":
          await route.fulfill({
            json: {
              revision: "0".repeat(64),
              uploadsEnabled: false,
              attributions: [],
            },
          });
          break;
        case "/api/v1/project/management/banner/read":
          await route.fulfill({
            json: {
              revision: "0".repeat(64),
              uploadsEnabled: false,
              automaticGradient: "sky",
            },
          });
          break;
        case "/api/v1/project/management/settings/get":
          await route.fulfill({
            json: {
              projectSlugId,
              projectTitle: "Untitled project",
              body: "",
              editToken: "0".repeat(64),
              preModerationEnabled: false,
              languageSettings: {
                dynamicTranslationEnabled: false,
                targetLanguageCodes: [],
              },
              participationMode: "guest",
              emailUpdatesEnabled: false,
              canConfigureEmailUpdates: true,
              contactRemovalBlocked: false,
              surveyRevision: 0,
              surveyQuestionSlugIds: {},
            } satisfies PostApiV1ProjectManagementSettingsGetResponse,
          });
          break;
        case "/api/v1/project/management/navigation":
        case "/api/v1/project/management/overview":
          expect(iss).toBe(active);
          expect(switchedAccount).toBe(false);
          if (recovery === "reload")
            expect(await request.headerValue("accept-language")).toBe("fr");
          expect(request.postDataJSON()).toEqual({ projectSlugId });
          await route.fulfill({
            json: {
              title: "Untitled project",
              ...(request.url().endsWith("/navigation")
                ? { access: "managing" }
                : { draftCount: 0, publishedCount: 0 }),
              conversations: [],
            },
          });
          break;
        case "/api/v1/organization/invitations/review":
          expect(iss).toBe(active);
          expect(request.postDataJSON()).toEqual({
            invitationReference: invitationSlugId,
          });
          await route.fulfill({
            json: {
              status: "pending",
              invitationSlugId,
              organizationName: "Neighborhood association",
              email,
              role: "manager",
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
            },
          });
          break;
        case "/api/v1/organization/invitations/respond":
          invitationDecisions++;
          await route.fulfill({ status: 500 });
          break;
        case "/api/v1/auth/signup/username/confirm":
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
              username:
                saved.length && recovery !== "a different saved username"
                  ? "edited_username"
                  : "existing_username",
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

    const invitation = `/invitations/${invitationSlugId}`;
    const protectedPath =
      recovery === "invitation review"
        ? invitation
        : recovery === "My Organizations after reload"
          ? "/organizations"
          : undefined;
    const localePrefix = recovery === "reload" ? "/fr" : "";
    await page.goto(protectedPath ?? `${localePrefix}/home`);
    const loginScope = protectedPath
      ? page.getByRole("region", { name: messages.auth_login_required })
      : page;
    await loginScope
      .getByRole("button", { name: labels.app_account_login, exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: labels.auth_email }).fill(email);
    await dialog.getByRole("button", { name: labels.auth_continue }).click();
    await dialog
      .getByRole("textbox", { name: labels.auth_code_label })
      .fill("001234");
    await dialog.getByRole("button", { name: labels.auth_continue }).click();
    const checkAgain = dialog.getByRole("button", {
      name: labels.project_create_check_again,
    });
    await expect(checkAgain).toBeVisible();
    await expect(checkAgain).toBeEnabled();
    sessionUnavailable = false;
    if (recovery === "My Organizations after reload") {
      const readBack = page.waitForResponse("**/api/v1/auth/signup/outcome");
      await page.reload();
      await readBack;
      await expect(
        page.getByRole("tab", { name: messages.org_mine }),
      ).toBeVisible();
      await expect(page).toHaveURL("/organizations");
      expect(verifications).toBe(1);
      return;
    }
    if (recovery === "another account after reload") {
      switchedAccount = true;
      const readBack = page.waitForResponse("**/api/v1/auth/signup/outcome");
      await page.reload();
      await readBack;
      await expect(page).toHaveURL("/manage");
      await expect(dialog).toHaveCount(0);
      expect(verifications).toBe(1);
      return;
    }
    if (recovery === "reload") {
      await page.reload();
      await expect(page).toHaveURL(`/fr/manage/project/${projectSlugId}`);
      await expect(
        page.getByRole("heading", { name: "Untitled project" }),
      ).toBeVisible();
      expect(verifications).toBe(1);
      expect(saved).toEqual([]);
      await page.goBack();
      await expect(page).toHaveURL("/fr/manage");
      await expect(dialog).toHaveCount(0);
      return;
    }
    if (recovery === "retry") {
      const release = Promise.withResolvers<undefined>();
      await page.route("**/api/v1/auth/session", async (route) => {
        await release.promise;
        await route.fallback();
      });
      try {
        await checkAgain.press("Enter");
        await expect(checkAgain).toHaveAttribute("aria-busy", "true");
        await expect(checkAgain).toBeFocused();
        await page.keyboard.press("Enter");
      } finally {
        release.resolve(undefined);
      }
    } else await checkAgain.click();
    if (recovery === "invitation review") {
      await expect(dialog).toHaveAccessibleName(messages.auth_username_title);
      await expect(page).toHaveURL(invitation);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(invitation);
      await expect(
        page.getByRole("button", { name: messages.org_accept, exact: true }),
      ).toBeVisible();
      expect(invitationDecisions).toBe(0);
      expect(saved).toEqual([]);
      return;
    }
    await expect(page).toHaveURL(`/manage/project/${projectSlugId}`);
    await expect(dialog).toHaveAccessibleName(messages.auth_username_title);
    expect(codeRequests).toBe(1);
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
    await expect
      .poll(() => saved)
      .toEqual([{ attemptId, username: "edited_username" }]);
    if (recovery === "a different saved username") {
      await expect(dialog.getByRole("alert")).toHaveText(
        messages.auth_signup_username_changed,
      );
      await expect(username).toHaveValue("edited_username");
      await expect(username).toBeDisabled();
      await page.keyboard.press("Escape");
    }
    await expect(dialog).not.toBeVisible();
    expect(verifications).toBe(1);
  });
}

test("a failed sign-in preflight keeps the existing device key", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const issuers = new Set<string>();
  let failStatus = false;
  let requestsForCode = 0;
  await provisionExistingDevice(page);
  await page.route("**/api/v1/auth/session", async (route) => {
    const header = await route.request().headerValue("authorization");
    if (!header?.startsWith("Bearer ")) throw new Error("Unsigned read");
    issuers.add(parse(header.slice(7)).payload.iss);
    if (failStatus) {
      await route.fulfill({ status: 503 });
      return;
    }
    await route.fulfill({ json: { kind: "signed-out" } });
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
  const check = page.waitForResponse("**/api/v1/auth/session");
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
