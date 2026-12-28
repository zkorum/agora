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

test("the overview separates reviews from project groups and acknowledges only the activated summary version", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  const summary = {
    type: "activity_summary",
    kind: "contributions",
    slugId: "recent",
    createdAt: "2026-11-05T00:00:00Z",
    isRead: false,
    conversationSlugId: "water",
    conversationTitle: "Rain tanks",
    conversationType: "polis",
    count: 1,
    updatedCount: 0,
    username: "river",
    contributionSlugId: "tank",
    version: "version1",
  } satisfies PostApiV1NotificationInboxResponse["notificationList"][number];
  const rows = [
    summary,
    {
      ...summary,
      slugId: "other",
      conversationSlugId: "roads",
      conversationTitle: "Road repairs",
      createdAt: "2026-11-04T00:00:00Z",
      kind: "milestone",
      count: 10_000,
    },
    {
      ...summary,
      slugId: "mixed",
      conversationSlugId: "parks",
      conversationTitle: "Local parks",
      conversationType: "prioritizing",
      createdAt: "2026-11-03T00:00:00Z",
      count: 2,
      updatedCount: 3,
    },
    {
      ...summary,
      slugId: "single",
      conversationSlugId: "wells",
      conversationTitle: "Water wells",
      conversationType: "gathering",
      contributionSlugId: "spring",
      createdAt: "2026-11-02T12:00:00Z",
    },
    {
      ...summary,
      slugId: "choice",
      conversationSlugId: "pools",
      conversationTitle: "New pools",
      conversationType: "prioritizing",
      contributionSlugId: "swim",
      createdAt: "2026-11-02T08:00:00Z",
    },
    {
      type: "import_completed",
      slugId: "import",
      createdAt: "2026-11-02T00:00:00Z",
      isRead: true,
      routeTarget: {
        type: "import",
        importSlugId: "upload",
        conversationSlugId: "garden",
      },
      conversationTitle: "Garden plans",
    },
    {
      ...summary,
      kind: "review",
      slugId: "pending",
      conversationTitle: "Drainage",
      conversationSlugId: "drains",
      createdAt: "2026-11-01T00:00:00Z",
    },
  ] satisfies PostApiV1NotificationInboxResponse["notificationList"];
  const sources = rows.map(({ slugId }) =>
    slugId === "other"
      ? {
          slugId,
          projectSlugId: "north",
          publicSlug: "north-road",
          projectTitle: "North",
          canManage: false,
        }
      : {
          slugId,
          projectSlugId: "south",
          publicSlug: "south-bank",
          projectTitle: "South",
          canManage: true,
        },
  );
  await page.route("**/api/v1/notification/inbox", (route) => {
    const body: unknown = route.request().postDataJSON();
    const filtered =
      typeof body === "object" &&
      body !== null &&
      "search" in body &&
      body.search === "Drainage";
    return route.fulfill({
      json: {
        notificationList: filtered
          ? rows.filter((row) => row.slugId === "pending")
          : rows,
        sources,
        unreadCount: 8,
        stickyNotificationList: [],
      } satisfies PostApiV1NotificationInboxResponse,
    });
  });
  const marks: unknown[] = [];
  await page.route("**/api/v1/notification/inbox/mark-read", (route) => {
    expectBearerToken(route.request());
    marks.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto("/notifications");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("tab", { name: messages.notification_all }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(main.getByText("Reached 10K participants")).toBeVisible();
  const project = main.getByRole("button", { name: /South/ }).first();
  await project.press("Enter");
  await expect(project).toHaveAttribute("aria-expanded", "false");
  await expect(main.getByText("Local parks")).toHaveCount(0);
  await project.press("Space");
  const review = main.getByRole("article").filter({ hasText: "Drainage" });
  await expect(review.getByRole("link")).toHaveAttribute(
    "href",
    "/manage/activity/drains/moderation?filter=pending",
  );
  await expect(
    review.getByRole("button", { name: messages.notification_mark_one }),
  ).toHaveCount(0);
  const parks = main.getByRole("article").filter({ hasText: "Local parks" });
  await expect(parks.getByRole("link")).toHaveText(
    "2 new statements · 3 edited statements",
  );
  await expect(parks.getByRole("link")).toHaveAttribute(
    "href",
    "/manage/activity/parks/moderation?filter=visible",
  );
  await expect(
    page.getByRole("link", { name: /Notifications/ }),
  ).toHaveAccessibleName("Notifications (8)");
  await main.getByRole("button", { name: messages.notification_more }).click();
  await expect(
    main
      .getByRole("article")
      .filter({ hasText: "Water wells" })
      .getByRole("link"),
  ).toHaveAttribute(
    "href",
    "/manage/activity/wells/moderation?filter=visible#contribution-spring",
  );
  await expect(
    main
      .getByRole("article")
      .filter({ hasText: "New pools" })
      .getByRole("link"),
  ).toHaveAttribute(
    "href",
    "/manage/activity/pools/moderation?filter=visible#contribution-swim",
  );
  await expect(
    main
      .getByRole("article")
      .filter({ hasText: "Garden plans" })
      .getByRole("link"),
  ).toHaveAttribute("href", "/manage/activity/garden");
  await main.getByRole("button", { name: messages.notification_less }).click();
  await expect(main.getByText("New pools")).toHaveCount(0);
  const search = main.getByRole("searchbox", {
    name: messages.notification_search,
  });
  await search.fill("Drainage");
  await expect(main.getByRole("article")).toHaveCount(1);
  await expect(main.getByRole("article")).toContainText(
    "1 submission needs review",
  );
  await expect(
    main.getByRole("button", { name: messages.notification_mark_all }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Notifications (8)" }),
  ).toBeVisible();
  await search.clear();
  await expect(parks).toBeVisible();
  expect(marks).toEqual([]);
  const statement = main
    .getByRole("article")
    .filter({ hasText: "Rain tanks" })
    .getByRole("link");
  await expect(statement).toHaveAttribute(
    "href",
    "/project/south-bank/activity/water?opinion=tank",
  );
  await statement.press("Enter");
  await expect
    .poll(() => marks)
    .toEqual([{ slugId: "recent", version: "version1" }]);
});

test("one expansion scrolls through older project updates in place and Show less stops a pending read", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  await page.setViewportSize({ width: 390, height: 650 });
  const release = Promise.withResolvers<undefined>();
  const requests: string[] = [];
  await page.route("**/api/v1/notification/inbox", async (route) => {
    const body: unknown = route.request().postDataJSON();
    const cursor =
      typeof body === "object" && body && "lastSlugId" in body
        ? body.lastSlugId
        : undefined;
    if (typeof cursor === "string") {
      expect(body).toMatchObject({
        category: "projects",
        projectSlugId: "south",
      });
      requests.push(cursor);
      if (cursor === "older2") await release.promise;
    }
    const start = cursor === "older2" ? 40 : cursor === "older1" ? 20 : 0;
    const notificationList = Array.from({ length: 20 }, (_, i) => ({
      type: "activity_summary" as const,
      kind: "milestone" as const,
      slugId: `milestone:a${String(start + i)}`,
      createdAt: new Date(Date.UTC(2026, 10, 1, 0, -start - i)).toISOString(),
      isRead: false,
      conversationSlugId: `a${String(start + i)}`,
      conversationTitle: `Activity ${String(start + i)}`,
      conversationType: "polis" as const,
      count: 10,
      updatedCount: 0,
      version: "10",
    }));
    await route.fulfill({
      json: {
        notificationList,
        stickyNotificationList: [],
        unreadCount: 60,
        sources: notificationList.map(({ slugId }) => ({
          slugId,
          projectSlugId: "south",
          projectTitle: "South",
          canManage: true,
        })),
        projectPreviews: cursor
          ? undefined
          : [{ projectSlugId: "south", unreadCount: 60, nextCursor: "older1" }],
        nextCursor: cursor === "older1" ? "older2" : undefined,
      } satisfies PostApiV1NotificationInboxResponse,
    });
  });
  await page.goto("/notifications");
  const card = page.locator("[data-inbox-group]");
  const rows = card.getByRole("article");
  await expect(rows).toHaveCount(3);
  await card.getByRole("button", { name: messages.notification_more }).click();
  await expect(rows).toHaveCount(20);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows).toHaveCount(40);
  await rows.last().scrollIntoViewIfNeeded();
  await expect.poll(() => requests).toEqual(["older1", "older2"]);
  const less = card.getByRole("button", { name: messages.notification_less });
  await expect(less).toBeInViewport();
  await less.click();
  release.resolve(undefined);
  await expect(rows).toHaveCount(3);
  await expect(card.getByRole("button", { name: /South/ })).toBeFocused();
  await expect(
    page.getByRole("tab", { name: messages.notification_all }),
  ).toHaveAttribute("aria-selected", "true");
});

test("Personal uses the server category and offers a retry for an unavailable notice without a destination", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  const marks: unknown[] = [];
  const filters: boolean[] = [];
  await page.route("**/api/v1/notification/inbox", (route) => {
    const body: unknown = route.request().postDataJSON();
    const personal =
      typeof body === "object" &&
      body !== null &&
      "category" in body &&
      body.category === "personal";
    filters.push(personal);
    const read = marks.length === 2;
    return route.fulfill({
      json: {
        stickyNotificationList: [],
        unreadCount: read ? 0 : 1,
        notificationList: [
          {
            type: "opinion_unavailable",
            slugId: "gone",
            isRead: read,
            createdAt: "2026-11-01T00:00:00Z",
          },
        ],
      } satisfies PostApiV1NotificationInboxResponse,
    });
  });
  await page.route("**/api/v1/notification/inbox/mark-read", (route) => {
    marks.push(route.request().postDataJSON());
    return route.fulfill({ status: marks.length === 1 ? 400 : 204 });
  });
  await page.goto("/notifications");
  const main = page.getByRole("main");
  await main
    .getByRole("tab", {
      name: messages.notification_personal,
    })
    .click();
  await expect.poll(() => filters.at(-1)).toBe(true);
  await main
    .getByRole("button", { name: messages.notification_mark_one })
    .press("Enter");
  await expect(
    main.getByText(messages.notification_mark_read_error),
  ).toBeVisible();
  expect(marks).toEqual([{ slugId: "gone" }]);
  await main.getByRole("button", { name: messages.auth_retry }).click();
  await expect(
    main.getByRole("button", { name: messages.notification_mark_one }),
  ).toHaveCount(0);
  await main
    .getByRole("tab", { name: messages.notification_all, exact: true })
    .click();
  await expect(
    main.getByText(messages.participant_statement_unavailable),
  ).toBeVisible();
  await expect(
    main.getByRole("button", { name: messages.notification_mark_one }),
  ).toHaveCount(0);
  expect(marks).toEqual([{ slugId: "gone" }, { slugId: "gone" }]);
});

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
  await page.getByRole("tab", { name: fr.notification_personal }).click();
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
  expect(marks).toBe(0);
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

