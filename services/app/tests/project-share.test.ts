import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import type {
  PostApiV1ProjectManagementShareListingData,
  PostApiV1ProjectManagementShareReadResponse,
} from "../src/lib/api/generated/types.gen.js";
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

test("project Share copies only participant addresses and checks a lost listing reply without replay", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await provisionSignedInDevice(page);
  const projectSlugId = "qB-lWum";
  const title = "Neighbourhood garden";
  const publicSlug = "neighbourhood-garden";
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            title,
            projectSlugId,
            access: "managing",
            directoryVisibility: "unlisted",
            managingOrganizationNames: [],
            managementOrganizationSlugIds: ["test-organization-slug"],
            conversationCount: 0,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/project/management/overview", (route) =>
    route.fulfill({
      json: { title, draftCount: 0, publishedCount: 0, conversations: [] },
    }),
  );
  let project: PostApiV1ProjectManagementShareReadResponse = {
    shareable: true,
    projectSlugId,
    directoryVisibility: "unlisted",
  };
  const changes: unknown[] = [];
  let readsAfterLastWrite = 0;
  await page.route("**/api/v1/project/management/share/read", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ projectSlugId });
    if (changes.length > 0) readsAfterLastWrite += 1;
    return route.fulfill({ json: project });
  });
  await page.route("**/api/v1/project/management/share/listing", (route) => {
    expectBearerToken(route.request());
    const change: unknown = route.request().postDataJSON();
    changes.push(change);
    readsAfterLastWrite = 0;
    project = {
      shareable: true,
      projectSlugId,
      publicSlug: changes.length === 1 ? publicSlug : "new-address",
      directoryVisibility: changes.length < 3 ? "listed" : "unlisted",
    };
    return route.abort("connectionreset");
  });
  const managementPath = `/manage/project/${projectSlugId}`;
  await page.goto(managementPath);
  const share = page
    .getByRole("main")
    .getByRole("button", { name: messages.project_detail_share, exact: true });
  const popover = page.getByRole("dialog");
  const publishTab = popover.getByRole("tab", {
    name: messages.project_workspace_publish_tab,
  });
  const copy = popover.getByRole("button", {
    name: messages.project_workspace_copy_link,
    exact: true,
  });
  const readClipboard = async () =>
    await page.evaluate(() => navigator.clipboard.readText());
  const projectBase = `${new URL(page.url()).origin}/project`;
  const invitation = `${projectBase}/p_${projectSlugId}`;

  await share.press("Enter");
  await popover
    .getByRole("button", { name: messages.project_workspace_invitation_link })
    .click();
  await copy.click();
  await expect(share).toBeFocused();
  expect(await readClipboard()).toBe(invitation);
  expect(changes).toEqual([]);

  await share.press("Enter");
  await publishTab.click();
  await popover
    .getByRole("textbox", { name: messages.project_workspace_public_address })
    .fill(publicSlug);
  await popover
    .getByRole("button", {
      name: messages.project_workspace_publish,
      exact: true,
    })
    .click();
  const unpublish = popover.getByRole("button", {
    name: messages.project_workspace_unpublish,
    exact: true,
  });
  await expect(unpublish).toBeVisible();
  expect(readsAfterLastWrite).toBeGreaterThan(0);

  await popover
    .getByRole("tab", { name: messages.project_detail_share })
    .click();
  await copy.click();
  await expect(share).toBeFocused();
  expect(await readClipboard()).toBe(`${projectBase}/${publicSlug}`);

  await share.press("Enter");
  await publishTab.click();
  const rename = popover.getByRole("button", {
    name: messages.project_workspace_rename,
  });
  await rename.click();
  await expect(
    popover.getByText(messages.project_workspace_rename_warning),
  ).toBeVisible();
  await popover.getByRole("textbox").fill("new-address");
  await expect(popover.getByText(`${projectBase}/new-address`)).toBeVisible();
  await expect(
    popover.getByRole("link", {
      name: messages.project_workspace_view_live_page,
    }),
  ).toHaveAttribute("href", `/project/${publicSlug}`);
  await rename.click();
  await expect(unpublish).toBeVisible();
  expect(readsAfterLastWrite).toBeGreaterThan(0);
  await unpublish.click();
  await expect(unpublish).toHaveCount(0);
  expect(readsAfterLastWrite).toBeGreaterThan(0);
  expect(changes).toEqual([
    { projectSlugId, change: { kind: "publish", publicSlug } },
    {
      projectSlugId,
      change: {
        kind: "rename",
        expectedPublicSlug: publicSlug,
        publicSlug: "new-address",
      },
    },
    { projectSlugId, change: { kind: "unpublish" } },
  ] satisfies PostApiV1ProjectManagementShareListingData["body"][]);
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();
  await expect(page).toHaveURL(managementPath);
});
