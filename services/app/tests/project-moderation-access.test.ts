import { expect, type Page, test } from "@playwright/test";

import {
  moderationDecision,
  moderationTarget,
} from "../../shared/src/types/participant-moderation.js";
import messages from "../messages/en.json" with { type: "json" };
import type {
  PostApiV1ConversationManagementModerationFeedResponse,
  PostApiV1ConversationPageFetchResponse,
  PostApiV1ProjectManagementListResponse,
  PostApiV1ProjectManagementNavigationResponse,
} from "../src/lib/api/generated/types.gen.js";
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const conversationSlugId = "parks01";
const contributionSlugId = "trees01";
const sourceVersion = "e6a558a1-656f-4352-bcff-7d37e9d68002";
const reason = "Duplicate suggestion";
const content = "More trees near schools";

async function openFeed({
  page,
  published,
}: {
  page: Page;
  published: PostApiV1ConversationManagementModerationFeedResponse["published"];
}) {
  await provisionSignedInDevice(page);
  await page.route("**/conversation/management/resolve", (route) =>
    route.fulfill({
      json: { method: published.kind, projectSlugId: "qB-lWum" },
    }),
  );
  await page.route("**/management/moderation/feed", (route) =>
    route.fulfill({
      json: {
        isQv: false,
        isClosed: false,
        submissions: [],
        reviews: [
          {
            contributionSlugId,
            sourceVersion,
            openCount: 0,
            hasHistory: false,
            canModerate: true,
            isSeed: false,
          },
        ],
        published,
      } satisfies PostApiV1ConversationManagementModerationFeedResponse,
    }),
  );
  await page.goto(`/manage/activity/${conversationSlugId}/moderation`);
}

async function reviewContribution({
  page,
  published,
}: Parameters<typeof openFeed>[0]) {
  await openFeed({ page, published });
  const name =
    published.kind === "gathering"
      ? messages.moderation_moderate_response
      : messages.moderation_moderate_statement;
  await page
    .getByRole("article")
    .getByRole("button", { name, exact: true })
    .click();
  const move = {
    name: published.kind === "gathering" ? name : messages.moderation_moderate,
    exact: true,
  };
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill(reason);
  return { dialog, submit: dialog.getByRole("button", move) };
}

