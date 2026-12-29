import { expect, type Route, test } from "@playwright/test";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";

import type {
  PostApiV1ConversationDraftLinkedSourcesResponse,
  PostApiV1ConversationManagementModerationFeedResponse,
  PostApiV1ConversationManagementQvSetupResponse,
  PostApiV1ConversationManagementSurveyGetResponse,
  PostApiV1ProjectManagementNavigationResponse,
} from "../src/lib/api/generated/types.gen.js";
import messages from "../messages/en.json" with { type: "json" };
import { observeApi } from "./scenarios/observe-api.js";
import {
  expectBearerToken,
  mockManagedProject,
  mockQuietWorkspace,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const conversationSlugId = "qvParks";
const projectSlugId = "mEiwYH9";
const publicSlug = "town-planning";
const setupPath = `/manage/activity/${conversationSlugId}`;
const resolvePath = "**/conversation/management/resolve";
const setupReadPath = "**/conversation/management/qv/setup";
const sectionRequest = z.object({ section: z.string() });
const version = "a".repeat(64);
const original = "Where do you live?";
const correction = "What area do you live in?";
const concurrent = "Which area do you call home?";
const latest = "Which district do you live in?";

const publishedSetup = {
  conversationSlugId,
  projectSlugId,
  sourceVersion: "e6a558a1-656f-4352-bcff-7d37e9d68002",
  conversationTitle: "Park improvements",
  allowOpposition: true,
  isClosed: false,
  itemSet: { revision: 1, editing: { allowed: true }, items: [] },
  surveyConfig: null,
} satisfies PostApiV1ConversationManagementQvSetupResponse;

const projectNavigation = {
  access: "managing",
  publicSlug,
  directoryVisibility: "listed",
  title: "Town planning",
  conversations: [
    {
      conversationSlugId,
      isIndexed: false,
      shareWhenClosed: true,
      conversationType: "prioritizing",
      prioritizationMethod: "qv",
      status: "open",
      title: publishedSetup.conversationTitle,
    },
  ],
} satisfies PostApiV1ProjectManagementNavigationResponse;

function participation({
  isIndexed,
  shareWhenClosed,
}: {
  isIndexed: boolean;
  shareWhenClosed?: boolean;
}) {
  return {
    defaults: {
      preModerationEnabled: false,
      directoryVisibility: "listed",
      emailUpdatesEnabled: false,
      hasContactEmail: false,
      canConfigureEmailUpdates: true,
    },
    preferences: {
      conversationEmailUpdateEnabledOverride: null,
      isIndexed,
      shareWhenClosed,
    },
    choice: { participationModeSettingsSource: "project_inherited" },
    effectiveParticipationMode: "guest",
    projectParticipationMode: "guest",
    isLocked: false,
  };
}

function moderationFeed(revision?: string) {
  return {
    isQv: true,
    isClosed: false,
    reviews: [],
    submissions: [],
    changes: revision ? { revision } : undefined,
    published: {
      kind: "comparisons",
      title: publishedSetup.conversationTitle,
      canEditConversation: true,
      items: [],
    },
  } satisfies PostApiV1ConversationManagementModerationFeedResponse;
}

test.beforeEach(async ({ page }) => {
  // Keep unrelated workspace requests off the network; an actual 404 on
  // project navigation would revoke this synthetic manager's access.
  await page.route("**/api/v1/**", (route) => route.abort());
  await provisionSignedInDevice(page);
  await mockManagedProject({ page, projectSlugId });
  await page.route("**/api/v1/project/management/navigation", (route) =>
    route.fulfill({ json: projectNavigation }),
  );
  await page.route(resolvePath, (route) =>
    route.fulfill({ json: { method: "qv", projectSlugId } }),
  );
  await page.route("**/management/moderation/changes", (route) =>
    route.fulfill({ json: { count: 0, reported: 0 } }),
  );
  await page.route("**/management/moderation/feed", (route) =>
    route.fulfill({ json: moderationFeed() }),
  );
  await page.route(setupReadPath, (route) =>
    route.fulfill({ json: publishedSetup }),
  );
});

if (process.env.PROFILE_READS === "1") {
  for (const section of ["setup", "moderation"]) {
    test(`profile reads: QV ${section}`, async ({ page }) => {
      test.setTimeout(65_000);
      await mockQuietWorkspace(page);
      await page.route("**/management/moderation/feed", (route) =>
        route.fulfill({ json: moderationFeed("revision1") }),
      );
      await page.route("**/management/moderation/changes", (route) =>
        route.fulfill({ json: { count: 0, reported: 0, changed: false } }),
      );
      await page.route("**/api/v1/project/management/navigation", (route) =>
        route.fulfill({ json: projectNavigation }),
      );
      await page.route("**/api/v1/conversation/draft/linked/sources", (route) =>
        route.fulfill({
          json: {
            sources: [],
          } satisfies PostApiV1ConversationDraftLinkedSourcesResponse,
        }),
      );
      await observeApi({
        page,
        phase: `${section}/open`,
        async run() {
          await page.goto(
            section === "setup" ? setupPath : `${setupPath}/moderation`,
          );
          await expect(
            page.getByRole("button", { name: messages.refresh, exact: true }),
          ).toBeEnabled();
        },
      });
      const reads = await observeApi({
        page,
        phase: `${section}/idle-32s`,
        run: () => wait(32_000),
      });
      expect(reads.has("/api/v1/conversation/management/qv/results")).toBe(
        false,
      );
    });
  }
}

test("manual Moderation refresh replaces the revision and resumes change checks", async ({
  page,
}) => {
  let reads = 0;
  await page.route("**/management/moderation/feed", (route) =>
    route.fulfill({ json: moderationFeed(`revision${String(++reads)}`) }),
  );
  await page.route("**/management/moderation/changes", (route) => {
    const { sinceRevision } = z
      .object({ sinceRevision: z.string().optional() })
      .parse(route.request().postDataJSON());
    return route.fulfill({
      json: { count: 0, reported: 0, changed: sinceRevision === "revision1" },
    });
  });
  await page.goto(`${setupPath}/moderation`);
  const changed = page.getByRole("button", {
    name: messages.submission_refresh_changes,
  });
  await expect(changed).toBeVisible();
  expect(reads).toBe(1);
  const nextCheck = page.waitForRequest(
    (request) =>
      request.url().endsWith("/moderation/changes") &&
      request.postData()?.includes("revision2") === true,
  );
  await page
    .getByRole("button", { name: messages.refresh, exact: true })
    .press("Enter");
  await nextCheck;
  await expect(changed).toBeHidden();
  expect(reads).toBe(2);
});

test("a malformed Setup refresh offers Retry without losing staged items", async ({
  page,
}) => {
  await page.goto(setupPath);
  const refresh = page.getByRole("button", {
    name: messages.refresh,
    exact: true,
  });
  await expect(refresh).toBeEnabled();
  const setupRead = page.waitForResponse(setupReadPath);
  await refresh.press("Enter");
  await setupRead;
  await page
    .getByRole("button", { name: messages.authoring_add_statement })
    .click();
  const dialog = page.getByRole("dialog");
  const proposal = "Plant shade trees";
  await dialog.getByRole("textbox").fill(proposal);
  await dialog
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  const undo = page.getByRole("button", {
    name: `${messages.published_activity_review_undo} · ${proposal}`,
  });
  await expect(undo).toBeVisible();
  await expect(refresh).toBeDisabled();
  await page.route(setupReadPath, (route) => route.fulfill({ json: {} }), {
    times: 1,
  });
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  const retry = page.getByRole("button", {
    name: messages.auth_retry,
    description: messages.participant_conversation_load_error,
    exact: true,
  });
  await expect(retry).toBeVisible();
  await expect(undo).toBeVisible();
  await retry.click();
  await expect(retry).toBeHidden();
  await expect(undo).toBeVisible();
});

test("published Preview preserves the frame on refresh but replaces changed content and retires on denial", async ({
  page,
}) => {
  const contextPath = "**/management/preview/context";
  const visibility = Promise.withResolvers<undefined>();
  let delivered = false;
  await page.route(
    `**/realtime/stream*conversationSlugId=${conversationSlugId}*`,
    async (route) => {
      await visibility.promise;
      if (delivered) return route.fulfill({ status: 204 });
      delivered = true;
      await route.fulfill({
        contentType: "text/event-stream",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: `event: conversation_results_visibility_updated\ndata: ${JSON.stringify({ conversationSlugId, timestamp: Date.now() })}\n\n`,
      });
    },
  );
  const release = Promise.withResolvers<undefined>();
  let title = publishedSetup.conversationTitle;
  let delayed = false;
  await page.route(contextPath, async (route) => {
    if (delayed) await release.promise;
    return route.fulfill({
      json: {
        linkedGathering: false,
        project: {
          title: "Town planning",
          preModerationEnabled: false,
          emailUpdatesEnabled: false,
          attributions: [],
        },
        emailUpdatesEnabled: false,
        participation: participation({ isIndexed: true }),
      },
    });
  });
  await page.route("**/management/survey/get", (route) =>
    route.fulfill({
      json: {
        projectSlugId,
        access: "edit",
        version,
        confirmed: false,
        affectsVotes: true,
        semanticVersions: {},
        surveyConfig: null,
      } satisfies PostApiV1ConversationManagementSurveyGetResponse,
    }),
  );
  await page.route("**/conversation/page/fetch", (route) =>
    route.fulfill({
      json: {
        preModerationEnabled: false,
        participantStatements: { supported: false },
        conversationSlugId,
        presentation: {
          conversationType: "prioritizing",
          prioritizationType: "qv",
          creditPricing: "quadratic",
          allowOpposition: true,
        },
        isClosed: false,
        displayContent: {
          sourceVersion: publishedSetup.sourceVersion,
          status: "available",
          mode: "original",
          content: { title },
          translationControl: null,
        },
      },
    }),
  );
  await page.route("**/prioritization/items/fetch", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  const reports: string[] = [];
  await page.route("**/participant/{qv/results,survey/report}", (route) => {
    const request = route.request();
    expect(request.frame()).toBe(page.mainFrame());
    expect(request.headers().authorization).toBeUndefined();
    reports.push(new URL(request.url()).pathname);
    if (reports.length === 1) return route.fulfill({ json: {} });
    return route.fulfill({
      json: {
        status: "restricted",
        reason: reports.length === 3 ? "facilitators_only" : "while_closed",
      },
    });
  });
  await page.goto(setupPath);
  await page
    .getByRole("button", { name: messages.activity_preview_title, exact: true })
    .click();
  const frame = page.locator("iframe");
  const practice = frame.contentFrame();
  await expect(
    practice.getByText(title, { exact: true }).first(),
  ).toBeVisible();
  const originalFrame = page
    .frames()
    .find((entry) => entry.url().endsWith("/activity-preview"));
  expect(reports).toEqual([]);
  await practice
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  const retry = practice.getByRole("button", {
    name: messages.auth_retry,
    exact: true,
  });
  await expect(retry).toBeVisible();
  const resultsPath = "/api/v1/conversation/participant/qv/results";
  expect(reports).toEqual([resultsPath]);
  await retry.click();
  await expect(practice.getByText(messages.qv_analysis_open)).toBeVisible();
  expect(reports).toEqual([resultsPath, resultsPath]);
  visibility.resolve(undefined);
  await expect(
    practice.getByText(messages.qv_analysis_facilitators_only),
  ).toBeVisible();
  await practice
    .getByRole("tab", { name: messages.app_nav_participate })
    .click();
  await practice
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  await expect(practice.getByText(messages.qv_analysis_open)).toBeVisible();
  expect(originalFrame?.isDetached()).toBe(false);
  const refresh = () =>
    page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  delayed = true;
  const started = page.waitForRequest(contextPath);
  const finished = page.waitForResponse(contextPath);
  try {
    await refresh();
    await started;
    expect(originalFrame?.isDetached()).toBe(false);
  } finally {
    delayed = false;
    release.resolve(undefined);
  }
  await (await finished).finished();
  expect(originalFrame?.isDetached()).toBe(false);
  let contextAvailable = false;
  await page.route(contextPath, (route) =>
    contextAvailable ? route.fallback() : route.fulfill({ status: 503 }),
  );
  await refresh();
  const stale = page.getByText(messages.activity_preview_refresh_failed);
  await expect(stale).toBeVisible();
  expect(originalFrame?.isDetached()).toBe(false);
  const dialog = page.getByRole("dialog", {
    name: messages.activity_preview_title,
  });
  contextAvailable = true;
  await dialog
    .getByRole("button", { name: messages.auth_retry })
    .press("Enter");
  await expect(stale).toBeHidden();
  await expect(
    dialog.getByRole("button", { name: messages.activity_preview_exit }),
  ).toBeFocused();
  expect(originalFrame?.isDetached()).toBe(false);
  title = "New park improvements";
  await refresh();
  await expect(
    practice.getByText(title, { exact: true }).first(),
  ).toBeVisible();
  expect(originalFrame?.isDetached()).toBe(true);
  await page.route(contextPath, (route) => route.fulfill({ status: 403 }));
  await refresh();
  await expect(frame).toHaveCount(0);
  expect(reports).toEqual([resultsPath, resultsPath, resultsPath, resultsPath]);
});

test("activity Share confirms the live status by read and prefers the custom activity link", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const writes: string[] = [];
  let isClosed = false;
  let offline = false;
  let visibilityUnavailable = true;
  await page.route("**/management/participation-mode/get", (route) =>
    route.fulfill({ json: participation({ isIndexed: false }) }),
  );
  await page.route("**/management/qv/results-visibility/get", (route) =>
    visibilityUnavailable
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: { visibility: "facilitators_only" } }),
  );
  await page.route(setupReadPath, (route) =>
    offline
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: { ...publishedSetup, isClosed } }),
  );
  await page.route("**/api/v1/conversation/{open,close}", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ conversationSlugId });
    isClosed = route.request().url().endsWith("/close");
    writes.push(isClosed ? "close" : "open");
    offline = isClosed;
    return isClosed
      ? route.abort("connectionreset")
      : route.fulfill({ json: { success: true } });
  });
  await page.goto(`${setupPath}?from=management`);
  const share = page.getByRole("banner").getByRole("button", {
    name: messages.project_detail_share,
    exact: true,
  });
  const menu = page.getByRole("dialog", {
    name: messages.project_detail_share,
    exact: true,
  });
  const accepting = menu.getByRole("switch", {
    name: messages.activity_accepting,
  });
  const notices = page.getByRole("region", {
    name: messages.project_workspace_notifications,
  });
  await expect(share).toHaveAccessibleDescription(
    messages.conversation_status_open,
  );
  await share.press("Enter");
  await expect(accepting).toBeFocused();
  await expect(accepting).toBeChecked();
  await accepting.press("Space");
  const confirmation = page.getByRole("dialog", {
    name: messages.project_conversation_close_title,
  });
  const confirm = confirmation.getByRole("button", {
    name: messages.project_conversation_actions_close,
    exact: true,
  });
  await expect(
    confirmation.getByText(publishedSetup.conversationTitle),
  ).toBeVisible();
  await expect(
    confirmation.getByText(messages.project_conversation_close_description),
  ).toBeVisible();
  await expect(
    confirmation.getByText(messages.project_conversation_visibility_error),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  expect(writes).toEqual([]);
  visibilityUnavailable = false;
  await confirmation.getByRole("button", { name: messages.auth_retry }).click();
  await expect(confirm).toBeEnabled();
  await expect(
    confirmation.getByText(messages.project_conversation_close_project_page),
  ).toBeVisible();
  await expect(
    confirmation.getByText(messages.project_conversation_close_results),
  ).toHaveCount(0);
  await confirm.click();
  await expect(share).toBeFocused();
  await expect(notices).toContainText(messages.settings_change_unconfirmed);
  await share.press("Enter");
  await expect(accepting).toHaveCount(0);
  offline = false;
  await menu
    .getByRole("button", { name: messages.project_create_check_again })
    .click();
  await expect(menu).toBeHidden();
  await expect(share).toBeFocused();
  await expect(notices).toContainText(
    messages.project_conversation_actions_closed,
  );
  await expect(share).toHaveAccessibleDescription(
    messages.conversation_status_closed,
  );
  expect(writes).toEqual(["close"]);
  await share.click();
  await expect(accepting).not.toBeChecked();
  const branded = `/project/${publicSlug}/activity/${conversationSlugId}`;
  await expect(
    menu.getByRole("link", { name: messages.project_workspace_view_live_page }),
  ).toHaveAttribute("href", branded);
  await menu
    .getByRole("button", { name: messages.project_workspace_copy_link })
    .click();
  await expect(share).toBeFocused();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    new URL(branded, page.url()).href,
  );
  await share.click();
  await accepting.click();
  const reopen = page.getByRole("dialog", {
    name: messages.project_conversation_reopen_title,
  });
  await expect(
    reopen.getByText(messages.project_conversation_reopen_description),
  ).toBeVisible();
  await expect(
    reopen.getByText(messages.project_conversation_close_project_page),
  ).toHaveCount(0);
  await reopen
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(share).toBeFocused();
  expect(writes).toEqual(["close"]);
  await share.click();
  await accepting.click();
  await reopen
    .getByRole("button", {
      name: messages.project_conversation_actions_reopen,
      exact: true,
    })
    .click();
  await expect(share).toBeFocused();
  await expect(notices).toContainText(
    messages.project_conversation_actions_reopened,
  );
  await expect(share).toHaveAccessibleDescription(
    messages.conversation_status_open,
  );
  expect(writes).toEqual(["close", "open"]);
});

