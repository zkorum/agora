import { expect, type Page, test } from "@playwright/test";

import type {
  PostApiV1OrganizationProfileEditGetResponse,
  PostApiV1ProjectManagementAttributionsReadResponse as Credits,
  PostApiV1ProjectManagementOwnershipReadResponse as Ownership,
  PostApiV1ProjectManagementOwnershipSearchResponse,
  PostApiV1ProjectManagementSettingsGetResponse,
} from "#lib/api/generated/types.gen.js";

import m from "../messages/en.json" with { type: "json" };
import {
  expectBearerToken,
  mockManagedProject,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "qB-lWum";
const projectTitle = "Town planning";
const path = `/manage/project/${projectSlugId}/settings`;
const management = "**/api/v1/project/management";
const ownership = `${management}/ownership`;
const council = {
  organizationSlugId: "senderOrganization000A",
  organizationHandle: "river_council",
  name: "River Council",
};
const parks = {
  organizationSlugId: "senderOrganization000B",
  organizationHandle: "city_parks",
  name: "City Parks",
};
const offer = {
  invitationSlugId: "ownerInviteFixture000A",
  projectTitle,
  sender: parks,
  recipientEmail: "planner@example.org",
  createdAt: "2026-10-01T10:00:00.000Z",
  expiresAt: "2099-01-01T10:00:00.000Z",
};

async function mockProject({ page, saved }: { page: Page; saved: Ownership }) {
  await provisionSignedInDevice(page);
  await mockManagedProject({ page, projectSlugId });
  await page.route(`${management}/navigation`, (route) =>
    route.fulfill({
      json: { title: projectTitle, access: "managing", conversations: [] },
    }),
  );
  await page.route(`${management}/overview`, (route) =>
    route.fulfill({
      json: {
        title: projectTitle,
        draftCount: 0,
        publishedCount: 0,
        conversations: [],
      },
    }),
  );
  await page.route(`${management}/settings/get`, (route) =>
    route.fulfill({
      json: {
        projectSlugId,
        projectTitle,
        preModerationEnabled: false,
        body: "",
        editToken: "0".repeat(64),
        participationMode: "guest",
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
  await page.route(`${ownership}/read`, (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ projectSlugId });
    return route.fulfill({ json: saved });
  });
}

async function settings({ page, saved }: { page: Page; saved: Ownership }) {
  await mockProject({ page, saved });
  await page.goto(path);
  const section = page.getByRole("region", {
    name: m.project_create_owner_heading,
  });
  const invite = { name: m.project_ownership_invite_organization, exact: true };
  await expect(
    section.getByRole("list", { name: m.project_ownership_active }),
  ).toBeVisible();
  return {
    section,
    opener: section.getByRole("button", invite),
    dialog: page.getByRole("dialog", invite),
  };
}

test("public credits preview returns to the owners after clearing custom credits", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const imageUrl = new URL("/images/agora-logo-icon.svg", baseURL).href;
  const credits: Credits = {
    revision: "0".repeat(64),
    uploadsEnabled: false,
    attributions: ["Garden Club", "Library", "Museum", "School"].map(
      (displayName, i) => ({
        attributionSlugId: String(i).repeat(22),
        source: "external",
        role: "partner",
        defaultLanguageCode: "en",
        displayName,
        description: "",
        localizations: [],
        imageUrl,
      }),
    ),
  };
  await page.route(`${management}/attributions/read`, (route) =>
    route.fulfill({ json: credits }),
  );
  await page.route(`${management}/attributions/save`, (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ attributions: [] });
    credits.attributions = [];
    credits.revision = "1".repeat(64);
    return route.fulfill({ json: credits });
  });
  await mockProject({
    page,
    saved: {
      owners: [{ ...council, imageUrl }, parks],
      senderSlugIds: [council.organizationSlugId],
      invitations: [],
    },
  });
  const edit = page.getByRole("button", {
    name: m.project_workspace_edit_public_credits,
    exact: true,
  });
  const overview = page.getByRole("link", {
    name: m.project_summary_edit.replace("{field}", m.project_create_credits),
    exact: true,
  });
  await page.goto(`/manage/project/${projectSlugId}`);
  const managedBy = page.getByRole("link", {
    name: m.project_summary_edit.replace(
      "{field}",
      m.project_summary_managed_by,
    ),
    exact: true,
  });
  await expect(managedBy).toHaveAccessibleDescription("River Council +1");
  await managedBy.click({ position: { x: 5, y: 5 } });
  const ownerHeading = page.getByRole("heading", {
    name: m.project_create_owner_heading,
  });
  await expect(ownerHeading).toBeFocused();
  await expect(ownerHeading).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(managedBy).toBeFocused();
  await expect(overview).toHaveAccessibleDescription("Garden Club Partner +3");
  await overview.press("Enter");
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAccessibleDescription("Garden Club +3");
  await expect(edit.locator("img")).toHaveCount(3);
  await edit.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: m.project_workspace_edit_public_credits,
  });
  for (const number of ["4", "3", "2", "1"]) {
    await dialog
      .getByRole("button", {
        name: m.project_create_remove_credit.replace("{number}", number),
      })
      .click();
  }
  await dialog.getByRole("button", { name: m.project_credits_save }).click();
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAccessibleDescription("River Council +1");
  await expect(edit.locator("img")).toHaveAttribute("src", imageUrl);
  await page.keyboard.press("Escape");
  await expect(overview).toBeFocused();
  await expect(overview).toHaveAccessibleDescription(
    m.project_summary_default_credits,
  );
  await page.reload();
  await expect(managedBy.locator("img")).toHaveAttribute("src", imageUrl);
  await expect(overview).toHaveAccessibleDescription(
    m.project_summary_default_credits,
  );
});

