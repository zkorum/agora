import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import type {
  PostApiV1ProjectManagementShareListingData,
  PostApiV1ProjectManagementShareListingResponse,
  PostApiV1ProjectManagementShareReadResponse,
  PostApiV1ProjectManagementSettingsGetResponse,
} from "../src/lib/api/generated/types.gen.js";
import {
  expectBearerToken,
  mockAutomaticProjectBanner,
  mockQuietWorkspace,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "qB-lWum";
const title = "Neighbourhood garden";
const publicSlug = "neighbourhood-garden";
const managementPath = `/manage/project/${projectSlugId}`;

async function prepareProject({
  page,
  directoryVisibility,
}: {
  page: Page;
  directoryVisibility: "listed" | "unlisted";
}) {
  await page.route("**/api/v1/**", (route) => route.abort());
  await provisionSignedInDevice(page);
  await mockQuietWorkspace(page);
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            title,
            projectSlugId,
            access: "managing",
            directoryVisibility,
            managingOrganizationNames: [],
            managementOrganizationSlugIds: ["test-organization-slug"],
            conversationCount: 0,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/project/management/navigation", (route) =>
    route.fulfill({ json: { title, access: "managing", conversations: [] } }),
  );
  await page.route("**/api/v1/project/management/overview", (route) =>
    route.fulfill({
      json: { title, draftCount: 0, publishedCount: 0, conversations: [] },
    }),
  );
  return page
    .getByRole("banner")
    .getByRole("button", { name: messages.project_detail_share, exact: true });
}

test("returning to an unlisted project dismisses its old public QR code", async ({
  page,
}) => {
  const share = await prepareProject({ page, directoryVisibility: "listed" });
  let listed = true;
  let reads = 0;
  await page.route("**/api/v1/project/management/share/read", (route) => {
    reads++;
    return route.fulfill({
      json: {
        shareable: true,
        projectSlugId,
        publicSlug,
        directoryVisibility: listed ? "listed" : "unlisted",
      } satisfies PostApiV1ProjectManagementShareReadResponse,
    });
  });
  await page.goto(managementPath);
  await share.press("Enter");
  await page
    .getByRole("button", { name: messages.project_workspace_show_qr_code })
    .click();
  const qr = page.getByRole("dialog", {
    name: messages.participant_share_qr_title,
  });
  await expect(qr.getByRole("img")).toBeVisible();
  expect(reads).toBe(1);
  listed = false;
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(qr).toBeHidden();
  await expect(share).toBeFocused();
  const toast = page.getByText(messages.project_share_changed);
  await expect(toast).toBeVisible();
  await share.press("Enter");
  await expect(
    page.getByText(messages.participant_share_project_invitation_notice),
  ).toBeVisible();
  expect(await toast.count()).toBe(0);
});

