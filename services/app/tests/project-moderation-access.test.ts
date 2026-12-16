import { expect, test } from "@playwright/test";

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
  await expect(main.getByText(messages.project_create_not_found)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(privateReads).toEqual([]);
});
