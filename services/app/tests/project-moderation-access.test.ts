import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import type {
  PostApiV1ConversationManagementModerationFeedResponse,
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

async function reviewContribution({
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
  await page.goto(`/manage/conversation/${conversationSlugId}/moderation`);
  const move = { name: messages.moderation_moderate, exact: true };
  await page.getByRole("article").getByRole("button", move).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill(reason);
  return { dialog, submit: dialog.getByRole("button", move) };
}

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
    isSeed: false,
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
    projectSlugId: "tR4eeOT",
    managementOrganizationSlugIds: ["test-organization-slug"],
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
  await main
    .getByRole("radio", { name: messages.project_list_managing })
    .click();
  await expect(moderated).toHaveCount(0);
  await main
    .getByRole("radio", { name: messages.project_list_moderating })
    .click();
  await expect(managed).toHaveCount(0);
  await moderated.press("Enter");
  await expect(
    main.getByRole("link", { name: "Public transport" }),
  ).toHaveAttribute("href", "/manage/conversation/budget01/moderation");
  await expect(
    main.getByText(messages.conversation_status_closed),
  ).toBeVisible();
  await expect(main.getByText(messages.project_detail_settings)).toHaveCount(0);
  await main.getByRole("link", { name: "Public transport" }).click();
  const retry = main.getByRole("button", { name: messages.auth_retry });
  const pending = main.getByRole("button", {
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
    main.getByRole("button", { name: messages.abuse_reported }),
  ).toBeVisible();
  await expect(pending).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: messages.conversation_settings_title }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: messages.draft_preview_setup }),
  ).toHaveCount(0);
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
