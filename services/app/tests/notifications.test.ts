import { expect, type Page, test } from "@playwright/test";

import type {
  PostApiV1AuthCheckLoginStatusResponse,
  PostApiV1NotificationFetchResponse,
} from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";

import messages from "../messages/en.json" with { type: "json" };
import { signInAsJamie } from "./scenarios/preview-sign-in.js";

const anonymousStatus = {
  isKnown: false,
  isRegistered: false,
  isLoggedIn: false,
  credentials: { email: null, phone: null, rarimo: null },
} satisfies PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];

async function mockSession({
  page,
  loggedInStatus,
}: {
  page: Page;
  loggedInStatus: PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];
}) {
  await page.route("**/api/v1/auth/check-login-status", (route) =>
    route.fulfill({ json: { loggedInStatus } }),
  );
}

test("the sample inbox switches recipients without a private request", async ({
  page,
}) => {
  const inboxRequests: string[] = [];
  await page.route("**/api/v1/notification/**", (route) => {
    inboxRequests.push(route.request().url());
    return route.abort();
  });
  await mockSession({ page, loggedInStatus: anonymousStatus });
  await page.goto("/projects");
  const inboxLink = page.getByRole("link", { name: /Notifications/ });
  await expect(inboxLink).toHaveAccessibleName("Notifications (3)");
  await inboxLink.click();
  await expect(
    page.getByText("Safer streets for Riverside", { exact: true }),
  ).toBeVisible();
  await expect(inboxLink).toHaveAccessibleName("Notifications (1)");
  const reminder = page.getByRole("heading", {
    name: messages.notification_add_email,
  });
  const invitation = page.getByRole("link", {
    name: /Valley Trails Association/,
  });
  await expect(reminder).toBeVisible();
  await expect(invitation).toHaveCount(0);
  await signInAsJamie(page);
  await expect(invitation).toBeVisible();
  await expect(reminder).toHaveCount(0);
  await page.getByRole("button", { name: /jamie/i }).click();
  await page
    .getByRole("menuitem", { name: messages.app_account_logout })
    .click();
  await expect(reminder).toBeVisible();
  await expect(invitation).toHaveCount(0);
  await expect(inboxLink).toHaveAccessibleName("Notifications (1)");
  expect(inboxRequests).toEqual([]);
});

test("an invitation expires in the open preview without clearing older notifications", async ({
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 400 });
  await mockSession({ page, loggedInStatus: anonymousStatus });
  await page.goto("/projects");
  await signInAsJamie(page);
  const inbox = page.getByRole("link", {
    name: messages.app_nav_notifications,
  });
  await expect(inbox).toHaveAccessibleName(
    `${messages.app_nav_notifications} (3)`,
  );
  await inbox.click();
  const invitation = page.getByRole("link", {
    name: m.notification_organization_invitation({
      organization: "Valley Trails Association",
    }),
  });
  await expect(invitation).toBeVisible();
  await expect(inbox).toHaveAccessibleName(messages.app_nav_notifications);

  const older = page.getByText(
    "Make the turn onto Bridge Street easier to see.",
  );
  const more = page.getByRole("button", { name: messages.explore_load_more });
  await expect(older).toHaveCount(0);
  await more.press("Enter");
  await expect(older).toBeVisible();
  await expect(more).toHaveCount(0);

  await page.clock.fastForward(7 * 24 * 60 * 60 * 1000);
  await expect(invitation).toHaveCount(0);
  await expect(older).toBeVisible();
  await expect(inbox).toHaveAccessibleName(messages.app_nav_notifications);
  await expect(more).toHaveCount(0);
});

test("a known guest sees their private inbox only for the current identity and acknowledges it in the foreground", async ({
  page,
  context,
}) => {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
  });
  await mockSession({
    page,
    loggedInStatus: {
      isKnown: true,
      isRegistered: false,
      isLoggedIn: false,
      userId: "858c19ba-e150-48cc-8f07-55a4f23d4a0a",
      credentials: { email: null, phone: null, rarimo: null },
    },
  });
  let marks = 0;
  await page.route("**/api/v1/notification/mark-all-read", (route) => {
    marks++;
    return route.fulfill({ status: 200, body: "" });
  });
  await page.route("**/api/v1/notification/fetch", (route) => {
    const body: unknown = route.request().postDataJSON();
    const older =
      typeof body === "object" && body !== null && "lastSlugId" in body;
    return route.fulfill({
      json: {
        numNewNotifications: !older && marks === 0 ? 1 : 0,
        stickyNotificationList: [],
        notificationList: older
          ? []
          : [
              {
                type: "export_completed",
                slugId: "export",
                isRead: marks > 0,
                createdAt: "2026-10-01T00:00:00Z",
                conversationTitle: "Guest workspace export",
                routeTarget: {
                  type: "export",
                  exportSlugId: "report",
                  conversationSlugId: "activity",
                },
              },
            ],
      } satisfies PostApiV1NotificationFetchResponse,
    });
  });
  await page.goto("/notifications");
  await expect(page.getByText("Guest workspace export")).toBeVisible();
  expect(marks).toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await expect.poll(() => marks).toBe(1);
  // A later session check can retire this guest without a page navigation.
  await mockSession({ page, loggedInStatus: anonymousStatus });
  await page.clock.fastForward(31_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(page.getByText("Guest workspace export")).toHaveCount(0);
  await expect(
    page.getByText("Safer streets for Riverside", { exact: true }),
  ).toBeVisible();
});

