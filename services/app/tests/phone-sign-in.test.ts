import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };

const userId = "baa564e1-14d9-4b1a-9a75-b95db2ced16b";
const number = "+12025550123";

async function mockSignedOutSession(page: Page) {
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "visitor" } }),
  );
}

async function mockPhoneSecurityCheck(page: Page) {
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?*",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
          const widgets = new Map();
          let sequence = 0;
          function issue(callback) {
            queueMicrotask(() => callback("test-challenge-" + ++sequence));
          }
          window.turnstile = {
            render(_, options) {
              if (options.action !== "phone_sms" || options.sitekey !== "test-site-key" ||
                  options.appearance !== "interaction-only") throw Error("Expected Managed phone sign-in");
              const id = String(++sequence);
              widgets.set(id, options.callback);
              issue(options.callback);
              return id;
            },
            reset(id) { issue(widgets.get(id)); },
            remove(id) { widgets.delete(id); }
          };
        `,
      }),
  );
}

test("closing phone sign-up restores the email draft and keeps phone available for login", async ({
  page,
  context,
}) => {
  let mode: "enabled" | "login_only" = "enabled";
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "languages", { value: ["en-GB"] });
  });
  await mockSignedOutSession(page);
  await mockPhoneSecurityCheck(page);
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({
      json: {
        mode,
        countryPolicy: {
          authenticationCountries: ["US", "GB"],
          registrationCountries: ["US", "GB"],
        },
      },
    }),
  );
  await page.goto("/projects");
  await page
    .getByRole("button", { name: messages.app_account_login, exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  const phone = dialog.getByRole("radio", { name: messages.auth_phone });
  const email = dialog.getByRole("textbox", { name: messages.auth_email });
  await expect(dialog).toHaveAccessibleName(messages.app_account_login);
  await email.fill("draft@example.org");
  await dialog
    .getByRole("button", { name: messages.auth_create_account })
    .click();
  await expect(dialog).toHaveAccessibleName(messages.auth_create_account);
  const emailMethod = dialog.getByRole("radio", {
    name: messages.email_label,
    exact: true,
  });
  await expect(phone).toBeVisible();
  await emailMethod.press("ArrowRight");
  await expect(phone).toBeChecked();
  const phoneInput = dialog.getByRole("textbox", { name: messages.auth_phone });
  const country = dialog.getByRole("combobox", { name: messages.auth_country });
  await expect(country).toHaveValue("🇬🇧 United Kingdom (+44)");
  await phoneInput.fill(number);
  await expect(country).toHaveValue("🇺🇸 United States (+1)");

  mode = "login_only";
  await page.clock.fastForward(61_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(phone).toHaveCount(0);
  await expect(email).toHaveValue("draft@example.org");
  await expect(email).toBeFocused();
  await dialog
    .getByRole("button", { name: messages.app_account_login })
    .click();
  await phone.click();
  await expect(phoneInput).toHaveValue(number);
  await expect(country).toHaveValue("🇺🇸 United States (+1)");
});

test("resending a sign-up code checks stale policy before requesting another SMS", async ({
  page,
}) => {
  let mode: "enabled" | "login_only" = "enabled";
  let smsRequests = 0;
  await page.clock.install();
  await mockSignedOutSession(page);
  await mockPhoneSecurityCheck(page);
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({
      json: {
        mode,
        countryPolicy: {
          authenticationCountries: ["US"],
          registrationCountries: ["US"],
        },
      },
    }),
  );
  await page.route("**/api/v1/auth/authenticate", (route) => {
    smsRequests++;
    return route.fulfill({
      json: {
        success: true,
        codeExpiry: new Date(Date.now() + 300_000).toISOString(),
        nextCodeSoonestTime: new Date().toISOString(),
      },
    });
  });
  await page.goto("/projects");
  await page
    .getByRole("button", { name: messages.app_account_login, exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: messages.auth_create_account })
    .click();
  await dialog.getByRole("radio", { name: messages.auth_phone }).click();
  await dialog.getByRole("textbox", { name: messages.auth_phone }).fill(number);
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await expect(dialog).toHaveAccessibleName(messages.auth_code_title);
  await page.goBack();
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_phone }),
  ).toBeFocused();
  await page.goForward();
  await expect(dialog).toHaveAccessibleName(messages.auth_code_title);
  expect(smsRequests).toBe(1);
  mode = "login_only";
  await page.clock.fastForward(61_000);
  const resend = dialog.getByRole("button", {
    name: messages.auth_resend,
    exact: true,
  });
  await resend.click();
  await expect(
    dialog.getByText(messages.auth_phone_signup_unavailable),
  ).toBeVisible();
  await expect(resend).toBeDisabled();
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_code_label }),
  ).toBeVisible();
  await expect(dialog.getByText(number, { exact: false })).toBeVisible();
  expect(smsRequests).toBe(1);
});

test("phone sign-up checks the number’s country, uses fresh SMS challenges, and opens username setup", async ({
  page,
}) => {
  const delivery = Promise.withResolvers<boolean>();
  const verification = Promise.withResolvers<undefined>();
  const sent: unknown[] = [];
  const tokens: (string | null)[] = [];
  let verified = false;
  const projectSlugId = "signupP";
  await mockPhoneSecurityCheck(page);
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    switch (new URL(req.url()).pathname) {
      case "/api/v1/auth/phone/policy": {
        expect(await req.headerValue("authorization")).toBeNull();
        await route.fulfill({
          json: {
            mode: "enabled",
            countryPolicy: {
              authenticationCountries: ["GB", "US"],
              registrationCountries: ["US"],
            },
          },
        });
        return;
      }
      case "/api/v1/auth/session": {
        await route.fulfill({
          json: verified ? { kind: "signed-in", userId } : { kind: "visitor" },
        });
        return;
      }
      case "/api/v1/auth/authenticate": {
        sent.push(req.postDataJSON());
        tokens.push(await req.headerValue("x-turnstile-token"));
        await delivery.promise;
        await route.fulfill({
          json: {
            success: true,
            codeExpiry: new Date(Date.now() + 300_000).toISOString(),
            nextCodeSoonestTime: new Date().toISOString(),
          },
        });
        return;
      }
      case "/api/v1/auth/signup/verify": {
        expect(req.postDataJSON()).toMatchObject({
          method: "phone",
          phoneNumber: number,
          defaultCallingCode: "1",
          code: 1234,
        });
        await verification.promise;
        verified = true;
        await route.fulfill({
          json: { success: true, userId, accountMerged: false },
        });
        return;
      }
      case "/api/v1/auth/signup/outcome":
      case "/api/v1/auth/signup/username/confirm":
        await route.fulfill({
          json: {
            kind: "signup",
            userId,
            projectSlugId,
            usernameConfirmed: new URL(req.url()).pathname.endsWith("/confirm"),
          },
        });
        return;
      case "/api/v1/user/profile/get": {
        await route.fulfill({
          json: {
            activePostCount: 0,
            createdAt: new Date().toISOString(),
            username: "wild_willow",
            isSiteModerator: false,
            isSiteOrgAdmin: false,
            organizationList: [],
          },
        });
        return;
      }
      default: {
        await route.fulfill({ status: 404 });
        return;
      }
    }
  });
  await page.goto("/projects");
  await page
    .getByRole("button", { name: messages.app_account_login, exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: messages.auth_create_account })
    .click();
  await dialog
    .getByRole("radio", { name: messages.auth_phone, exact: true })
    .click();
  const phone = dialog.getByRole("textbox", { name: messages.auth_phone });
  const submit = dialog.getByRole("button", {
    name: messages.auth_continue,
    exact: true,
  });
  await phone.fill("+447400123456");
  const country = dialog.getByRole("combobox", { name: messages.auth_country });
  await expect(country).toHaveValue("");
  await expect(country).toHaveAttribute("placeholder", "+44");
  await submit.click();
  await expect(dialog.getByRole("alert")).toHaveText(
    messages.auth_phone_signup_unavailable,
  );
  expect(sent).toHaveLength(0);
  await phone.fill(number);
  try {
    await submit.click();
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await expect(submit).toBeDisabled();
    await expect.poll(() => tokens.length).toBe(1);
    const gap = await submit.evaluate((button, label) => {
      const spinner = button.querySelector('[aria-hidden="true"]');
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.textContent?.trim() !== label || !spinner) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        return (
          range.getBoundingClientRect().left -
          spinner.getBoundingClientRect().right
        );
      }
      return 0;
    }, messages.auth_continue);
    expect(gap).toBeGreaterThan(3);
  } finally {
    delivery.resolve(true);
  }
  await dialog
    .getByRole("button", { name: messages.auth_resend, exact: true })
    .click();
  await expect
    .poll(() => sent)
    .toEqual(
      [false, true].map((isRequestingNewCode) => ({
        phoneNumber: number,
        defaultCallingCode: "1",
        isRequestingNewCode,
      })),
    );
  expect(tokens.every((token) => token?.startsWith("test-challenge-"))).toBe(
    true,
  );
  expect(new Set(tokens).size).toBe(2);
  await dialog
    .getByRole("textbox", { name: messages.auth_code_label })
    .fill("001234");
  try {
    await submit.click();
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await page.mouse.click(10, 10);
    await expect(dialog).toBeVisible();
  } finally {
    verification.resolve(undefined);
  }
  await expect(page).toHaveURL(`/manage/project/${projectSlugId}`);
  await expect(dialog).toHaveAccessibleName(messages.auth_username_title);
  await expect(
    dialog.getByRole("textbox", { name: messages.settings_username }),
  ).toHaveValue("wild_willow");
  await dialog.getByRole("button", { name: messages.auth_confirm }).click();
  await expect(dialog).not.toBeVisible();
});

test("sidebar login opens on email without waiting for phone availability", async ({
  page,
}) => {
  let smsRequests = 0;
  const sessionReady = Promise.withResolvers<boolean>();
  const policyReady = Promise.withResolvers<boolean>();
  let policyRequests = 0;
  await page.route("**/api/v1/auth/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/session")) {
      await sessionReady.promise;
      await route.fulfill({
        json: { kind: "visitor" },
      });
    } else if (path.endsWith("/phone/policy")) {
      policyRequests++;
      await policyReady.promise;
      await route.fulfill({
        json: {
          mode: "disabled",
          countryPolicy: {
            authenticationCountries: [],
            registrationCountries: [],
          },
        },
      });
    } else {
      smsRequests++;
      await route.fulfill({ status: 400 });
    }
  });
  await page.goto("/projects");
  const sidebar = page.getByRole("complementary", {
    name: messages.app_nav_workspace,
  });
  const account = sidebar.getByRole("button", {
    name: messages.app_account_menu,
    exact: true,
  });
  const dialog = page.getByRole("dialog");
  try {
    await expect(account).toBeEnabled();
    await expect(account).not.toHaveAttribute("aria-busy", "true");
    await account.click();
    await expect(dialog).toHaveCount(0);
    expect(policyRequests).toBe(0);
  } finally {
    sessionReady.resolve(true);
  }
  const email = dialog.getByRole("textbox", { name: messages.auth_email });
  const disabledPolicy = page.waitForResponse("**/api/v1/auth/phone/policy");
  try {
    await expect(email).toBeEditable();
    await email.fill("draft@example.org");
    await expect.poll(() => policyRequests).toBe(1);
    await expect(sidebar.getByText(messages.selector_loading)).toHaveCount(0);
  } finally {
    policyReady.resolve(true);
  }
  await disabledPolicy;
  await expect(
    dialog.getByRole("radio", { name: messages.auth_phone }),
  ).toHaveCount(0);
  await expect(email).toHaveValue("draft@example.org");
  expect(smsRequests).toBe(0);
});
