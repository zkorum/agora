import { expect, type Page, test } from "@playwright/test";

import type {
  PostApiV1AuthSessionResponse,
  PostApiV1ConversationExportStatusResponse,
  PostApiV1ConversationPageFetchResponse,
  PostApiV1ConversationParticipantMappingReportResponse,
  PostApiV1NotificationInboxResponse,
} from "#lib/api/generated/types.gen.js";

import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import {
  expectBearerToken,
  mockSession,
  signedInSession,
} from "./scenarios/workspace-session.js";

const anonymousStatus = {
  kind: "visitor",
} satisfies PostApiV1AuthSessionResponse;

test("an older export notice opens the exact current receipt and checks Analysis and Download separately", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  const rows = Array.from({ length: 15 }, (_, index) => ({
    type: "export_started" as const,
    publicSlug: "district",
    slugId: `n${String(index)}`,
    isRead: true,
    createdAt: "2026-10-01T00:00:00Z",
    conversationTitle: "Neighbourhood",
    routeTarget: {
      type: "export" as const,
      conversationSlugId: "activity",
      exportSlugId: `r${String(index)}`,
    },
  }));
  await page.route("**/api/v1/notification/inbox", (route) =>
    route.fulfill({
      json: {
        notificationList: rows,
        stickyNotificationList: [],
      } satisfies PostApiV1NotificationInboxResponse,
    }),
  );
  const unexpected: string[] = [];
  let marks = 0;
  await page.route("**/api/v1/notification/inbox/mark-all-read", (route) => {
    expectBearerToken(route.request());
    marks++;
    return route.fulfill({ status: 200, body: "" });
  });
  await page.route("**/api/v1/conversation/export/**", (route) => {
    unexpected.push(route.request().url());
    return route.abort();
  });
  await page.route("https://files.example.org/**", (route) => {
    unexpected.push(route.request().url());
    return route.abort();
  });
  let canDownload = true;
  await page.route("**/api/v1/conversation/export/status", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ exportSlugId: "r14" });
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    return route.fulfill({
      json: {
        status: "completed",
        conversationSlugId: "activity",
        exportSlugId: "r14",
        createdAt: "2026-10-01T00:00:00Z",
        expiresAt,
        bundle: canDownload
          ? {
              fileName: "report.xlsx",
              fileSize: 128,
              downloadUrl: "https://files.example.org/report.xlsx",
              urlExpiresAt: expiresAt,
            }
          : undefined,
      } satisfies PostApiV1ConversationExportStatusResponse,
    });
  });
  let restricted = false;
  await page.route(
    "**/api/v1/conversation/participant/mapping/report",
    (route) => {
      expectBearerToken(route.request());
      expect(route.request().postDataJSON()).toMatchObject({
        conversationSlugId: "activity",
      });
      return route.fulfill({
        json: (restricted
          ? { kind: "restricted", reason: "facilitators_only" }
          : {
              kind: "report",
              isClosed: false,
              hasSurvey: false,
              checkpoints: [],
              analysisView: {
                requestedView: "facilitator_preference",
                canonicalView: "facilitator_preference",
                resolvedGroupCount: null,
                options: [],
              },
            }) satisfies PostApiV1ConversationParticipantMappingReportResponse,
      });
    },
  );
  await page.route(
    "**/api/v1/conversation/management/mapping/report",
    (route) => route.fulfill({ status: 403 }),
  );
  await page.route("**/api/v1/conversation/page/branded", (route) =>
    route.fulfill({
      json: {
        kind: "branded",
        conversation: {
          publicProjectSlug: "district",
          preModerationEnabled: false,
          participantStatements: { supported: true, enabled: true },
          conversationSlugId: "activity",
          presentation: {
            conversationType: "polis",
            votingPresentation: "list",
          },
          isClosed: false,
          projectTitle: "District",
          displayContent: {
            sourceVersion: "1b907977-39d3-4dcc-a528-7dfb0e1e0002",
            status: "available",
            mode: "original",
            content: { title: "Neighbourhood" },
            translationControl: null,
          },
        } satisfies PostApiV1ConversationPageFetchResponse,
      },
    }),
  );

  await page.goto("/fr/notifications");
  const trigger = page
    .getByRole("button", { name: fr.notification_export_started })
    .last();
  await trigger.focus();
  const scroll = () => page.locator("main").evaluate((main) => main.scrollTop);
  const top = await scroll();
  expect(top).toBeGreaterThan(0);
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: fr.conversation_export_details,
  });
  const analysis = dialog.getByRole("button", {
    name: fr.conversation_export_open_analysis,
  });
  await expect(
    dialog.getByText(fr.conversation_export_completed),
  ).toBeVisible();
  await expect(analysis).toBeVisible();
  await expect.poll(scroll).toBe(top);
  restricted = true;
  await analysis.click();
  await expect(analysis).toHaveCount(0);
  await expect(page).toHaveURL("/fr/notifications");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect.poll(scroll).toBe(top);

  restricted = false;
  await trigger.press("Space");
  await analysis.click();
  await expect(page).toHaveURL(
    "/fr/project/district/activity/activity?tab=analysis",
  );
  await expect(dialog.getByText("report.xlsx", { exact: true })).toBeVisible();
  await expect(analysis).toHaveCount(0);
  canDownload = false;
  await dialog.getByRole("button", { name: /report\.xlsx/ }).click();
  await expect(
    dialog.getByText(fr.conversation_export_no_bundle),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await expect(trigger).toBeFocused();
  await expect.poll(scroll).toBe(top);
  expect(unexpected).toEqual([]);
  expect(marks).toBe(1);
  expect(await page.pageErrors()).toEqual([]);
});

