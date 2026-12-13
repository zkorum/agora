import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import type {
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
  const projectManagementSlugId = "qB-lWumbf9JzvJwk8sdBgQ";
  const project = {
    projectManagementSlugId,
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
    projectManagementSlugId: "tR4eeOTjts8T-Yin-MockQ",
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
    expect(route.request().postDataJSON()).toEqual({ projectManagementSlugId });
    return route.fulfill({
      json: {
        access: "moderating",
        title: project.title,
        conversations: [
          {
            title: "Public transport",
            conversationType: "polis",
            status: "closed",
            conversationSlugId: "budget01",
          },
        ],
      } satisfies PostApiV1ProjectManagementNavigationResponse,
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
  await page.goto(`/manage/project/${projectManagementSlugId}/settings`);
  await expect(main.getByText(messages.project_create_not_found)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(privateReads).toEqual([]);
});
