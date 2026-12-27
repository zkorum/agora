import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import { parse, verify } from "@ucans/ucans";
import { provisionExistingDevice } from "./scenarios/existing-device.js";

test("workspace discovery stays anonymous across reloads and restores an existing guest key", async ({
  page,
}) => {
  const session = "**/api/v1/auth/session";
  await page.route(session, async (route) => {
    const header = await route.request().headerValue("authorization");
    await route.fulfill({
      json: header
        ? { kind: "guest", userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9" }
        : { kind: "visitor" },
    });
  });
  async function sessionHeader(navigate: () => Promise<unknown>) {
    const response = page.waitForResponse(session);
    await navigate();
    return await (await response).request().headerValue("authorization");
  }
  const openHistory = () => page.goto("/history");
  expect(await sessionHeader(openHistory)).toBeNull();
  expect(await sessionHeader(() => page.reload())).toBeNull();
  const explicitCheck = page.waitForRequest(
    "**/api/v1/auth/check-login-status",
  );
  await provisionExistingDevice(page);
  const existing = await (await explicitCheck).headerValue("authorization");
  const restored = await sessionHeader(openHistory);
  if (!existing || !restored) throw new Error("Expected signed requests");
  expect(parse(restored.slice(7)).payload.iss).toBe(
    parse(existing.slice(7)).payload.iss,
  );
});

test("concurrent tabs and a reload keep the device identity but sign each request anew", async ({
  context,
  page,
}) => {
  const issuers = new Set<string>();
  const nonces = new Set<string>();
  let valid = 0;
  await context.route("**/api/v1/auth/check-login-status", async (route) => {
    const header = await route.request().headerValue("authorization");
    if (!header?.startsWith("Bearer ")) {
      await route.fulfill({ status: 401 });
      return;
    }
    const token = header.slice(7);
    const { payload } = parse(token);
    const verification = await verify(token, {
      audience: "did:web:localhost%3A8084",
      isRevoked: () => Promise.resolve(false),
      requiredCapabilities: [
        {
          rootIssuer: payload.iss,
          capability: {
            with: {
              scheme: "https",
              hierPart: "//agoracitizen.app/api/v1/auth/check-login-status",
            },
            can: { namespace: "http", segments: ["POST"] },
          },
        },
      ],
    });
    if (!verification.ok || !payload.nnc) {
      await route.fulfill({ status: 401 });
      return;
    }
    issuers.add(payload.iss);
    nonces.add(payload.nnc);
    valid++;
    await route.fulfill({
      json: {
        loggedInStatus: {
          isKnown: false,
          isRegistered: false,
          isLoggedIn: false,
          credentials: { email: null, phone: null, rarimo: null },
        },
      },
    });
  });

  const other = await context.newPage();
  const pages = [page, other];
  await Promise.all(pages.map((tab) => tab.goto("/dev/session")));
  await Promise.all(
    pages.map((tab) =>
      tab.getByRole("button", { name: "Check session" }).click(),
    ),
  );
  for (const tab of pages)
    await expect(tab.getByRole("status")).toHaveText("Unknown device");
  await page.reload();
  await page.getByRole("button", { name: "Check session" }).click();
  await expect(page.getByRole("status")).toHaveText("Unknown device");
  expect(valid).toBe(3);
  expect(issuers.size).toBe(1);
  expect(nonces.size).toBe(3);
});

test("landing signup cannot send a code using a device created in another tab", async ({
  page,
  context,
}) => {
  let sent = false;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "visitor" } }),
  );
  await page.route("**/api/v1/auth/email/authenticate", (route) => {
    sent = true;
    return route.abort();
  });
  const session = page.waitForResponse("**/api/v1/auth/session");
  await page.goto("/");
  await session;
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.landing_try_now })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("textbox", { name: messages.auth_email })
    .fill("visitor@example.org");
  await provisionExistingDevice(await context.newPage());
  await dialog
    .getByRole("button", { name: messages.auth_continue, exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toBe(false);
});

test("a tab with an open sign-in cannot send a code under another tab's replacement identity", async ({
  page,
  context,
}) => {
  const sent: string[] = [];
  await provisionExistingDevice(page);
  await context.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "signed-out" } }),
  );
  await context.route("**/api/v1/auth/email/authenticate", async (route) => {
    sent.push(route.request().postData() ?? "");
    await route.fulfill({
      json: {
        success: true,
        codeExpiry: new Date(Date.now() + 300_000).toISOString(),
        nextCodeSoonestTime: new Date().toISOString(),
      },
    });
  });
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto("/projects");
    await tab
      .getByRole("button", { name: messages.app_account_login, exact: true })
      .first()
      .click();
    await tab
      .getByRole("textbox", { name: messages.auth_email })
      .fill("next@example.org");
  }
  await other
    .getByRole("button", { name: messages.auth_continue, exact: true })
    .click();
  await expect(
    other.getByRole("textbox", { name: messages.auth_code_label }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.auth_continue, exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: messages.auth_code_label }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("button", { name: messages.auth_retry, exact: true })
      .or(page.getByRole("alert"))
      .first(),
  ).toBeVisible();
  expect(sent).toHaveLength(1);
});