test("cancelling login on a private inbox bookmark keeps its address and makes no inbox request", async ({
  page,
}) => {
  const inboxRequests: string[] = [];
  await page.route("**/api/v1/notification/**", (route) => {
    inboxRequests.push(route.request().url());
    return route.abort();
  });
  await mockSession({ page, session: anonymousStatus });
  await page.goto("/notifications");
  const gate = page.getByRole("region", { name: messages.auth_login_required });
  const login = gate.getByRole("button", { name: messages.app_account_login });
  await login.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL("/notifications");
  await expect(login).toBeFocused();
  await expect(page.getByRole("link", { name: /Notifications/ })).toHaveCount(
    0,
  );
  expect(inboxRequests).toEqual([]);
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
    session: {
      kind: "guest",
      userId: "858c19ba-e150-48cc-8f07-55a4f23d4a0a",
    },
  });
  let marks = 0;
  await page.route("**/api/v1/notification/inbox/mark-all-read", (route) => {
    marks++;
    return route.fulfill({ status: 200, body: "" });
  });
  await page.route("**/api/v1/notification/inbox", (route) => {
    const body: unknown = route.request().postDataJSON();
    const older =
      typeof body === "object" && body !== null && "lastSlugId" in body;
    return route.fulfill({
      json: {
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
      } satisfies PostApiV1NotificationInboxResponse,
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
  await mockSession({ page, session: anonymousStatus });
  await page.clock.fastForward(31_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(page.getByText("Guest workspace export")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: messages.auth_login_required }),
  ).toBeVisible();
});

async function checkScrollTitle(page: Page) {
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
  await page.mouse.wheel(0, 200);
  await expect(compactTitle).toBeInViewport({ ratio: 1 });
  await expect(heading).not.toBeInViewport();
  await expect(reminder).toBeInViewport({ ratio: 1 });

  await banner
    .getByRole("button", { name: messages.app_nav_scroll_to_top })
    .press("Enter");
  await expect(heading).toBeInViewport();
  await expect(compactTitle).toBeHidden();
}

test("a live alert updates the workspace badge and shows the activity from the inbox", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  const delivery = Promise.withResolvers<string>();
  let available = false;
  await page.route("**/api/v1/realtime/stream", async (route) => {
    expectBearerToken(route.request());
    await route.fulfill({
      contentType: "text/event-stream",
      body: await delivery.promise,
    });
  });
  const notice = {
    type: "new_opinion",
    slugId: "notice",
    createdAt: "2026-10-01T00:00:00Z",
    isRead: false,
    conversationTitle:
      "Water storage in the Adour valley: managing seasonal shortages across farms and villages",
    username: "town_reader",
    message: "Collect rainwater",
    routeTarget: {
      type: "opinion",
      conversationSlugId: "water",
      opinionSlugId: "rain",
    },
  } satisfies PostApiV1NotificationInboxResponse["notificationList"][number];
  await page.route("**/api/v1/notification/inbox", (route) =>
    route.fulfill({
      json: {
        notificationList: available ? [notice] : [],
        stickyNotificationList: [],
      },
    }),
  );
  await page.route("**/api/v1/notification/inbox/mark-all-read", (route) =>
    route.fulfill({ status: 204 }),
  );
  const initial = page.waitForResponse("**/api/v1/notification/inbox");
  await page.goto("/projects");
  await initial;
  const link = page.getByRole("link", { name: /Notifications/ });
  await expect(link).toHaveAccessibleName("Notifications");
  available = true;
  delivery.resolve("event: notification\ndata: {}\n\n".repeat(3));
  await expect(link).toHaveAccessibleName("Notifications (1)");
  await link.click();
  await page.setViewportSize({ width: 360, height: 650 });
  const row = page.getByRole("article").filter({ hasText: notice.message });
  await expect(
    row.getByRole("img", { name: messages.project_detail_polis }),
  ).toBeVisible();
  const title = row.getByText(notice.conversationTitle);
  await expect(title).toHaveCSS("text-overflow", "ellipsis");
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  await expect(row.locator("time")).toBeInViewport({ ratio: 1 });
});