test("project sharing can undo listing changes, confirms renames and checks lost replies without replay", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const share = await prepareProject({ page, directoryVisibility: "unlisted" });
  await mockAutomaticProjectBanner(page);
  await page.route("**/api/v1/project/management/settings/get", (route) =>
    route.fulfill({
      json: {
        projectSlugId,
        projectTitle: title,
        body: "",
        editToken: "0".repeat(64),
        participationMode: "guest",
        preModerationEnabled: false,
        emailUpdatesEnabled: false,
        canConfigureEmailUpdates: true,
        contactRemovalBlocked: false,
        languageSettings: {
          dynamicTranslationEnabled: false,
          targetLanguageCodes: [],
        },
        surveyRevision: 0,
        surveyQuestionSlugIds: {},
      } satisfies PostApiV1ProjectManagementSettingsGetResponse,
    }),
  );
  await page.route("**/api/v1/conversation/draft/linked/sources", (route) =>
    route.fulfill({ json: { sources: [] } }),
  );
  let project: PostApiV1ProjectManagementShareReadResponse = {
    shareable: true,
    projectSlugId,
    directoryVisibility: "unlisted",
  };
  const changes: unknown[] = [];
  const outcomes: (PostApiV1ProjectManagementShareListingResponse & {
    acknowledge?: boolean;
  })[] = [
    { directoryVisibility: "listed", publicSlug },
    { directoryVisibility: "unlisted", publicSlug, acknowledge: true },
    { directoryVisibility: "listed", publicSlug },
    { directoryVisibility: "listed", publicSlug: "new-address" },
    {
      directoryVisibility: "unlisted",
      publicSlug: "new-address",
      acknowledge: true,
    },
    { directoryVisibility: "listed", publicSlug: "new-address" },
    { directoryVisibility: "unlisted", publicSlug: "new-address" },
  ];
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
    const outcome = outcomes.shift();
    if (!outcome) throw new Error("Unexpected listing write");
    const { acknowledge, ...listing } = outcome;
    project = { shareable: true, projectSlugId, ...listing };
    return acknowledge
      ? route.fulfill({ json: listing })
      : route.abort("connectionreset");
  });
  await page.goto(managementPath);
  const popover = page.getByRole("dialog", {
    name: messages.project_workspace_share_title,
  });
  const shareTab = popover.getByRole("tab", {
    name: messages.project_detail_share,
    exact: true,
  });
  const publishTab = popover.getByRole("tab", {
    name: messages.project_workspace_publish_tab,
  });
  const livePage = popover.getByRole("link", {
    name: messages.project_workspace_view_live_page,
  });
  const copy = popover.getByRole("button", {
    name: messages.project_workspace_copy_link,
    exact: true,
  });
  const readClipboard = async () =>
    await page.evaluate(() => navigator.clipboard.readText());
  const projectBase = `${new URL(page.url()).origin}/project`;
  const invitation = `${projectBase}/p_${projectSlugId}`;
  const invitationNotice = popover.getByText(
    messages.participant_share_project_invitation_notice,
  );

  await share.press("Enter");
  await expect(shareTab).toBeFocused();
  await expect(invitationNotice).toBeVisible();
  await expect(livePage).toHaveAttribute("href", `/project/p_${projectSlugId}`);
  await expect(livePage).toHaveAttribute("target", "_blank");
  await expect(livePage).toHaveAttribute("rel", "noopener noreferrer");
  await copy.click();
  await expect(share).toBeFocused();
  expect(await readClipboard()).toBe(invitation);
  expect(changes).toEqual([]);

  await share.press("Enter");
  await publishTab.click();
  await popover
    .getByRole("textbox", { name: messages.project_workspace_public_address })
    .fill(publicSlug);
  const publish = popover.getByRole("button", {
    name: messages.project_workspace_publish,
    exact: true,
  });
  const notifications = page.getByRole("region", {
    name: messages.project_workspace_notifications,
    exact: true,
  });
  const undo = notifications.getByRole("button", {
    name: messages.project_workspace_undo,
    exact: true,
  });
  await publish.click();
  const unpublish = popover.getByRole("button", {
    name: messages.project_workspace_unpublish,
    exact: true,
  });
  await expect(unpublish).toBeVisible();
  expect(readsAfterLastWrite).toBeGreaterThan(0);
  await expect(notifications).toContainText(
    messages.project_workspace_published,
  );
  await undo.click();
  await expect(publish).toBeVisible();
  await publish.click();
  await expect(unpublish).toBeVisible();
  await expect(
    popover.getByRole("button", { name: messages.project_workspace_rename }),
  ).toHaveCount(0);
  await shareTab.click();
  await expect(livePage).toHaveAttribute("href", `/project/${publicSlug}`);
  await expect(invitationNotice).toHaveCount(0);
  await expect(
    popover.getByText(messages.project_workspace_invitation_link),
  ).toHaveCount(0);
  await copy.click();
  await expect(share).toBeFocused();
  expect(await readClipboard()).toBe(`${projectBase}/${publicSlug}`);

  const settingsOpener = page.getByRole("link", {
    name: messages.project_detail_settings,
    exact: true,
  });
  await settingsOpener.click();
  const settings = page.getByRole("dialog", {
    name: messages.project_detail_settings,
  });
  const links = settings.getByRole("button", {
    name: messages.management_link_and_slug,
  });
  await links.click();
  await expect(
    settings.getByRole("link", { name: `${projectBase}/${publicSlug}` }),
  ).toHaveAttribute("href", `/project/${publicSlug}`);
  await expect(settings.getByRole("link", { name: invitation })).toHaveCount(0);

  const rename = settings.getByRole("button", {
    name: messages.project_workspace_rename,
  });
  await rename.press("Enter");
  const input = settings.getByRole("textbox", {
    name: messages.project_workspace_public_address,
  });
  await expect(input).toBeFocused();
  await input.fill("new-address");
  await expect(settings.getByText(`${projectBase}/new-address`)).toBeVisible();
  await expect(
    settings.getByRole("link", {
      name: messages.project_workspace_view_live_page,
    }),
  ).toHaveAttribute("href", `/project/${publicSlug}`);
  await input.press("Enter");
  await expect(input).toBeFocused();
  await input.press("Tab");
  await expect(rename).toBeFocused();
  await rename.press("Enter");
  const confirmation = page.getByRole("dialog", {
    name: messages.project_workspace_rename_confirm_title,
  });
  await expect(
    confirmation.getByText(messages.project_workspace_rename_warning),
  ).toBeVisible();
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await confirmation
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  await expect(rename).toBeFocused();
  await expect(input).toHaveValue("new-address");
  expect(changes).toHaveLength(3);
  await rename.click();
  await confirmation
    .getByRole("button", {
      name: messages.project_workspace_rename,
      exact: true,
    })
    .click();
  await expect(
    settings.getByRole("link", { name: `${projectBase}/new-address` }),
  ).toHaveAttribute("href", "/project/new-address");
  await expect(rename).toBeFocused();
  expect(readsAfterLastWrite).toBeGreaterThan(0);
  await settings
    .getByRole("button", { name: messages.project_workspace_copy_link })
    .click();
  await expect.poll(readClipboard).toBe(`${projectBase}/new-address`);
  await page.keyboard.press("Escape");
  await expect(settingsOpener).toBeFocused();
  await share.press("Enter");
  await expect(livePage).toHaveAttribute("href", "/project/new-address");
  await publishTab.click();
  await unpublish.click();
  await expect(publish).toBeVisible();
  await expect(notifications).toContainText(
    messages.project_workspace_unpublished,
  );
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();
  await undo.press("Enter");
  await share.click();
  await expect(livePage).toHaveAttribute("href", "/project/new-address");
  await publishTab.click();
  await unpublish.click();
  await expect(unpublish).toHaveCount(0);
  expect(readsAfterLastWrite).toBeGreaterThan(0);
  await shareTab.click();
  await expect(livePage).toHaveAttribute("href", `/project/p_${projectSlugId}`);
  await expect(invitationNotice).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();

  await settingsOpener.click();
  await links.click();
  await expect(
    settings.getByText(messages.project_workspace_invitation_notice),
  ).toBeVisible();
  await expect(
    settings.getByRole("link", { name: invitation }),
  ).toHaveAttribute("href", `/project/p_${projectSlugId}`);
  await expect(
    settings.getByRole("link", { name: `${projectBase}/new-address` }),
  ).toHaveCount(0);
  await settings
    .getByRole("button", { name: messages.project_workspace_copy_link })
    .click();
  await expect.poll(readClipboard).toBe(invitation);
  expect(changes).toEqual([
    { projectSlugId, change: { kind: "publish", publicSlug } },
    { projectSlugId, change: { kind: "unpublish" } },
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
    { projectSlugId, change: { kind: "publish", publicSlug: "new-address" } },
    { projectSlugId, change: { kind: "unpublish" } },
  ] satisfies PostApiV1ProjectManagementShareListingData["body"][]);
  await page.keyboard.press("Escape");
  await expect(settingsOpener).toBeFocused();
  await expect(page).toHaveURL(managementPath);

  // Even if the participant read fails, mobile Back must return to Manage.
  await page.setViewportSize({ width: 390, height: 844 });
  await share.click();
  await expect(invitationNotice).toBeInViewport({ ratio: 1 });
  await livePage.click();
  await expect(page).toHaveURL(invitation);
  await page
    .getByRole("banner")
    .getByRole("link", { name: title, exact: true })
    .click();
  await expect(page).toHaveURL(managementPath);
  await expect(share).toBeVisible();
  await expect(popover).toBeHidden();
});