test("a moderator can review a project, restrict future participation without moving content and recover a lost confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.route("**/api/v1/**", (route) => route.abort());
  let writes = 0;
  let decisionSlugId = "";
  let checks = 0;
  let lifted = false;
  const base = "**/management/moderation/participant";
  await page.route(`${base}/preview`, (route) => {
    expectBearerToken(route.request());
    const project =
      moderationTarget.parse(route.request().postDataJSON()).scope ===
      "project";
    return route.fulfill({
      json: {
        username: "river",
        revision: (project ? (writes ? "c" : "b") : "a").repeat(64),
        contributions: [
          {
            contributionSlugId,
            conversationTitle: "School grounds",
            text: content,
          },
          ...(project
            ? [
                {
                  contributionSlugId: "roads",
                  conversationTitle: "Roads",
                  text: "Reduce speed",
                },
              ]
            : []),
        ],
      },
    });
  });
  await page.route(`${base}/apply`, (route) => {
    expectBearerToken(route.request());
    writes++;
    const body = moderationDecision.parse(route.request().postDataJSON());
    expect(body).toMatchObject({
      conversationSlugId,
      contributionSlugId,
      scope: "project",
      restriction: "all",
      moveAll: false,
      reason: "spam",
      revision: (writes === 1 ? "b" : "c").repeat(64),
    });
    if (writes === 1) return route.fulfill({ status: 409 });
    decisionSlugId = body.decisionSlugId;
    return route.abort("connectionreset");
  });
  await page.route(`${base}/outcome`, (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({
      conversationSlugId,
      decisionSlugId,
    });
    return route.fulfill({ json: { confirmed: ++checks > 1 } });
  });
  await page.route(`${base}/list`, (route) =>
    route.fulfill({
      json: {
        restrictions: lifted
          ? []
          : [
              {
                restrictionSlugId: decisionSlugId,
                username: "river",
                scope: "project",
                restriction: "all",
                reason: "spam",
                explanation: "",
                moderator: "moderator",
                createdAt: "2026-05-12T12:00:00.000Z",
              },
            ],
      },
    }),
  );
  await page.route(`${base}/lift`, (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toMatchObject({
      conversationSlugId,
      restrictionSlugId: decisionSlugId,
    });
    lifted = true;
    return route.fulfill({ json: { confirmed: true } });
  });
  await openFeed({
    page,
    published: {
      kind: "comparisons",
      title: "School grounds",
      canEditConversation: false,
      items: [
        { itemSlugId: contributionSlugId, content, state: { kind: "visible" } },
      ],
    },
  });
  await page
    .getByRole("button", { name: messages.participant_moderation_title })
    .click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", {
    name: messages.auth_confirm,
    exact: true,
  });
  await expect(
    dialog.getByRole("radio", { name: messages.participant_moderation_none }),
  ).toBeChecked();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await dialog
    .getByText(messages.participant_moderation_project, { exact: true })
    .click();
  await dialog.getByText(messages.participant_moderation_review).click();
  await expect(dialog.getByText("Reduce speed")).toBeVisible();
  await dialog.getByRole("combobox").click();
  await page
    .getByRole("option", { name: messages.opinion_reason_spam })
    .click();
  await expect(confirm).toBeDisabled();
  await dialog
    .getByText(messages.participant_moderation_all, { exact: true })
    .click();
  await confirm.click();
  await expect(
    dialog.getByText(messages.participant_moderation_changed),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: messages.refresh, exact: true })
    .click();
  await expect(confirm).toBeDisabled();
  await expect(
    dialog.getByRole("radio", { name: messages.participant_moderation_none }),
  ).toBeChecked();
  expect(writes).toBe(1);
  await dialog
    .getByText(messages.participant_moderation_all, { exact: true })
    .click();
  await confirm.click();
  await expect(
    dialog.getByText(messages.settings_change_unconfirmed),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: messages.project_create_check_again })
    .click();
  await expect(dialog).toBeHidden();
  expect(writes).toBe(2);
  expect(checks).toBe(2);
  await page
    .getByRole("button", { name: messages.participant_moderation_restricted })
    .click();
  const lift = { name: messages.participant_moderation_lift };
  await page.getByRole("button", lift).click();
  await dialog.getByRole("button", lift).click();
  await expect(
    page.getByText(messages.participant_moderation_empty),
  ).toBeVisible();
  await expect(page.getByText(content)).toBeVisible();
});

test("a denied comparison confirmation retires the dialog and private feed", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) => route.abort());
  const { dialog, submit } = await reviewContribution({
    page,
    published: {
      kind: "comparisons",
      title: "School grounds",
      canEditConversation: false,
      items: [
        { itemSlugId: contributionSlugId, content, state: { kind: "visible" } },
      ],
    },
  });
  await page.route("**/comparisons/moderation/change", (route) =>
    route.fulfill({ json: { success: true } }),
  );
  await page.route("**/comparisons/moderation/list", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({
      conversationSlugId,
      itemSlugId: contributionSlugId,
    });
    return route.fulfill({ status: 403 });
  });
  await submit.click();
  await expect(
    page.getByRole("heading", { name: messages.management_unavailable_title }),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(content)).toHaveCount(0);
  await expect(page.getByText("School grounds")).toHaveCount(0);
});