for (const viewport of [
  { width: 390, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`the inbox title moves into the top bar on scroll at ${String(viewport.width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await mockSession({ page, loggedInStatus: anonymousStatus });
    await page.goto("/notifications");
    const main = page.getByRole("main");
    const heading = main.getByRole("heading", {
      name: messages.app_nav_notifications,
      level: 1,
    });
    const banner = page.getByRole("banner");
    const compactTitle = banner.getByText(messages.app_nav_notifications, {
      exact: true,
    });
    const reminder = main.getByRole("heading", {
      name: messages.notification_add_email,
    });
    await expect(reminder).toBeInViewport();
    await expect(heading).toBeInViewport();
    await expect(compactTitle).toBeHidden();

    await main.hover();
    await page.mouse.wheel(0, 480);
    await expect(compactTitle).toBeInViewport({ ratio: 1 });
    await expect(heading).not.toBeInViewport();
    await expect(reminder).toBeInViewport({ ratio: 1 });

    await banner
      .getByRole("button", { name: messages.app_nav_scroll_to_top })
      .press("Enter");
    await expect(heading).toBeInViewport();
    await expect(compactTitle).toBeHidden();
  });
}

test("opening the inbox acknowledges regular alerts; the email reminder stays pinned through pagination and retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 650 });
  await mockSession({
    page,
    loggedInStatus: {
      isKnown: true,
      isRegistered: true,
      isLoggedIn: true,
      userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
      credentials: {
        email: null,
        phone: { lastTwoDigits: 42, countryCallingCode: "33" },
        rarimo: null,
      },
    },
  });
  const rows = Array.from(
    { length: 20 },
    (_, index) =>
      ({
        type: "opinion_vote",
        slugId: `n${String(index)}`,
        createdAt: new Date(Date.UTC(2026, 10, 30 - index)).toISOString(),
        routeTarget: {
          type: "opinion",
          conversationSlugId: "activity",
          opinionSlugId: `s${String(index)}`,
        },
        isRead: false,
        numVotes: 1,
        message: `<p>Statement ${String(index)}</p>`,
        isSeed: false,
      }) satisfies PostApiV1NotificationFetchResponse["notificationList"][number],
  );
  let marks = 0;
  let olderAvailable = false;
  await page.route("**/api/v1/notification/mark-all-read", async (route) => {
    expect(await route.request().headerValue("authorization")).toBeTruthy();
    marks++;
    // The server committed the mark, but the client never received its reply.
    // The next fetch reports the result; pagination must not replay the mark.
    await route.abort("connectionreset");
  });
  await page.route("**/api/v1/notification/fetch", async (route) => {
    const body: unknown = route.request().postDataJSON();
    if (typeof body === "object" && body !== null && "lastSlugId" in body) {
      if (body.lastSlugId === "n19" && !olderAvailable) {
        await route.fulfill({ status: 503, body: "" });
        return;
      }
      const oldest = {
        ...rows[0],
        slugId: "oldest",
        message: "Oldest statement",
        isRead: true,
        createdAt: "2026-10-01T00:00:00Z",
      };
      await route.fulfill({
        json: {
          numNewNotifications: 0,
          stickyNotificationList: [],
          notificationList: body.lastSlugId === "n19" ? [oldest] : [],
        } satisfies PostApiV1NotificationFetchResponse,
      });
      return;
    }
    await route.fulfill({
      json: {
        numNewNotifications: marks > 0 ? 0 : rows.length,
        stickyNotificationList: [
          {
            type: "security_add_email",
            slugId: "email",
            isSticky: true,
            isRead: false,
            createdAt: "2026-10-01T00:00:00Z",
            routeTarget: { type: "settings" },
          },
        ],
        notificationList: rows.map((row) => ({ ...row, isRead: marks > 0 })),
      } satisfies PostApiV1NotificationFetchResponse,
    });
  });
  await page.goto("/projects");
  const inboxLink = page.getByRole("link", { name: /Notifications/ });
  await expect(inboxLink).toHaveAccessibleName("Notifications (9+)");
  await inboxLink.click();
  await expect(page.getByText("Statement 0", { exact: true })).toBeVisible();
  await expect(page.getByText("river_walker", { exact: false })).toHaveCount(0);
  await expect.poll(() => marks).toBe(1);
  await expect(inboxLink).toHaveAccessibleName("Notifications (1)");
  await page.setViewportSize({ width: 390, height: 650 });
  const reminder = page.getByRole("heading", {
    name: messages.notification_add_email,
  });
  await expect(reminder).toBeInViewport();
  await page
    .getByText("Statement 19", { exact: true })
    .scrollIntoViewIfNeeded();
  const retry = page.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await expect(reminder).toBeInViewport();
  olderAvailable = true;
  await retry.click();
  await expect(page.getByText("Oldest statement")).toBeVisible();
  await expect(reminder).toBeInViewport();
  await page.setViewportSize({ width: 1100, height: 650 });
  await page
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  const refreshed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/notification/fetch") &&
      response.request().postData() === "{}",
  );
  await inboxLink.click();
  await refreshed;
  await expect(page.getByText("Statement 0", { exact: true })).toBeVisible();
  await expect(
    page.getByText(messages.notification_unread, { exact: true }),
  ).toHaveCount(0);
  expect(marks).toBe(1);
});