test("a known guest sees their private inbox only for the current identity without automatic acknowledgements", async ({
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
  await page.clock.fastForward(31_000);
  expect(marks).toBe(0);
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

test("the badge refreshes at invitation expiry without a stream event", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  await page.route("**/api/v1/realtime/stream", (route) =>
    route.fulfill({ status: 503, headers: { "Retry-After": "60" } }),
  );
  let reads = 0;
  await page.route("**/api/v1/notification/inbox", (route) => {
    reads++;
    return route.fulfill({
      json: {
        notificationList: [],
        stickyNotificationList: [],
        unreadCount: reads === 1 ? 1 : 0,
        refreshAfterMs: reads === 1 ? 1500 : undefined,
      } satisfies PostApiV1NotificationInboxResponse,
    });
  });
  await page.goto("/projects");
  const link = page.getByRole("link", { name: /Notifications/ });
  await expect(link).toHaveAccessibleName("Notifications (1)");
  await expect(link).toHaveAccessibleName("Notifications");
  expect(reads).toBe(2);
});

test("a burst of inbox changes refreshes only the badge until the inbox opens", async ({
  page,
}) => {
  await mockSession({ page, session: signedInSession });
  const delivery = Promise.withResolvers<string>();
  let available = false;
  await page.route("**/api/v1/realtime/stream", async (route) => {
    expectBearerToken(route.request());
    expect(route.request().headers()["x-agora-inbox"]).toBe("1");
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
  const requests: boolean[] = [];
  await page.route("**/api/v1/notification/inbox", (route) => {
    const body: unknown = route.request().postDataJSON();
    const badgeOnly =
      typeof body === "object" &&
      body !== null &&
      "badgeOnly" in body &&
      body.badgeOnly === true;
    requests.push(badgeOnly);
    return route.fulfill({
      json: {
        notificationList: available && !badgeOnly ? [notice] : [],
        unreadCount: available ? 1 : 0,
        stickyNotificationList: [],
      },
    });
  });
  await page.route("**/api/v1/notification/inbox/mark-all-read", (route) =>
    route.fulfill({ status: 204 }),
  );
  const initial = page.waitForResponse("**/api/v1/notification/inbox");
  await page.goto("/projects");
  await initial;
  const link = page.getByRole("link", { name: /Notifications/ });
  await expect(link).toHaveAccessibleName("Notifications");
  available = true;
  delivery.resolve(
    `event: connected\ndata: {"timestamp":1,"userId":"${signedInSession.userId}"}\n\n` +
      'event: inbox_changed\ndata: {"timestamp":1}\n\n'.repeat(20),
  );
  await expect(link).toHaveAccessibleName("Notifications (1)");
  expect(requests).toEqual([true, true]);
  await page.setViewportSize({ width: 360, height: 650 });
  const menu = page.getByRole("button", { name: messages.nav_open_menu });
  await expect(menu).toHaveAccessibleDescription("Notifications (1)");
  await menu.click();
  await link.click();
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
  expect(requests.at(-1)).toBe(false);
});

test("explicitly marking all survives a lost response; the email reminder stays pinned through pagination and retry", async ({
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
        numVotes: index === 0 ? 10_000 : 1,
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
        routeTarget: { ...rows[0].routeTarget, opinionSlugId: "oldest" },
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
        unreadCount: marks ? 0 : 20,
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
  expect(marks).toBe(0);
  await expect(
    page.getByText("10K people voted on your statement"),
  ).toBeVisible();
  await page.getByRole("tab", { name: messages.notification_personal }).click();
  await page
    .getByRole("button", { name: messages.notification_mark_all })
    .click();
  await expect.poll(() => marks).toBe(1);
  await expect(inboxLink).toHaveAccessibleName("Notifications");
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
    page
      .getByRole("article")
      .getByText(messages.notification_unread, { exact: true }),
  ).toHaveCount(0);
  await page.getByText("Oldest statement").scrollIntoViewIfNeeded();
  await expect(page.getByText("Updated statement")).toBeInViewport();
  expect(olderReads).toBe(2);
  expect(marks).toBe(1);
});