test("a lost email invitation checks the exact sender and recipient without resending, then can be cancelled", async ({
  page,
}) => {
  const saved: Ownership = {
    owners: [council, parks],
    senderSlugIds: [council.organizationSlugId, parks.organizationSlugId],
    invitations: [],
  };
  const { section, opener, dialog } = await settings({ page, saved });
  const writes: unknown[] = [];
  await page.route(`${ownership}/email`, (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    saved.invitations = [
      { ...offer, sender: council },
      {
        ...offer,
        invitationSlugId: "ownerInviteFixture000B",
        recipientEmail: "other@example.org",
      },
    ];
    return route.abort("connectionreset");
  });
  const pending = section.getByRole("list", {
    name: m.project_ownership_pending,
  });
  await expect(pending).toHaveCount(0);
  await opener.press("Enter");
  await expect(
    dialog.getByRole("tab", { name: m.email_label }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    dialog
      .getByText(m.project_ownership_equal_rights)
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(dialog.getByText(m.project_ownership_email_hint)).toBeVisible();
  const email = dialog.getByRole("textbox", { name: m.org_email });
  const send = dialog.getByRole("button", { name: m.project_ownership_send });
  await email.fill("Planner@EXAMPLE.org");
  await expect(send).toBeDisabled();
  await dialog
    .getByRole("combobox", { name: m.project_ownership_send_as })
    .click();
  await page.getByRole("option", { name: parks.name }).click();
  await send.click();
  await expect(dialog.getByText(m.project_ownership_unconfirmed)).toBeVisible();
  await expect(email).toBeDisabled();
  saved.invitations = [offer];
  await dialog.getByRole("button", { name: m.org_check_again }).click();
  await expect(section.getByText(m.project_ownership_invited)).toBeVisible();
  await expect(pending.getByText(offer.recipientEmail)).toBeVisible();

  await opener.click();
  await email.fill("PLANNER@example.org");
  await expect(dialog.getByText(m.project_ownership_duplicate)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(writes).toEqual([
    {
      projectSlugId,
      senderSlugId: parks.organizationSlugId,
      email: offer.recipientEmail,
    },
  ]);

  const decisions: unknown[] = [];
  await page.route(`${ownership}/decide`, (route) => {
    expectBearerToken(route.request());
    decisions.push(route.request().postDataJSON());
    saved.invitations = [];
    return route.abort("connectionreset");
  });
  await page.route(`${ownership}/cancellation`, (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({
      invitationSlugId: offer.invitationSlugId,
    });
    return route.fulfill({ json: { revoked: true } });
  });
  await pending
    .getByRole("button", { name: m.project_ownership_cancel })
    .click();
  const cancel = page.getByRole("dialog", { name: m.project_ownership_cancel });
  await expect(cancel).toContainText(offer.recipientEmail);
  await cancel.getByRole("button", { name: m.auth_confirm }).click();
  await expect(section.getByText(m.project_ownership_cancelled)).toBeVisible();
  await expect(pending).toHaveCount(0);
  expect(decisions).toEqual([
    { invitationSlugId: offer.invitationSlugId, decision: "cancel" },
  ]);
});

test("rejected email invitations keep the draft and only retry on an explicit send", async ({
  page,
}) => {
  const saved: Ownership = {
    owners: [parks],
    senderSlugIds: [parks.organizationSlugId],
    invitations: [],
  };
  const { section, opener, dialog } = await settings({ page, saved });
  const rejections = [
    { status: 422, message: m.project_ownership_email_rejected },
    { status: 409, message: m.project_ownership_duplicate },
    { status: 429, message: m.org_invite_limit },
  ];
  let attempts = 0;
  await page.route(`${ownership}/email`, (route) => {
    const rejection = rejections.at(attempts++);
    if (rejection) return route.fulfill({ status: rejection.status, json: {} });
    saved.invitations = [offer];
    return route.fulfill({
      json: { status: "pending", invitationSlugId: offer.invitationSlugId },
    });
  });
  await opener.click();
  const email = dialog.getByRole("textbox", { name: m.org_email });
  const send = dialog.getByRole("button", { name: m.project_ownership_send });
  await email.fill("not-an-address");
  await expect(send).toBeDisabled();
  for (const { status, message } of rejections) {
    const value = `address-${String(status)}@example.org`;
    await email.fill(value);
    await send.click();
    await expect(dialog.getByRole("alert")).toHaveText(message);
    await expect(email).toHaveValue(value);
  }
  await email.fill(offer.recipientEmail);
  await send.click();
  await expect(section.getByText(offer.recipientEmail)).toBeVisible();
  expect(attempts).toBe(4);
});

test("organization search distinguishes owners, pending invites, direct additions and invitations", async ({
  page,
}) => {
  const senderSlugId = council.organizationSlugId;
  const saved: Ownership = {
    owners: [council],
    senderSlugIds: [senderSlugId],
    invitations: [],
  };
  const { section, opener, dialog } = await settings({ page, saved });
  const club = {
    name: "Hiking Club",
    organizationSlugId: "targetOrganization000C",
  };
  await page.route(`${ownership}/search`, (route) => {
    expectBearerToken(route.request());
    return route.fulfill({
      json: [
        { ...council, action: "owner" },
        {
          name: "Museum",
          organizationSlugId: "targetOrganization000D",
          action: "pending",
        },
        { ...parks, action: "add" },
        { ...club, action: "invite" },
      ] satisfies PostApiV1ProjectManagementOwnershipSearchResponse,
    });
  });
  const writes: unknown[] = [];
  await page.route(`${ownership}/change`, (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    if (writes.length === 1) {
      saved.owners.push(parks);
      saved.senderSlugIds.push(parks.organizationSlugId);
      return route.fulfill({ json: { status: "accepted" } });
    }
    saved.invitations = [
      {
        sender: council,
        recipient: club,
        projectTitle,
        invitationSlugId: offer.invitationSlugId,
        createdAt: offer.createdAt,
        expiresAt: offer.expiresAt,
      },
    ];
    return route.fulfill({
      json: { status: "pending", invitationSlugId: offer.invitationSlugId },
    });
  });
  async function search() {
    await opener.click();
    if (saved.senderSlugIds.length > 1) {
      await dialog
        .getByRole("combobox", { name: m.project_ownership_send_as })
        .click();
      await page.getByRole("option", { name: council.name }).click();
    }
    await dialog
      .getByRole("tab", { name: m.project_ownership_organization_search })
      .click();
    await dialog.getByRole("searchbox").fill("town");
  }
  await search();
  const option = (name: string) => dialog.getByRole("radio", { name });
  await expect(option(council.name)).toBeDisabled();
  await expect(option("Museum")).toBeDisabled();
  await option(parks.name).check();
  await expect(dialog.getByText(m.project_ownership_direct_add)).toBeVisible();
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: m.project_ownership_add }).click();
  await expect(section.getByText(m.project_ownership_added)).toBeVisible();
  await search();
  await expect(option(parks.name)).toBeDisabled();
  await option(club.name).check();
  await dialog.getByRole("button", { name: m.project_ownership_send }).click();
  await expect(
    section.getByRole("list", { name: m.project_ownership_pending }),
  ).toContainText(club.name);
  expect(writes).toEqual([
    {
      projectSlugId,
      senderSlugId,
      targetSlugId: parks.organizationSlugId,
      action: "add",
    },
    {
      projectSlugId,
      senderSlugId,
      targetSlugId: club.organizationSlugId,
      action: "invite",
    },
  ]);
});

test("compact ownership lists prioritize admins and recent invitations, with local search and focus return", async ({
  page,
}) => {
  const owners = Array.from({ length: 13 }, (_, index) => ({
    name: `Park district ${String(index)}`,
    organizationSlugId: `owner${String(index)}`.padEnd(22, "x"),
    organizationHandle: `district_${String(index)}`,
  }));
  const saved: Ownership = {
    owners: [...owners, council],
    senderSlugIds: [council.organizationSlugId],
    invitations: ["1", "2", "3", "4"].map((day) => ({
      ...offer,
      sender: council,
      invitationSlugId: `ownerInviteFixture000${day}`,
      recipientEmail: `day${day}@example.org`,
      createdAt: `2026-10-0${day}T10:00:00.000Z`,
    })),
  };
  const { section } = await settings({ page, saved });
  const active = section.getByRole("list", {
    name: m.project_ownership_active,
  });
  const pending = section.getByRole("list", {
    name: m.project_ownership_pending,
  });
  await expect(active.getByRole("listitem")).toHaveCount(3);
  await expect(active.getByRole("link").first()).toHaveAttribute(
    "href",
    `/organizations/${council.organizationSlugId}/profile`,
  );
  await expect(active.getByRole("link").nth(1)).toHaveAttribute(
    "href",
    "/explore/organizations/district_0",
  );
  await expect(pending.getByRole("listitem")).toHaveCount(3);
  await expect(pending.getByRole("listitem").first()).toContainText(
    "day4@example.org",
  );
  await expect(pending).not.toContainText("day1@example.org");
  const view = section.getByRole("button", {
    name: `${m.explore_view_all}: ${m.project_ownership_active}`,
  });
  await view.press("Enter");
  const all = page.getByRole("dialog", {
    name: m.project_create_owner_heading,
  });
  await all.getByRole("button", { name: m.explore_load_more }).click();
  await expect(all.getByRole("listitem")).toHaveCount(saved.owners.length);
  await all.getByRole("searchbox").fill("@DISTRICT_12");
  await expect(all.getByRole("listitem")).toHaveCount(1);
  await expect(all.getByRole("listitem")).toContainText("Park district 12");
  await all.getByRole("tab", { name: m.org_pending }).click();
  await all.getByRole("searchbox").fill("DAY1@");
  await expect(all.getByRole("listitem")).toHaveCount(1);
  await expect(all.getByRole("listitem")).toContainText("day1@example.org");
  await all.getByRole("button", { name: m.project_detail_settings }).click();
  await expect(view).toBeFocused();
  await expect(view).toBeInViewport();
});

test("Back from an owner profile and Members restores the originating control in Settings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 680 });
  const { section } = await settings({
    page,
    saved: {
      owners: [council, parks],
      senderSlugIds: [council.organizationSlugId],
      invitations: [],
    },
  });
  const org = "**/api/v1/organization";
  await page.route(`${org}/memberships/list`, (route) =>
    route.fulfill({ json: { organizations: [{ ...council, role: "admin" }] } }),
  );
  await page.route(`${org}/handle/get`, (route) =>
    route.fulfill({ json: { organizationHandle: council.organizationHandle } }),
  );
  await page.route(`${org}/profile/edit/get`, (route) =>
    route.fulfill({
      json: {
        organizationHandle: council.organizationHandle,
        defaultLanguageCode: "en",
        original: { displayName: council.name, description: "" },
        localizations: [],
        revision: "initial",
        uploadsEnabled: true,
      } satisfies PostApiV1OrganizationProfileEditGetResponse,
    }),
  );
  await page.route(`${org}/members/get`, (route) =>
    route.fulfill({
      json: {
        organizationSlugId: council.organizationSlugId,
        name: council.name,
        viewerRole: "admin",
        members: [{ username: "alex", role: "admin", isViewer: true }],
      },
    }),
  );
  await page.route(`${org}/invitations/list`, (route) =>
    route.fulfill({ json: { invitations: [] } }),
  );

  const owner = section.getByRole("link", { name: council.name });
  const menu = section.getByRole("button", {
    name: m.org_actions.replace("{name}", council.name),
  });
  const destination = `/organizations/${council.organizationSlugId}`;
  await owner.press("Enter");
  await expect(page).toHaveURL(`${destination}/profile`);
  await page
    .getByRole("banner")
    .getByRole("link", { name: m.project_detail_settings })
    .click();
  await expect(page).toHaveURL(path);
  await expect(owner).toBeFocused();
  await expect(owner).toBeInViewport();

  await menu.click();
  await page
    .getByRole("link", { name: m.project_ownership_manage_members })
    .click();
  await expect(page).toHaveURL(`${destination}/members`);
  await page.goBack();
  await expect(page).toHaveURL(path);
  await expect(menu).toBeFocused();
  await expect(menu).toBeInViewport();
});