test("mobile Share opens discovery, shows the standalone activity link in Settings and returns focus", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 360, height: 740 });
  const delay = Promise.withResolvers<undefined>();
  await page.route("**/management/participation-mode/get", async (route) => {
    await delay.promise;
    return route.fulfill({ json: participation({ isIndexed: true }) });
  });
  await page.goto(`${setupPath}/moderation`);
  const share = page
    .getByRole("banner")
    .getByRole("button", { name: messages.project_detail_share, exact: true });
  await share.press("Enter");
  await page
    .getByRole("link", { name: messages.activity_visibility_settings })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  await expect(settings).toBeVisible();
  delay.resolve(undefined);
  const discovery = settings.getByRole("checkbox", {
    name: messages.conversation_settings_discovery,
  });
  await expect(discovery).toBeFocused();
  await expect(discovery).toBeInViewport();
  await expect(
    settings.getByRole("heading", { name: messages.project_address_links }),
  ).toBeVisible();
  const standalone = `/activity/${conversationSlugId}`;
  const url = new URL(standalone, page.url()).href;
  await expect(settings.getByRole("link", { name: url })).toHaveAttribute(
    "href",
    standalone,
  );
  const branded = `/project/${publicSlug}/activity/${conversationSlugId}`;
  await expect(
    settings.getByRole("link", { name: new URL(branded, page.url()).href }),
  ).toHaveAttribute("href", branded);
  await settings
    .getByRole("button", {
      name: `${messages.project_workspace_copy_link} · ${messages.project_address_permanent}`,
    })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(url);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`${setupPath}/moderation`);
  await expect(share).toBeFocused();
});