test("Gathering checks a lost move reply without waiting for pre-write history", async ({
  page,
}) => {
  const fieldId = "79adaad5-29c8-4d3e-860f-1ec291faec2b";
  const answers = [{ fieldId, value: content }];
  const response = {
    responseSlugId: contributionSlugId,
    sourceVersion,
    isOwn: false,
    answers,
    displayContent: {
      sourceVersion,
      status: "available",
      mode: "original",
      content: { answers },
      translationControl: null,
    },
    savedAt: "2026-01-01T12:00:00.000Z",
  } as const;
  const stale = Promise.withResolvers<undefined>();
  let writes = 0;
  let reads = 0;
  await page.route("**/api/v1/**", (route) => route.abort());
  await page.route("**/gathering/response-history", async (route) => {
    expectBearerToken(route.request());
    reads++;
    if (!writes) {
      await stale.promise;
      return route.fulfill({ json: { versions: [response], moderation: [] } });
    }
    return route.fulfill({
      json: {
        versions: [{ ...response, moderation: "move" }],
        moderation: [
          { action: "move", reason, createdAt: "2026-01-02T12:00:00.000Z" },
        ],
      },
    });
  });
  const { dialog, submit } = await reviewContribution({
    page,
    published: {
      kind: "gathering",
      conversationTitle: "School grounds",
      responseFormat: [
        {
          fieldId,
          label: "Where is shade needed?",
          required: true,
          characterLimit: 160,
        },
      ],
      responseVisibility: "facilitators",
      allowNewResponses: true,
      isClosed: false,
      hasConfiguredSurvey: false,
      responses: [response],
    },
  });
  await page.route("**/gathering/moderate", (route) => {
    writes++;
    return route.abort("connectionreset");
  });
  try {
    await expect.poll(() => reads).toBe(1);
    await submit.click();
    await expect(dialog).toBeHidden();
    expect(reads).toBeGreaterThan(1);
    expect(writes).toBe(1);
  } finally {
    stale.resolve(undefined);
  }
});