test("opening the inbox acknowledges regular alerts; the email reminder stays pinned through pagination and retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 650 });
  await mockSession({ page, session: signedInSession });
  const rows = Array.from(
    { length: 20 },
    (_, index) =>
      ({
        type: "opinion_vote",
        conversationTitle: "Local agriculture",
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
      }) satisfies PostApiV1NotificationInboxResponse["notificationList"][number],
  );
  let marks = 0;
  let olderAvailable = false;
  let olderReads = 0;
  const retryResponse = Promise.withResolvers<undefined>();
  let headAvailable = true;
  await page.route(
    "**/api/v1/notification/inbox/mark-all-read",
    async (route) => {
      expectBearerToken(route.request());
      marks++;
      await route.abort("connectionreset");
    },
  );
  await page.route("**/api/v1/notification/inbox", async (route) => {
    const body: unknown = route.request().postDataJSON();
    if (typeof body === "object" && body !== null && "lastSlugId" in body) {
      if (body.lastSlugId === "n19" && !olderAvailable) {
        await route.fulfill({ status: 503, body: "" });
        return;
      }
      olderReads++;
      const oldest = {
        ...rows[0],
        slugId: "oldest",
        message: olderReads === 1 ? "Oldest statement" : "Updated statement",
        isRead: true,
        createdAt: "2026-10-01T00:00:00Z",
      };
      await route.fulfill({
        json: {
          stickyNotificationList: [],
          notificationList: body.lastSlugId === "n19" ? [oldest] : [],
        } satisfies PostApiV1NotificationInboxResponse,
      });
      return;
    }
    if (!headAvailable) {
      await route.fulfill({ status: 503, body: "" });
      return;
    }
    if (olderReads) await retryResponse.promise;
    await route.fulfill({
      json: {
        nextCursor: "n19",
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
      } satisfies PostApiV1NotificationInboxResponse,
    });
  });
  await page.goto("/projects");
  const inboxLink = page.getByRole("link", { name: /Notifications/ });
  await expect(inboxLink).toHaveAccessibleName("Notifications (9+)");
  await inboxLink.click();
  await expect(page.getByText("Statement 0", { exact: true })).toBeVisible();
  await expect(page.getByText("Local agriculture").first()).toBeVisible();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Statement 0" })
      .getByRole("link"),
  ).toHaveAttribute("href", "/activity/activity?opinion=s0");
  await expect.poll(() => marks).toBe(1);
  await expect(inboxLink).toHaveAccessibleName("Notifications (1)");
  await checkScrollTitle(page);
  await page.setViewportSize({ width: 390, height: 650 });
  await checkScrollTitle(page);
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
  await retry.press("Enter");
  await expect(page.getByText("Oldest statement")).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Oldest statement" }),
  ).toBeFocused();
  await expect(reminder).toBeInViewport();
  await page.setViewportSize({ width: 1100, height: 650 });
  await page
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page).toHaveURL("/manage");
  headAvailable = false;
  await inboxLink.click();
  const loadError = page.getByText(messages.notification_load_error);
  await expect(loadError).toBeVisible();
  await expect(page.getByText("Oldest statement")).toBeVisible();
  expect(olderReads).toBe(1);
  headAvailable = true;
  await retry.click();
  await expect(retry).toHaveAttribute("aria-busy", "true");
  retryResponse.resolve(undefined);
  await expect(loadError).toHaveCount(0);
  await expect(page.getByText("Statement 0", { exact: true })).toBeVisible();
  await expect(
    page.getByText(messages.notification_unread, { exact: true }),
  ).toHaveCount(0);
  await page.getByText("Oldest statement").scrollIntoViewIfNeeded();
  await expect(page.getByText("Updated statement")).toBeInViewport();
  expect(olderReads).toBe(2);
  expect(marks).toBe(1);
});