test("a mobile activity link keeps Settings open until staged edits are discarded", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/management/participation-mode/get", (route) =>
    route.fulfill({ json: participation({ isIndexed: true }) }),
  );
  await page.goto(setupPath);
  await page
    .getByRole("button", { name: messages.authoring_add_statement })
    .click();
  const editor = page.getByRole("dialog", {
    name: messages.authoring_add_statement,
  });
  await editor.getByRole("textbox").fill("Plant shade trees");
  await editor
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.conversation_settings_title })
    .click();
  const standalone = `/activity/${conversationSlugId}`;
  const link = page.getByRole("link", {
    name: new URL(standalone, page.url()).href,
  });
  const decision = page.getByRole("dialog", {
    name: messages.editor_discard_title,
  });
  await link.click();
  await decision
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(page).toHaveURL(`${setupPath}/settings`);
  await expect(link).toBeFocused();
  await link.click();
  await decision
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(page).toHaveURL(standalone);
});

test("project navigation keeps manager controls available when the project list fails", async ({
  page,
}) => {
  await page.route("**/project/management/list", (route) =>
    route.fulfill({ status: 503, headers: { "Retry-After": "30" } }),
  );
  let offline = false;
  await page.route("**/project/management/navigation", (route) =>
    offline
      ? route.fulfill({ status: 503, headers: { "Retry-After": "30" } })
      : route.fulfill({ json: projectNavigation }),
  );
  await page.goto(`${setupPath}/moderation`);
  await expect(
    page.getByRole("link", { name: messages.draft_preview_setup }),
  ).toHaveAttribute("href", setupPath);
  await expect(
    page.getByRole("link", { name: messages.conversation_settings_title }),
  ).toHaveAttribute("href", `${setupPath}/settings?from=moderation`);
  offline = true;
  await page.goto(`${setupPath}/settings?from=moderation`);
  const retry = page
    .getByRole("main")
    .getByRole("button", { name: messages.auth_retry, exact: true });
  await expect(retry).toBeVisible();
  offline = false;
  await retry.click();
  await expect(
    page.getByRole("dialog", { name: messages.conversation_settings_title }),
  ).toBeVisible();
});