test("a moderator can find closed activities but cannot open the project editor", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const projectSlugId = "qB-lWum";
  const project = {
    projectSlugId,
    title: "Budget consultation",
    directoryVisibility: "unlisted",
    access: "moderating",
    managingOrganizationNames: ["Town"],
    managementOrganizationSlugIds: [],
    conversationCount: 1,
  } satisfies PostApiV1ProjectManagementListResponse["projects"][number];
  const manager = {
    ...project,
    title: "Community garden",
    directoryVisibility: "listed",
    projectSlugId: "tR4eeOT",
    managementOrganizationSlugIds: ["testOrg"],
    access: "managing",
  } satisfies PostApiV1ProjectManagementListResponse["projects"][number];
  const privateReads: string[] = [];
  await page.route("**/api/v1/project/management/**", (route) => {
    privateReads.push(route.request().url());
    return route.fulfill({ status: 404 });
  });
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({ json: { projects: [manager, project] } }),
  );
  await page.route("**/api/v1/project/management/navigation", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ projectSlugId });
    return route.fulfill({
      json: {
        access: "moderating",
        title: project.title,
        conversations: [
          {
            title: "Public transport",
            conversationType: "prioritizing",
            prioritizationMethod: "qv",
            status: "closed",
            conversationSlugId: "budget01",
          },
        ],
      } satisfies PostApiV1ProjectManagementNavigationResponse,
    });
  });
  await page.route("**/conversation/management/**", (route) => {
    privateReads.push(route.request().url());
    return route.fulfill({ status: 403 });
  });
  await page.route("**/conversation/management/resolve", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({
      conversationSlugId: "budget01",
      section: "moderation",
    });
    return route.fulfill({ json: { method: "qv", projectSlugId } });
  });
  await page.route("**/management/moderation/changes", (route) =>
    route.fulfill({ json: { count: 0, reported: 0 } }),
  );
  const resume = Promise.withResolvers<undefined>();
  let failFeed = true;
  await page.route("**/management/moderation/feed", async (route) => {
    if (failFeed)
      return route.fulfill({ status: 503, headers: { "Retry-After": "30" } });
    await resume.promise;
    return route.fulfill({
      json: {
        isQv: true,
        isClosed: true,
        reviews: [],
        submissions: [],
        published: {
          kind: "comparisons",
          title: "Public transport",
          canEditConversation: false,
          items: [],
        },
      } satisfies PostApiV1ConversationManagementModerationFeedResponse,
    });
  });
  await page.goto("/manage");
  const main = page.getByRole("main");
  const moderated = main.getByRole("link", {
    name: project.title,
    exact: true,
  });
  const managed = main.getByRole("link", { name: manager.title, exact: true });
  await expect(moderated).toBeVisible();
  await expect(managed).toBeVisible();
  const filters = main.getByRole("button", {
    name: messages.collection_filters,
  });
  await filters.click();
  await page
    .getByRole("radio", { name: messages.project_list_managing })
    .click();
  await expect(moderated).toHaveCount(0);
  await expect(managed).toBeVisible();
  await page.getByRole("radio", { name: messages.collection_unlisted }).click();
  await expect(managed).toHaveCount(0);
  await expect(moderated).toHaveCount(0);
  await page
    .getByRole("radio", { name: messages.project_list_moderating })
    .click();
  await page.keyboard.press("Escape");
  await expect(filters).toBeFocused();
  await expect(moderated).toBeVisible();
  await expect(managed).toHaveCount(0);
  await moderated.press("Enter");
  await expect(
    main.getByRole("link", { name: "Public transport" }),
  ).toHaveAttribute("href", "/manage/activity/budget01/moderation");
  await expect(
    main.getByText(messages.conversation_status_closed),
  ).toBeVisible();
  await expect(main.getByText(messages.project_detail_settings)).toHaveCount(0);
  await main.getByRole("link", { name: "Public transport" }).click();
  const retry = main.getByRole("button", { name: messages.auth_retry });
  const pending = main.getByRole("radio", {
    name: messages.submission_pending,
  });
  await expect(retry).toBeVisible();
  await expect(pending).toHaveCount(0);
  failFeed = false;
  try {
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-busy", "true");
    await expect(retry).toBeFocused();
    await expect(pending).toHaveCount(0);
  } finally {
    resume.resolve(undefined);
  }
  await expect(main.getByText(messages.submission_no_results)).toBeVisible();
  await expect(
    main.getByRole("radio", { name: messages.abuse_reported }),
  ).toBeVisible();
  await expect(pending).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: messages.conversation_settings_title }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: messages.draft_preview_setup }),
  ).toBeDisabled();
  await expect(
    page.getByRole("link", { name: messages.opinion_feed_title, exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.route("**/conversation/page/fetch", (route) =>
    route.fulfill({
      json: {
        conversationSlugId: "budget01",
        isClosed: true,
        preModerationEnabled: false,
        participantStatements: { supported: false },
        presentation: {
          conversationType: "prioritizing",
          prioritizationType: "qv",
          creditPricing: "quadratic",
          allowOpposition: true,
        },
        displayContent: {
          sourceVersion,
          status: "available",
          mode: "original",
          content: { title: "Public transport" },
          translationControl: null,
        },
      } satisfies PostApiV1ConversationPageFetchResponse,
    }),
  );
  await page
    .getByRole("link", { name: messages.draft_preview_analysis })
    .click();
  await expect(page).toHaveURL("/activity/budget01?tab=analysis");
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.opinion_feed_title })
    .click();
  await expect(page).toHaveURL("/manage/activity/budget01/moderation");
  await page.goto("/manage/activity/budget01/settings?from=moderation");
  await expect(
    main.getByRole("heading", { name: messages.management_unavailable_title }),
  ).toBeVisible();
  await expect(main.getByText(messages.submission_no_results)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/manage/project/${projectSlugId}/settings`);
  await expect(
    main.getByRole("heading", { name: messages.management_unavailable_title }),
  ).toBeVisible();
  await expect(
    main.getByText(messages.management_unavailable_description),
  ).toBeVisible();
  await expect(page).toHaveURL(`/manage/project/${projectSlugId}/settings`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(privateReads).toEqual([]);
  await main
    .getByRole("link", { name: messages.management_go_to_projects })
    .press("Enter");
  await expect(page).toHaveURL("/manage");
  await expect(moderated).toBeVisible();
});