test("owner actions confirm removal, protect the last owner and respect unsaved settings", async ({
  page,
}) => {
  const saved: Ownership = {
    owners: [parks, council],
    senderSlugIds: [council.organizationSlugId],
    invitations: [],
  };
  const { section } = await settings({ page, saved });
  const writes: unknown[] = [];
  await page.route(`${ownership}/change`, (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    saved.owners = [council];
    return route.fulfill({ json: { status: "removed" } });
  });
  const menu = (name: string) =>
    section.getByRole("button", {
      name: m.org_actions.replace("{name}", name),
    });
  const members = page.getByRole("link", {
    name: m.project_ownership_manage_members,
  });
  const remove = page.getByRole("button", { name: m.project_ownership_remove });
  await menu(parks.name).click();
  await expect(members).toHaveCount(0);
  await remove.click();
  const confirm = page.getByRole("dialog", {
    name: m.project_ownership_remove,
  });
  await expect(confirm).toContainText(parks.name);
  expect(writes).toEqual([]);
  await confirm.getByRole("button", { name: m.auth_confirm }).click();
  await expect(section.getByText(m.project_ownership_last_owner)).toBeVisible();
  expect(writes).toEqual([
    {
      projectSlugId,
      senderSlugId: council.organizationSlugId,
      action: "remove",
      targetSlugId: parks.organizationSlugId,
    },
  ]);
  const title = page.getByRole("textbox", {
    name: m.project_create_name,
    exact: true,
  });
  await title.fill("Edited title");
  await menu(council.name).click();
  await expect(members).toHaveAttribute(
    "href",
    `/organizations/${council.organizationSlugId}/members`,
  );
  await expect(remove).toHaveCount(0);
  await members.click();
  await page.getByRole("button", { name: m.editor_keep_editing }).click();
  await expect(title).toHaveValue("Edited title");
  await expect(page).toHaveURL(path);
});