test("a Setup denial overrides the manager listing on a Settings bookmark", async ({
  page,
}) => {
  await page.route(resolvePath, (route) => {
    const { section } = sectionRequest.parse(route.request().postDataJSON());
    return section === "setup"
      ? route.fulfill({ status: 403 })
      : route.fallback();
  });
  await page.goto(`${setupPath}/settings?from=moderation`);
  await expect(
    page.getByRole("heading", { name: messages.management_unavailable_title }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a manager can retry both Settings reads without leaving Moderation", async ({
  page,
}) => {
  let admissions = 0;
  let reads = 0;
  await page.route(resolvePath, (route) => {
    const { section } = sectionRequest.parse(route.request().postDataJSON());
    if (section === "setup" && ++admissions <= 2)
      return route.fulfill({ status: 503 });
    return route.fallback();
  });
  await page.route(setupReadPath, (route) =>
    ++reads <= 2 ? route.fulfill({ status: 503 }) : route.fallback(),
  );
  await page.goto(`${setupPath}/moderation`);
  const retry = page
    .getByRole("main")
    .getByRole("button", { name: messages.auth_retry, exact: true });
  await expect(retry).toBeVisible();
  await expect(
    page.getByText(messages.conversation_settings_load_error),
  ).toBeVisible();
  expect(admissions).toBe(2);
  expect(reads).toBe(0);
  await retry.click();
  await expect.poll(() => reads).toBe(2);
  await retry.click();
  await expect(
    page.getByRole("link", { name: messages.conversation_settings_title }),
  ).toHaveAttribute("href", `${setupPath}/settings?from=moderation`);
  await expect(retry).toBeHidden();
  await expect(page).toHaveURL(`${setupPath}/moderation`);
});

test("staged QV items survive a failed Moderation read while cached Setup refreshes", async ({
  page,
}) => {
  await page.goto(setupPath);
  const add = page.getByRole("button", {
    name: messages.authoring_add_statement,
  });
  await expect(add).toBeEnabled();
  await page
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page).toHaveURL("/manage");
  const refresh = Promise.withResolvers<undefined>();
  await page.route(resolvePath, async (route) => {
    const { section } = sectionRequest.parse(route.request().postDataJSON());
    if (section === "moderation") return route.fulfill({ status: 503 });
    await refresh.promise;
    return route.fallback();
  });
  try {
    await page.goBack();
    await add.click();
    const dialog = page.getByRole("dialog", {
      name: messages.authoring_add_statement,
    });
    const proposal = "Plant shade trees";
    await dialog.getByRole("textbox").fill(proposal);
    await dialog
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    const tabs = page.getByRole("navigation", {
      name: messages.draft_preview_sections,
    });
    await tabs.getByRole("link", { name: messages.opinion_feed_title }).click();
    await expect(
      page.getByText(messages.participant_conversation_load_error),
    ).toBeVisible();
    await tabs
      .getByRole("link", { name: messages.draft_preview_setup })
      .click();
    await expect(
      page.getByRole("button", {
        name: `${messages.published_activity_review_undo} · ${proposal}`,
      }),
    ).toBeVisible();
  } finally {
    refresh.resolve(undefined);
  }
});

for (const denied of ["section", "setup"]) {
  test(`a denied ${denied} read clears staged settings even if management access returns`, async ({
    page,
  }) => {
    await page.route("**/management/participation-mode/get", (route) =>
      route.fulfill({ json: participation({ isIndexed: true }) }),
    );
    await page.route("**/management/qv/plural/get", (route) =>
      route.fulfill({
        json: {
          revision: 1,
          sourceVersion: version,
          enabled: false,
          choices: [],
          availableSources: [],
          canSubmit: false,
        },
      }),
    );
    await page.goto(setupPath);
    const open = page.getByRole("link", {
      name: messages.conversation_settings_title,
    });
    await open.click();
    const settings = page.getByRole("dialog", {
      name: messages.conversation_settings_title,
    });
    const discovery = settings.getByRole("checkbox", {
      name: messages.conversation_settings_discovery,
    });
    const plural = settings.getByRole("switch", {
      name: messages.plural_voting,
    });
    const title = settings.getByRole("textbox", {
      name: messages.conversation_settings_name,
    });
    await title.fill("A staged title");
    await discovery.click();
    await plural.click();
    const done = settings.getByRole("button", {
      name: messages.authoring_done,
      exact: true,
    });
    await done.click();
    const staged = page.getByRole("banner").getByRole("button", {
      name: messages.project_survey_outer_save,
      exact: true,
    });
    await expect(staged).toBeEnabled();
    await expect(
      page.getByText(messages.plural_settings_preview),
    ).toBeVisible();
    const refresh = () =>
      page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    const discard = page.getByRole("dialog", {
      name: messages.editor_discard_title,
    });
    if (denied === "setup") {
      await page
        .getByRole("banner")
        .getByRole("button", { name: messages.editor_discard_changes })
        .click();
      await expect(discard).toBeVisible();
    }
    await page.route(
      denied === "section" ? resolvePath : setupReadPath,
      (route) => route.fulfill({ status: 403 }),
      { times: 1 },
    );
    if (denied === "section")
      await page
        .getByRole("link", {
          name: messages.draft_preview_analysis,
          exact: true,
        })
        .click();
    else await refresh();
    await expect(
      page.getByRole("heading", {
        name: messages.management_unavailable_title,
      }),
    ).toBeVisible();
    await expect(staged).toBeHidden();
    await expect(open).toBeHidden();
    await expect(discard).toBeHidden();
    if (denied === "section") await page.goBack();
    else await refresh();
    await expect(open).toBeVisible();
    await expect(staged).toBeHidden();
    await open.click();
    await expect(title).toHaveValue("Park improvements");
    await expect(discovery).toBeChecked();
    await expect(plural).not.toBeChecked();
    if (denied === "setup") {
      await title.fill("A new edit");
      await done.click();
      await expect(page).toHaveURL(setupPath);
      await expect(staged).toBeEnabled();
      await expect(discard).toBeHidden();
    }
  });
}

test("published QV reviews Settings together and confirms a lost save only by receipt", async ({
  page,
}) => {
  const source = {
    id: "garden01",
    title: "Garden ideas",
    conversationType: "polis",
  };
  await page.route(resolvePath, (route) =>
    route.fulfill({
      json: { method: "qv", projectSlugId, closableSource: source },
    }),
  );
  const legacySaves: string[] = [];
  await page.route(
    "**/management/{survey,participation-mode}/save",
    (route) => {
      legacySaves.push(route.request().url());
      return route.abort();
    },
  );
  let isIndexed = true;
  let shareWhenClosed = true;
  let participationReads = 0;
  await page.route("**/management/participation-mode/get", (route) => {
    participationReads++;
    return route.fulfill({
      json: participation({ isIndexed, shareWhenClosed }),
    });
  });

  const writes: string[] = [];
  const checks: string[] = [];
  let current = { questionText: original, version };
  const secondEdit = "Which district is your home in?";
  let conflicts = 0;
  let receiptAvailable = false;
  let surveyRefresh: "available" | "offline" | "retrying" = "available";
  const release = Promise.withResolvers<undefined>();
  await page.route(
    "**/api/v1/conversation/management/activity/save",
    async (route) => {
      const request = route.request();
      expectBearerToken(request);
      const body: unknown = request.postDataJSON();
      if (!conflicts) {
        expect(body).not.toHaveProperty("closeSourceConversationSlugId");
        expect(body).toMatchObject({
          survey: {
            expectedSurveyConfig: { questions: [{ questionText: concurrent }] },
            surveyConfig: { questions: [{ questionText: correction }] },
          },
        });
        expect(current.questionText).toBe(secondEdit);
        conflicts++;
        return route.fulfill({ status: 409, json: {} });
      }
      expect(body).toMatchObject({
        conversationSlugId,
        closeSourceConversationSlugId: source.id,
        method: "qv",
        participation: {
          choice: { participationModeSettingsSource: "project_inherited" },
          preferences: {
            changes: { isIndexed: false, shareWhenClosed: false },
          },
        },
        survey: {
          expectedSurveyConfig: {
            questions: [{ questionSlugId: "area", questionText: secondEdit }],
          },
          surveyConfig: {
            questions: [{ questionSlugId: "area", questionText: correction }],
          },
        },
      });
      writes.push(z.object({ saveId: z.uuid() }).parse(body).saveId);
      current = { questionText: correction, version: "b".repeat(64) };
      isIndexed = false;
      shareWhenClosed = false;
      await route.abort("connectionreset");
    },
  );
  await page.route(
    "**/api/v1/conversation/management/activity/outcome",
    async (route) => {
      const request = route.request();
      expectBearerToken(request);
      const { saveId } = z
        .strictObject({
          conversationSlugId: z.literal(conversationSlugId),
          saveId: z.uuid(),
        })
        .parse(request.postDataJSON());
      checks.push(saveId);
      await route.fulfill({
        json: { saved: receiptAvailable && saveId === writes[0] },
      });
    },
  );
  await page.route("**/management/survey/get", async (route) => {
    const request = route.request();
    expectBearerToken(request);
    expect(request.postDataJSON()).toEqual({ conversationSlugId });
    if (surveyRefresh === "offline") return route.fulfill({ status: 503 });
    if (surveyRefresh === "retrying") await release.promise;
    await route.fulfill({
      json: {
        projectSlugId,
        access: "edit",
        version: current.version,
        confirmed: false,
        affectsVotes: true,
        semanticVersions: { area: 3 },
        surveyConfig: {
          questions: [
            {
              questionSlugId: "area",
              questionText: current.questionText,
              questionType: "choice",
              isRequired: true,
              displayOrder: 0,
              choiceDisplay: "list",
              constraints: {
                type: "choice",
                minSelections: 1,
                maxSelections: 1,
              },
              isPublicAggregateSuppressionEnabled: true,
              options: [
                { optionSlugId: "north", optionText: "North", displayOrder: 0 },
                { optionSlugId: "south", optionText: "South", displayOrder: 1 },
              ],
            },
          ],
        },
      } satisfies PostApiV1ConversationManagementSurveyGetResponse,
    });
  });

  const survey = page.getByRole("region", {
    name: messages.activity_survey_title,
  });
  const edit = survey.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  const prompt = page.getByRole("textbox", { name: "Question 1" });
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  const done = settings.getByRole("button", {
    name: messages.authoring_done,
    exact: true,
  });
  const openSettings = page.getByRole("link", {
    name: messages.conversation_settings_title,
  });
  const discovery = settings.getByRole("checkbox", {
    name: messages.conversation_settings_discovery,
  });
  const sharing = settings.getByRole("checkbox", {
    name: messages.conversation_settings_share_when_closed,
  });
  // A manager landing directly on Moderation has no cached Setup admission.
  await page.goto(`${setupPath}/moderation`);
  await expect(
    page.getByRole("radio", { name: messages.abuse_reported }),
  ).toBeVisible();
  await openSettings.click();
  await expect(discovery).toBeChecked();
  await done.click();
  await expect(page).toHaveURL(`${setupPath}/moderation`);
  await expect(openSettings).toBeFocused();
  await page.goto(`${setupPath}/analysis?surveyQuestion=area&surveyVersion=3`);
  await expect(prompt).toHaveValue(original);
  await prompt.fill(correction);
  const surveyEditor = page.getByRole("dialog", {
    name: messages.activity_survey_title,
  });
  const previewSurvey = surveyEditor.getByRole("button", {
    name: messages.authoring_preview,
    exact: true,
  });
  await previewSurvey.click();
  const surveyPreview = page.getByRole("dialog", {
    name: messages.authoring_preview,
  });
  await expect(surveyPreview).toContainText(correction);
  await surveyPreview
    .getByRole("button", { name: messages.activity_preview_exit })
    .click();
  await expect(previewSurvey).toBeFocused();
  await expect(prompt).toHaveValue(correction);
  await page
    .getByRole("checkbox", { name: messages.survey_invalidate_question })
    .check();
  await surveyEditor
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await discovery.click();
  await expect(sharing).toBeChecked();
  await sharing.uncheck();
  await settings
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await done.click();
  await expect(page).toHaveURL(`${setupPath}/analysis`);
  await expect(openSettings).toBeFocused();
  // Staged settings belong to the whole activity, including report moderation.
  const discard = page.getByRole("dialog", {
    name: messages.editor_discard_title,
  });
  const tabs = page.getByRole("banner").getByRole("navigation", {
    name: messages.draft_preview_sections,
  });
  for (const [name, path] of [
    [messages.draft_preview_setup, ""],
    [messages.opinion_feed_title, "/moderation"],
    [messages.draft_preview_analysis, "/analysis"],
    [messages.draft_preview_setup, ""],
  ]) {
    const tab = tabs.getByRole("link", { name, exact: true });
    await tab.click();
    await expect(page).toHaveURL(`${setupPath}${path}`);
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(discard).toBeHidden();
    if (path === "/moderation") {
      const viewport = page.viewportSize();
      await page.setViewportSize({ width: 320, height: 568 });
      await openSettings.click();
      await expect(discovery).not.toBeChecked();
      await done.click();
      await expect(page).toHaveURL(`${setupPath}/moderation`);
      await expect(openSettings).toBeFocused();
      if (viewport) await page.setViewportSize(viewport);
    }
  }
  const backToProject = page.getByRole("banner").getByRole("link", {
    name: messages.participant_activity_back,
    exact: true,
  });
  await expect(backToProject).toHaveAttribute(
    "href",
    `/manage/project/${projectSlugId}`,
  );
  await backToProject.click();
  const keepEditing = discard.getByRole("button", {
    name: messages.editor_keep_editing,
  });
  await expect(keepEditing).toBeFocused();
  await keepEditing.click();
  await expect(page).toHaveURL(setupPath);
  await openSettings.click();
  await expect(discovery).not.toBeChecked();
  await expect(sharing).not.toBeChecked();
  await edit.click();
  await expect(prompt).toHaveValue(correction);
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(openSettings).toBeFocused();
  expect(writes).toHaveLength(0);
  const save = page.getByRole("button", {
    name: messages.project_survey_outer_save,
    exact: true,
  });
  const failSourceReview = (route: Route) => route.fulfill({ status: 503 });
  await page.route(resolvePath, failSourceReview);
  await save.click();
  const review = page.getByRole("dialog", {
    name: messages.activity_edit_review_title,
  });
  await expect(review).toContainText(messages.authoring_action_failed);
  expect(writes).toHaveLength(0);
  await page.unroute(resolvePath, failSourceReview);
  await review.getByRole("button", { name: messages.auth_retry }).click();
  await expect(review).toContainText(correction);
  const closeSource = review.getByRole("switch", {
    name: messages.linked_create_close_source.replace("{title}", source.title),
  });
  await expect(closeSource).toBeChecked();
  await closeSource.click();
  current = { questionText: concurrent, version: "d".repeat(64) };
  await review
    .getByRole("button", {
      name: `${messages.published_activity_review_undo} · ${messages.project_create_authentication}`,
    })
    .click();
  const conflict = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  await expect(conflict).toContainText(concurrent);
  await expect(conflict).toContainText(original);
  await expect(conflict).toContainText(correction);
  const apply = conflict.getByRole("button", {
    name: messages.editor_conflict_apply,
  });
  await expect(apply).toBeDisabled();
  await conflict
    .getByText(messages.editor_conflict_mine, { exact: true })
    .click();
  await apply.click();
  await expect(review).toContainText(correction);
  await expect(review).toContainText(messages.conversation_settings_discovery);
  await expect(review).toContainText(
    messages.conversation_settings_share_when_closed,
  );
  await expect(review).not.toContainText(
    messages.project_create_authentication,
  );
  expect(writes).toHaveLength(0);
  current = { questionText: secondEdit, version: "e".repeat(64) };
  const impact = page.getByRole("dialog", {
    name: messages.survey_impact_title,
  });
  await review
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await impact
    .getByRole("button", { name: messages.survey_impact_save })
    .click();
  await expect(conflict).toContainText(secondEdit);
  expect(conflicts).toBe(1);
  await expect(conflict).toContainText(correction);
  await expect(apply).toBeDisabled();
  await conflict
    .getByText(messages.editor_conflict_mine, { exact: true })
    .click();
  await apply.click();
  await expect(review).toContainText(correction);
  await expect(closeSource).not.toBeChecked();
  expect(writes).toHaveLength(0);
  await closeSource.click();
  await review
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(impact).toContainText(messages.survey_impact_activity);
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(1);
  await expect(impact).toContainText(correction);
  await page.goBack();
  const reviewSave = review.getByRole("button", {
    name: messages.conversation_settings_save,
  });
  await expect(reviewSave).toBeFocused();
  await reviewSave.click();
  expect(writes).toHaveLength(0);
  await impact
    .getByRole("button", { name: messages.survey_impact_save })
    .click();
  await expect(
    review.getByText(messages.published_comparison_save_unconfirmed),
  ).toBeVisible();
  await expect(
    review.getByRole("button", {
      name: messages.published_activity_review_undo,
    }),
  ).toHaveCount(0);
  expect(checks).toEqual(writes);

  // Another edit has superseded this one by the time the receipt arrives.
  current = { questionText: latest, version: "c".repeat(64) };
  receiptAvailable = true;
  // Once the server confirms the receipt, a failed refresh must retry only
  // the affected read, never the submission or the outcome check.
  surveyRefresh = "offline";
  const checkAgain = review.getByRole("button", {
    name: messages.org_check_again,
  });
  await checkAgain.click();
  await expect(
    review.getByText(messages.published_comparison_saved_refresh),
  ).toBeVisible();
  const confirmedParticipationReads = participationReads;
  surveyRefresh = "retrying";
  try {
    await checkAgain.press("Enter");
    await expect(checkAgain).toHaveAttribute("aria-busy", "true");
    await expect(checkAgain).toBeFocused();
  } finally {
    release.resolve(undefined);
  }
  await expect(review).toBeHidden();
  expect(participationReads).toBe(confirmedParticipationReads);
  await expect(save).toBeHidden();
  await openSettings.click();
  await edit.click();
  await expect(prompt).toHaveValue(latest);
  expect(legacySaves).toEqual([]);
  expect(writes).toHaveLength(1);
  expect(checks).toEqual([writes[0], writes[0]]);
});
