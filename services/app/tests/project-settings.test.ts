import { expect, type Page, test } from "@playwright/test";
import { z } from "zod";

import * as m from "#lib/paraglide/messages.js";
import {
  finalizeSurveyEdit,
  projectSurveySchema,
  type ProjectSurvey,
} from "../../shared/src/projectSurvey.js";
import messages from "../messages/en.json" with { type: "json" };
import type {
  PostApiV1ProjectManagementSettingsGetResponse,
  PostApiV1ProjectManagementSettingsSaveData,
} from "../src/lib/api/generated/types.gen.js";
import {
  expectBearerToken,
  mockAutomaticProjectBanner,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "qB-lWum";
const projectPath = `/manage/project/${projectSlugId}`;
const projectTitle = "Neighbourhood garden";
const languageSettings = {
  dynamicTranslationEnabled: false,
  targetLanguageCodes: [],
};
const initialToken = "0".repeat(64);
async function setupProject(page: Page) {
  await provisionSignedInDevice(page);
  let settings: PostApiV1ProjectManagementSettingsGetResponse = {
    preModerationEnabled: false,
    projectSlugId,
    projectTitle,
    body: "",
    editToken: initialToken,
    participationMode: "guest",
    emailUpdatesEnabled: false,
    canConfigureEmailUpdates: true,
    contactRemovalBlocked: false,
    languageSettings,
    surveyRevision: 0,
    surveyQuestionSlugIds: {},
  };
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            title: projectTitle,
            projectSlugId,
            access: "managing",
            directoryVisibility: "unlisted",
            managingOrganizationNames: [],
            managementOrganizationSlugIds: ["testOrg"],
            conversationCount: 0,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/project/management/navigation", (route) =>
    route.fulfill({
      json: {
        title: settings.projectTitle,
        access: "managing",
        conversations: [],
      },
    }),
  );
  await page.route("**/api/v1/project/management/overview", (route) =>
    route.fulfill({
      json: {
        title: settings.projectTitle,
        draftCount: 0,
        publishedCount: 0,
        conversations: [],
      },
    }),
  );
  await page.route("**/api/v1/project/management/settings/get", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ projectSlugId });
    return route.fulfill({ json: settings });
  });
  await mockAutomaticProjectBanner(page);
  return (patch: Partial<PostApiV1ProjectManagementSettingsGetResponse>) => {
    settings = { ...settings, ...patch };
    return settings;
  };
}

function projectSave(page: Page) {
  return page.getByRole("button", {
    name: messages.project_survey_outer_save,
    exact: true,
  });
}

async function stageSettings(page: Page) {
  await page
    .getByRole("dialog", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await expect(page).toHaveURL(projectPath);
}

test("the first activity waits for staged project settings to save before creation", async ({
  page,
}) => {
  const update = await setupProject(page);
  const title = "Community garden";
  let saves = 0;
  let creations = 0;
  await page.route("**/conversation/draft/linked/sources", (route) =>
    route.fulfill({ json: { sources: [] } }),
  );
  await page.route("**/project/management/settings/save", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      content: { projectTitle: title },
    });
    saves++;
    if (saves === 1) return route.fulfill({ status: 400 });
    update({ projectTitle: title, editToken: "1".repeat(64) });
    return route.abort("connectionreset");
  });
  await page.route("**/conversation/draft/gathering/create", (route) => {
    creations++;
    const json = z
      .object({ draftSlugId: z.string() })
      .parse(route.request().postDataJSON());
    return route.fulfill({ json });
  });
  await page.goto(`${projectPath}/settings`);
  await page
    .getByRole("textbox", { name: messages.project_create_name, exact: true })
    .fill(title);
  await stageSettings(page);
  await page
    .getByRole("button", { name: messages.project_detail_new_conversation })
    .click();
  const picker = page.getByRole("dialog");
  await picker
    .getByRole("radio", { name: messages.project_detail_gathering })
    .click();
  await picker
    .getByRole("button", { name: messages.project_workspace_activity_create })
    .click();
  await expect(
    page.getByText(messages.project_workspace_settings_error),
  ).toBeFocused();
  expect(creations).toBe(0);
  await page
    .getByRole("button", {
      name: messages.project_detail_gathering,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/manage\/draft\/[^/]+$/);
  expect(saves).toBe(2);
  expect(creations).toBe(1);
});

test("strong verification can be restored only until a replacement is saved", async ({
  page,
}) => {
  const update = await setupProject(page);
  update({ participationMode: "strong_verification" });
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      defaults: { participationMode: "guest" },
    });
    update({ participationMode: "guest", editToken: "1".repeat(64) });
    return route.abort("connectionreset");
  });
  await page.goto(`${projectPath}/settings`);
  const mode = page.getByRole("combobox", {
    name: messages.project_create_authentication,
  });
  const strong = page.getByRole("option", {
    name: messages.project_create_strong,
    exact: true,
  });
  await expect(mode).toHaveText(messages.project_create_strong);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.project_workspace_help_choose })
    .click();
  await expect(
    page.getByText(messages.project_workspace_strong_legacy_help),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.help_dialog_done, exact: true })
    .click();
  await mode.click();
  await page
    .getByRole("option", { name: messages.project_create_guest })
    .click();
  await mode.click();
  await expect(strong).toBeEnabled();
  await page.keyboard.press("Escape");
  await stageSettings(page);
  await projectSave(page).click();
  await expect(projectSave(page)).toHaveCount(0);
  await page
    .getByRole("link", { name: messages.project_detail_settings, exact: true })
    .click();
  await expect(mode).toHaveText(messages.project_create_guest);
  await mode.click();
  await expect(
    page.getByRole("option", { name: messages.project_create_account }),
  ).toBeVisible();
  await expect(strong).toHaveCount(0);
});

test("one save recovers staged project details and defaults after a lost reply and restores focus", async ({
  page,
}) => {
  const update = await setupProject(page);
  const stagedBody = "Bring a neighbour to the next meeting.";
  const legacyLanguages = {
    dynamicTranslationEnabled: false,
    targetLanguageCodes: ["fr"],
  } satisfies PostApiV1ProjectManagementSettingsGetResponse["languageSettings"];
  update({ languageSettings: legacyLanguages });
  const writes: unknown[] = [];
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    update({
      preModerationEnabled: true,
      participationMode: "account_required",
      body: `<p>${stagedBody}</p>`,
      editToken: "1".repeat(64),
    });
    return route.abort("connectionreset");
  });

  await page.goto(projectPath);
  const name = { name: messages.project_detail_settings, exact: true };
  const opener = page.getByRole("link", name);
  await opener.press("Enter");
  await expect(page).toHaveURL(`${projectPath}/settings`);
  const dialog = page.getByRole("dialog", name);
  const body = dialog.getByRole("textbox", {
    name: messages.project_create_body,
    exact: true,
  });
  await body.fill(stagedBody);
  const defaults = dialog.getByRole("region", {
    name: messages.project_detail_participation,
  });
  await defaults
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_account, exact: true })
    .click();
  await dialog
    .getByRole("button", { name: messages.moderation_section, exact: true })
    .click();
  const approval = dialog
    .getByRole("region", { name: messages.moderation_section })
    .getByRole("switch", { name: messages.pre_moderation_heading });
  await expect(approval).toBeInViewport();
  await expect(approval).not.toBeChecked();
  await expect(approval).toHaveAccessibleDescription(
    messages.pre_moderation_off_hint,
  );
  await approval.press("Space");
  await expect(approval).toHaveAccessibleDescription(
    messages.pre_moderation_on_hint,
  );
  await dialog
    .getByRole("link", { name: messages.email_update_create })
    .click();
  await page
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(body).toHaveText(stagedBody);
  await stageSettings(page);
  await expect(opener).toBeFocused();
  await expect(page.getByText(stagedBody)).toBeVisible();
  await opener.press("Enter");
  await expect(body).toHaveText(stagedBody);
  await expect(approval).toBeChecked();
  await expect(
    defaults.getByRole("combobox", {
      name: messages.project_create_authentication,
    }),
  ).toContainText(messages.project_create_account);
  await stageSettings(page);
  expect(writes).toEqual([]);
  await projectSave(page).click();
  await expect(projectSave(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.getByText(stagedBody)).toBeVisible();
  expect(writes).toEqual([
    {
      projectSlugId,
      editToken: initialToken,
      content: { projectTitle, body: `<p>${stagedBody}</p>` },
      defaults: {
        preModerationEnabled: true,
        participationMode: "account_required",
        languageSettings: legacyLanguages,
      },
    },
  ] satisfies PostApiV1ProjectManagementSettingsSaveData["body"][]);
});

test("long project descriptions can be read and followed without opening the editor", async ({
  page,
}) => {
  const update = await setupProject(page);
  const url = "https://example.org/garden";
  const detailsUrl = "https://example.org";
  const paragraph = `<p>${"Plant trees near schools. ".repeat(80)}</p>`;
  update({
    body: `<p>Read the <strong>${url}</strong> plan.</p>${paragraph}<p>${detailsUrl}</p>${paragraph}`,
  });
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const link = main.getByRole("link", { name: url });
  await expect(link).toHaveAttribute("href", url);
  await link.click({ trial: true });
  const more = main.getByRole("button", { name: messages.common_see_more });
  const less = main.getByRole("button", { name: messages.common_see_less });
  await more.click();
  await expect(less).toBeInViewport({ ratio: 1 });
  const details = main.getByRole("link", { name: detailsUrl, exact: true });
  const toggle = await less.elementHandle();
  const linkPosition = (edge: "top" | "bottom") =>
    details.evaluate(
      (link, { toggle, edge }) =>
        link.getBoundingClientRect()[edge] - toggle.getBoundingClientRect().top,
      { toggle, edge },
    );
  await main.evaluate((pane) => {
    pane.scrollBy(0, 300);
  });
  await expect(page.locator("[data-scrolling-away]")).toBeAttached();
  await main.evaluate(async (pane) => {
    await Promise.all(
      pane.getAnimations().map((animation) => animation.finished),
    );
  });
  await main.evaluate(
    (pane, delta) => {
      pane.scrollBy(0, delta);
    },
    await linkPosition("top"),
  );
  expect(Math.abs(await linkPosition("top"))).toBeLessThan(1);
  await expect(link).not.toBeInViewport();
  await expect(less).toBeInViewport({ ratio: 1 });
  await less.press("Shift+Tab");
  await expect(details).toBeFocused();
  await expect.poll(() => linkPosition("bottom")).toBeLessThanOrEqual(0);
  await page.keyboard.press("Tab");
  await expect(less).toBeFocused();
  await less.press("Enter");
  await expect(more).toBeFocused();
  await expect(link).toBeInViewport({ ratio: 1 });
  await expect(page).toHaveURL(projectPath);
  await main
    .getByRole("link", {
      name: m.project_summary_edit({ field: messages.project_create_body }),
    })
    .click({ position: { x: 10, y: 12 } });
  await expect(
    page.getByRole("textbox", { name: messages.project_create_body }),
  ).toBeFocused();
});

test("short screens keep section navigation and settings independently scrollable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1050, height: 420 });
  await setupProject(page);
  await page.goto(`${projectPath}/settings`);
  const dialog = page.getByRole("dialog");
  const dangerZone = dialog.getByRole("button", {
    name: messages.account_deletion_danger_zone,
  });
  await dangerZone.press("Enter");
  await expect(dangerZone).toBeInViewport();
  await expect(
    dialog.getByRole("heading", {
      name: messages.account_deletion_danger_zone,
    }),
  ).toBeInViewport();
  const body = dialog.locator("[data-dialog-scroll-body]");
  const overflow = await body.evaluate(
    (el) => el.scrollHeight - el.clientHeight,
  );
  expect(overflow).toBe(0);
});

test("project deletion shares the Settings dialog and returns focus before confirmation", async ({
  page,
}) => {
  await setupProject(page);
  await page.route("**/project/management/deletion/read", (route) =>
    route.fulfill({
      json: {
        kind: "project",
        title: projectTitle,
        owners: [],
        reviewToken: initialToken,
      },
    }),
  );
  let confirmations = 0;
  await page.route("**/project/management/deletion/confirm", (route) => {
    confirmations++;
    return route.fulfill({ json: { kind: "removed" } });
  });
  let reviewAvailable = false;
  await page.route("**/project/management/deletion/read", (route) =>
    reviewAvailable ? route.fallback() : route.fulfill({ status: 503 }),
  );
  await page.goto(`${projectPath}/settings`);
  const dialog = page.getByRole("dialog");
  const retry = dialog.getByRole("button", {
    name: messages.project_create_retry,
  });
  await expect(retry).toHaveAccessibleDescription(
    messages.deletion_review_load_failed,
  );
  reviewAvailable = true;
  await retry.press("Enter");
  await expect(retry).toHaveCount(0);
  expect(confirmations).toBe(0);
  const remove = dialog.getByRole("button", {
    name: messages.project_delete_action,
    exact: true,
  });
  await remove.click();
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_cancel,
      exact: true,
    }),
  ).toBeFocused();
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveAccessibleName(messages.project_detail_settings);
  await expect(remove).toBeFocused();
  expect(confirmations).toBe(0);
  await remove.click();
  await expect(dialog).toHaveAccessibleName(
    m.conversation_delete_title({ title: projectTitle }),
  );
  await expect(
    dialog.getByText(messages.project_delete_description),
  ).toBeVisible();
  await expect(
    dialog.getByText(messages.workspace_delete_irreversible),
  ).toBeVisible();
  await remove.click();
  await expect(page).toHaveURL("/manage");
  await expect(dialog).toHaveCount(0);
  expect(confirmations).toBe(1);
});

test("mobile settings Back preserves drafts across survey privacy and Close exits the flow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 680 });
  await setupProject(page);
  await page.goto(projectPath);
  await page
    .getByRole("link", { name: messages.project_detail_settings, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    dialog.getByRole("button", { name, exact: true });
  const name = dialog.getByRole("textbox", {
    name: messages.project_create_name,
    exact: true,
  });
  await name.fill("Garden draft");
  const add = button(messages.survey_add);
  await add.click();
  const question = dialog.getByRole("textbox", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  await question.fill("Which garden?");
  await button(messages.authoring_preview).scrollIntoViewIfNeeded();
  const heading = dialog.getByRole("heading", {
    name: messages.project_survey_heading,
  });
  await expect(heading).not.toBeInViewport();
  await expect(button(messages.project_detail_settings)).toBeInViewport();
  await button(messages.project_survey_heading).click();
  await expect(heading).toBeInViewport();
  const privacy = dialog.getByRole("checkbox", {
    name: m.project_survey_privacy_label({ maxHiddenResponses: "4" }),
  });
  await privacy.uncheck();
  await privacy.click();
  await expect(dialog).toHaveAccessibleName(
    messages.project_survey_privacy_confirm_title,
  );
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await page.goBack();
  await expect(privacy).toBeFocused();
  await expect(question).toHaveValue("Which garden?");
  await page.goForward();
  await button(messages.project_survey_heading).click();
  await expect(privacy).toBeFocused();
  await page.goBack();
  await page
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(question).toHaveValue("Which garden?");
  await button(messages.project_detail_settings).click();
  await button(messages.editor_discard_changes).click();
  await expect(add).toBeFocused();
  await expect(name).toHaveValue("Garden draft");
  await add.click();
  await privacy.uncheck();
  await privacy.click();
  await button(messages.workspace_dialog_close).click();
  await button(messages.editor_discard_changes).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(projectPath);
});

test("Discard resets the survey and project defaults together across settings visits", async ({
  page,
}) => {
  await setupProject(page);
  const writes: unknown[] = [];
  await page.route("**/api/v1/project/management/settings/**save", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 400 });
  });
  await page.goto(projectPath);
  const add = page.getByRole("button", { name: messages.survey_add });
  await add.click();
  const survey = page.getByRole("dialog");
  await survey
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await survey
    .getByRole("button", { name: messages.project_survey_apply })
    .click();
  const access = page.getByRole("link", {
    name: m.project_summary_edit({
      field: messages.project_create_authentication,
    }),
  });
  await access.click();
  const mode = page.getByRole("combobox", {
    name: messages.project_create_authentication,
  });
  await expect(mode).toBeFocused();
  await mode.click();
  await page
    .getByRole("option", { name: messages.project_create_account, exact: true })
    .click();
  await stageSettings(page);
  await expect(access).toBeFocused();
  await expect(access).toHaveText(messages.project_create_account);
  await expect(
    page.getByRole("button", {
      name: new RegExp(messages.survey_edit_questions),
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.editor_discard_changes, exact: true })
    .click();
  await expect(add).toBeVisible();
  await expect(access).toHaveText(messages.project_create_guest);
  await expect(projectSave(page)).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("a protected contact without email can be kept during a title change but not removed", async ({
  page,
}) => {
  const update = await setupProject(page);
  const websiteUrl = "https://example.org/garden";
  update({ contact: { websiteUrl }, contactRemovalBlocked: true });
  const writes: unknown[] = [];
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({
      json: update({ projectTitle: "Garden plans", editToken: "1".repeat(64) }),
    });
  });
  await page.goto(`${projectPath}/settings`);
  const website = page.getByRole("textbox", {
    name: messages.project_create_contact_website,
  });
  const email = page.getByRole("textbox", {
    name: messages.project_create_contact_email,
  });
  await website.clear();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await website.fill(websiteUrl);
  await expect(email).not.toHaveAttribute("required");
  await page
    .getByRole("textbox", { name: messages.project_create_name, exact: true })
    .fill("Garden plans");
  await stageSettings(page);
  await projectSave(page).click();
  await expect(projectSave(page)).toHaveCount(0);
  expect(writes).toEqual([
    {
      projectSlugId,
      editToken: initialToken,
      content: { projectTitle: "Garden plans", body: "" },
    },
  ]);
});

test("email updates require a public contact even if the contact has no name", async ({
  page,
}) => {
  const update = await setupProject(page);
  update({
    contact: { email: "public@example.org" },
    participationMode: "email_verification",
    emailUpdatesEnabled: true,
  });
  await page.goto(`${projectPath}/settings`);
  const email = page.getByRole("textbox", {
    name: messages.project_create_contact_email,
  });
  await expect(email).toHaveAttribute("autocomplete", "off");
  await email.clear();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue("");
  await expect(email).toHaveAttribute("aria-invalid", "true");
});

test("turning off email updates allows a mode change but a new contact restriction keeps the draft", async ({
  page,
}) => {
  const update = await setupProject(page);
  update({
    contact: { email: "garden@example.org" },
    participationMode: "email_verification",
    emailUpdatesEnabled: true,
  });
  const writes: unknown[] = [];
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({
      json: update({
        editToken: "2".repeat(64),
        participationMode: "guest",
        emailUpdatesEnabled: false,
        contact: { email: "new@example.org" },
      }),
    });
  });
  await page.goto(`${projectPath}/settings`);
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_guest, exact: true })
    .click();
  const updates = dialog.getByRole("combobox", {
    name: messages.project_create_email_updates,
  });
  await expect(updates).toHaveAttribute("aria-invalid", "true");
  await updates.click();
  await page
    .getByRole("option", { name: messages.project_create_email_off })
    .click();
  const email = dialog.getByRole("textbox", {
    name: messages.project_create_contact_email,
  });
  await email.clear();
  await stageSettings(page);
  update({ contactRemovalBlocked: true });
  await projectSave(page).click();
  await expect(
    page.getByText(messages.project_contact_removal_blocked),
  ).toBeVisible();
  expect(writes).toEqual([]);
  await page
    .getByRole("link", { name: messages.project_detail_settings, exact: true })
    .click();
  await expect(updates).toContainText(messages.project_create_email_off);
  await expect(email).toHaveValue("");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await email.fill("new@example.org");
  await stageSettings(page);
  await projectSave(page).click();
  await expect(projectSave(page)).toHaveCount(0);
  expect(writes).toEqual([
    {
      projectSlugId,
      editToken: initialToken,
      contact: { email: "new@example.org" },
      defaults: {
        participationMode: "guest",
        emailUpdatesEnabled: false,
        languageSettings,
      },
    },
  ]);
});

test("settings preserve unrelated changes and recheck a choice if the save loses a race", async ({
  page,
}) => {
  const update = await setupProject(page);
  const email = "garden@example.org";
  update({ contact: { email, firstName: "Ada" } });
  const writes: unknown[] = [];
  const body = "<p>Other editor's description</p>";
  const firstToken = "1".repeat(64);
  const nextToken = "2".repeat(64);
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    if (writes.length === 1) {
      update({ editToken: nextToken, projectTitle: "Changed again" });
      return route.fulfill({ status: 409, json: {} });
    }
    return route.fulfill({
      json: update({ projectTitle: "My garden", editToken: "3".repeat(64) }),
    });
  });
  await page.goto(`${projectPath}/settings`);
  const title = page.getByRole("textbox", {
    name: messages.project_create_name,
  });
  const firstName = page.getByRole("textbox", {
    name: messages.project_create_contact_first_name,
  });
  const save = projectSave(page);
  const settings = page.getByRole("link", {
    name: messages.project_detail_settings,
    exact: true,
  });
  await title.fill("My garden");
  await firstName.fill("Grace");
  await stageSettings(page);
  update({
    editToken: firstToken,
    projectTitle: "Their garden",
    body,
    contact: { email, firstName: "Jo" },
  });
  await save.click();
  const review = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  const apply = review.getByRole("button", {
    name: messages.editor_conflict_apply,
  });
  const mine = review.getByRole("radio", {
    name: messages.editor_conflict_mine,
  });
  await expect(review.getByRole("group")).toHaveCount(2);
  await expect(review.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(review.getByText(projectTitle)).toBeVisible();
  await mine.first().check();
  await expect(apply).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(save).toBeFocused();
  await settings.click();
  await expect(title).toHaveValue("My garden");
  await expect(firstName).toHaveValue("Grace");
  await stageSettings(page);
  await save.click();
  await expect(review.getByRole("group")).toHaveCount(2);
  await expect(review.getByRole("radio", { checked: true })).toHaveCount(0);
  await mine.first().check();
  await review
    .getByRole("radio", { name: messages.editor_conflict_current })
    .last()
    .check();
  await apply.click();
  await settings.click();
  await expect(firstName).toHaveValue("Jo");
  await stageSettings(page);
  expect(writes).toEqual([]);
  await save.click();
  await expect(review.getByText("Changed again")).toBeVisible();
  await expect(mine).not.toBeChecked();
  await mine.check();
  await apply.click();
  await expect(save).toBeFocused();
  expect(writes).toHaveLength(1);
  await save.click();
  await expect(save).toHaveCount(0);
  expect(writes).toEqual(
    [firstToken, nextToken].map((editToken) => ({
      projectSlugId,
      editToken,
      content: { projectTitle: "My garden", body },
    })),
  );
});

test("a participation conflict preserves staged project details and the latest saved languages and moderation", async ({
  page,
}) => {
  const update = await setupProject(page);
  const writes: unknown[] = [];
  const currentToken = "a".repeat(64);
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    return route.fulfill({
      json: update({
        projectTitle: "Still staged",
        participationMode: "account_required",
        editToken: "b".repeat(64),
      }),
    });
  });
  const languages = {
    dynamicTranslationEnabled: true,
    targetLanguageCodes: ["de"],
  } satisfies PostApiV1ProjectManagementSettingsGetResponse["languageSettings"];
  await page.goto(`${projectPath}/settings`);
  const title = page.getByRole("textbox", {
    name: messages.project_create_name,
  });
  await title.fill("Still staged");
  const defaults = page.getByRole("region", {
    name: messages.project_detail_participation,
  });
  await defaults
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_account, exact: true })
    .click();
  await stageSettings(page);
  update({
    editToken: currentToken,
    participationMode: "email_verification",
    languageSettings: languages,
    preModerationEnabled: true,
  });
  const save = projectSave(page);
  await save.click();
  const review = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  await expect(review.getByRole("group")).toHaveCount(1);
  await expect(review.getByText(messages.project_create_email)).toBeVisible();
  await expect(review.getByRole("radio", { checked: true })).toHaveCount(0);
  await review
    .getByRole("radio", { name: messages.editor_conflict_mine })
    .check();
  await review
    .getByRole("button", { name: messages.editor_conflict_apply })
    .click();
  await expect(save).toBeFocused();
  expect(writes).toEqual([]);
  await save.click();
  await expect(save).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Still staged" }),
  ).toBeVisible();
  expect(writes).toEqual([
    {
      projectSlugId,
      editToken: currentToken,
      content: { projectTitle: "Still staged", body: "" },
      defaults: {
        participationMode: "account_required",
        languageSettings: languages,
      },
    },
  ]);
});

async function openSurvey(page: Page) {
  const update = await setupProject(page);
  const writes: ProjectSurvey[] = [];
  let confirmedSurvey: ProjectSurvey | undefined;
  const saveSchema = z.object({
    surveyEdit: z.object({ survey: projectSurveySchema }),
  });
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    const request = route.request();
    expectBearerToken(request);
    const body: unknown = request.postDataJSON();
    const {
      surveyEdit: { survey },
    } = saveSchema.parse(body);
    expect(body).toEqual({
      projectSlugId,
      editToken: initialToken,
      surveyEdit: { expectedRevision: writes.length, survey },
    });
    writes.push(survey);
    confirmedSurvey = finalizeSurveyEdit({ survey, confirmedSurvey });
    const settings = update({
      survey: confirmedSurvey,
      surveyRevision: writes.length,
      surveyQuestionSlugIds: Object.fromEntries(
        survey.questions.map((q) => [q.id, "projQues"]),
      ),
    });
    return route.fulfill({ json: settings });
  });
  await page.goto(projectPath);
  await page.getByRole("button", { name: messages.survey_add }).click();
  const save = projectSave(page);
  return {
    writes,
    save,
    commit: async (button = save) => {
      const count = writes.length;
      await button.click();
      await expect.poll(() => writes.length).toBe(count + 1);
      await expect(save).toHaveCount(0);
    },
  };
}

test("geography retries failed reads together and keeps recovered settings", async ({
  page,
}) => {
  await openSurvey(page);
  const calls = { settings: 0, lookup: 0 };
  await page.route("**/survey/geography/search", (route) => {
    const lookup = "search" in route.request().postDataJSON();
    const attempt = ++calls[lookup ? "lookup" : "settings"];
    if (attempt < (lookup ? 3 : 2)) return route.fulfill({ status: 400 });
    return route.fulfill({
      json: {
        edition: initialToken,
        coverage: [],
        levels: ["country"],
        areas: [],
        defaultLevel: "country",
        mappings: [],
      },
    });
  });
  await page
    .getByRole("combobox", { name: messages.gathering_format_preset })
    .click();
  await page.getByRole("option", { name: messages.survey_geography }).click();
  await page
    .getByRole("button", {
      name: m.project_summary_edit({ field: messages.survey_geography }),
    })
    .click();
  const dialog = page.getByRole("dialog", { name: messages.survey_geography });
  const retry = dialog.getByRole("button", { name: messages.auth_retry });
  await expect.poll(() => calls).toEqual({ settings: 1, lookup: 1 });
  await expect(retry).toHaveAccessibleDescription(
    messages.survey_geo_unavailable,
  );
  await retry.press("Enter");
  await expect(
    dialog.getByRole("combobox", { name: messages.survey_geo_level }),
  ).toBeVisible();
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(retry).toHaveCount(0);
  expect(calls).toEqual({ settings: 2, lookup: 3 });
});

test("survey preview requires an answer before Next and keeps it on Previous", async ({
  page,
}) => {
  await openSurvey(page);
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    dialog.getByRole("button", { name, exact: true });
  await button(messages.project_survey_age).click();
  await dialog
    .getByRole("checkbox", {
      name: messages.survey_participant_answer_required,
    })
    .check();
  await button(messages.project_survey_gender).click();
  await page.setViewportSize({ width: 375, height: 568 });
  await button(messages.authoring_preview).click();
  const next = button(messages.authoring_next);
  const previous = button(messages.authoring_previous);
  const answer = dialog.getByRole("radio", { name: "18–24" });
  await expect(next).toBeDisabled();
  await answer.check();
  await expect(next).toBeEnabled();
  await next.press("Enter");
  await expect(dialog.getByText("50%")).toBeInViewport();
  await expect(button(messages.project_survey_finish_preview)).toBeEnabled();
  await previous.press("Enter");
  await expect(answer).toBeChecked();
  await expect(dialog.getByText("0%")).toBeInViewport();
  await expect(next).toBeInViewport();
});

test("a saved project survey reopens in participant preview after refresh", async ({
  page,
}) => {
  const { commit, writes } = await openSurvey(page);
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  const protection = dialog.getByRole("checkbox", {
    name: m.project_survey_privacy_label({ maxHiddenResponses: "4" }),
  });
  await expect(protection).toBeChecked();
  await protection.click();
  await expect(protection).not.toBeChecked();
  await protection.click();
  await page
    .getByRole("button", {
      name: messages.project_survey_privacy_enable,
      exact: true,
    })
    .click();
  await expect(protection).toBeChecked();
  await dialog
    .getByRole("button", { name: messages.project_survey_apply })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await commit();
  await page.reload();
  await page
    .getByRole("button", { name: messages.authoring_preview, exact: true })
    .click();
  const answer = dialog.getByRole("radio", { name: "18–24" });
  const explanation = page.getByText(
    messages.project_survey_privacy_participant,
    { exact: true },
  );
  const shield = dialog.getByRole("button", {
    name: messages.survey_response_privacy,
  });
  await expect(explanation).toBeHidden();
  await shield.press("Enter");
  await expect(explanation).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shield).toBeFocused();
  await answer.check();
  await dialog.getByRole("button", { name: messages.selector_clear }).click();
  await expect(answer).not.toBeChecked();
  await answer.check();
  await dialog
    .getByRole("button", { name: messages.project_survey_finish_preview })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: messages.authoring_preview, exact: true })
    .click();
  await expect(answer).not.toBeChecked();
});

test("the project survey shows errors on submit and focuses the first invalid field", async ({
  page,
}) => {
  const { commit } = await openSurvey(page);
  const editor = page.getByRole("dialog");
  const create = editor.getByRole("button", {
    name: messages.project_survey_apply,
  });
  const prompt = editor.getByRole("textbox", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  const option = (number: string) =>
    editor.getByRole("textbox", {
      name: m.project_survey_option({ number }),
      exact: true,
    });
  const maximum = editor.getByRole("spinbutton", {
    name: messages.project_survey_limit_max,
  });
  await expect(prompt).not.toHaveAttribute("aria-invalid", "true");
  await create.click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveAccessibleDescription(
    messages.survey_question_text_required,
  );
  await prompt.fill("Where should we plant trees?");
  await option("1").fill("High Street");
  await option("2").fill(" high street ");
  await expect(option("2")).toHaveAccessibleDescription(
    messages.survey_option_duplicate,
  );
  await option("2").fill("Riverside");
  await editor
    .getByRole("button", { name: messages.project_survey_add_option })
    .click();
  await expect(option("3")).toBeFocused();
  await expect(option("3")).not.toHaveAttribute("aria-invalid", "true");
  await editor
    .getByRole("button", { name: messages.authoring_preview })
    .click();
  await expect(option("3")).toBeFocused();
  await expect(option("3")).toHaveAccessibleDescription(
    messages.survey_option_text_required,
  );
  await editor
    .getByRole("button", {
      name: m.project_survey_remove_option({ number: "3" }),
    })
    .click();

  await maximum.fill("3");
  await create.click();
  await expect(maximum).toBeFocused();
  await expect(maximum).toHaveAccessibleDescription(
    new RegExp(RegExp.escape(messages.project_survey_limits_invalid)),
  );
  await maximum.fill("");
  await create.click();
  await expect(editor).toHaveCount(0);
  await commit();

  await page
    .getByRole("button", { name: new RegExp(messages.survey_edit_questions) })
    .click();
  const apply = editor.getByRole("button", {
    name: messages.project_survey_apply,
    exact: true,
  });
  await maximum.press("-");
  await apply.click();
  await expect(maximum).toBeFocused();
  await editor
    .getByRole("button", { name: messages.survey_remove, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(maximum).toHaveAttribute("aria-invalid", "true");
  await maximum.press("Backspace");
  await expect(maximum).not.toHaveAttribute("aria-invalid", "true");
});

test("Escape cancels survey confirmation during save on exit and keeps the edits", async ({
  page,
}) => {
  const { commit, writes } = await openSurvey(page);
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    dialog.getByRole("button", { name, exact: true });
  await button(messages.project_survey_age).click();
  await button(messages.project_survey_apply).click();
  await commit();
  await page
    .getByRole("link", { name: messages.project_detail_settings, exact: true })
    .click();
  const edit = dialog.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  await edit.click();
  const prompt = dialog.getByRole("textbox", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  await prompt.fill("How old is your oldest child?");
  await dialog
    .getByRole("checkbox", { name: messages.survey_invalidate_question })
    .check();
  await button(messages.project_survey_apply).click();
  await expect(edit).toBeFocused();
  await page.goBack();
  await button(messages.conversation_settings_save).click();
  await expect(dialog).toHaveAccessibleName(
    messages.project_survey_review_confirm_title,
  );
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(prompt).toHaveValue("How old is your oldest child?");
  expect(writes).toHaveLength(1);
});

test("a second project survey edit requires a fresh choice before overwriting a question", async ({
  page,
}) => {
  const update = await setupProject(page);
  const question = {
    id: crypto.randomUUID(),
    required: false,
    multiple: false,
    options: ["Yes", "No"].map((label) => ({ id: crypto.randomUUID(), label })),
  };
  function publish(prompt: string, surveyRevision: number) {
    return update({
      surveyRevision,
      surveyQuestionSlugIds: { [question.id]: "projQues" },
      survey: projectSurveySchema.parse({
        questions: [{ ...question, prompt }],
      }),
    });
  }
  const writes: unknown[] = [];
  await page.route("**/api/v1/project/management/settings/save", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: publish("Plant oaks?", 4) });
  });
  publish("Plant trees?", 1);
  await page.goto(projectPath);
  await page
    .getByRole("button", { name: new RegExp(messages.survey_edit_questions) })
    .click();
  await page
    .getByRole("textbox", {
      name: m.project_survey_question({ number: "1" }),
      exact: true,
    })
    .fill("Plant oaks?");
  await page
    .getByRole("button", { name: messages.project_survey_apply })
    .click();
  const save = projectSave(page);
  const dialog = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  const apply = dialog.getByRole("button", {
    name: messages.editor_conflict_apply,
  });
  for (const [index, current] of ["Plant pines?", "Plant maples?"].entries()) {
    publish(current, index + 2);
    await save.click();
    await expect(dialog).toContainText(index ? "Plant pines?" : "Plant trees?");
    await expect(dialog).toContainText(current);
    await expect(dialog).toContainText("Plant oaks?");
    await expect(apply).toBeDisabled();
    await dialog
      .getByRole("radio", { name: messages.editor_conflict_mine })
      .check();
    await apply.click();
    await expect(save).toBeFocused();
    expect(writes).toHaveLength(0);
  }
  await save.click();
  await expect(save).toHaveCount(0);
  expect(writes).toMatchObject([
    {
      surveyEdit: {
        expectedRevision: 3,
        survey: { questions: [{ prompt: "Plant oaks?" }] },
      },
    },
  ]);
});

test("clearing participant text requires confirmation even when the choices stay the same", async ({
  page,
}) => {
  const { commit, save, writes } = await openSurvey(page);
  const dialog = page.getByRole("dialog");
  const toggle = dialog
    .getByRole("checkbox", {
      name: new RegExp(messages.survey_allow_option_text),
    })
    .first();
  const apply = dialog.getByRole("button", {
    name: messages.project_survey_apply,
  });
  await dialog
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await toggle.check();
  await apply.click();
  await commit();
  await page
    .getByRole("button", { name: new RegExp(messages.survey_edit_questions) })
    .click();
  await toggle.uncheck();
  await expect(
    dialog.getByText(messages.survey_option_text_clear_warning),
  ).toBeVisible();
  await apply.click();
  await save.click();
  await expect(
    dialog.getByText(messages.survey_impact_clear_write_ins),
  ).toBeVisible();
  await expect(dialog).toContainText(messages.project_survey_under_18);
  await dialog
    .getByRole("button", { name: messages.project_survey_back })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await save.click();
  await commit(
    dialog.getByRole("button", {
      name: messages.project_survey_outer_save,
      exact: true,
    }),
  );
  expect(writes[1].questions[0].options[0].allowsText).toBeFalsy();
});

test("project survey wording corrections save directly; invalidated answers require confirmation", async ({
  page,
}) => {
  const { commit, writes, save } = await openSurvey(page);
  const editor = page.getByRole("dialog");
  await editor
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await editor
    .getByRole("button", { name: messages.project_survey_apply })
    .click();
  await expect(editor).toHaveCount(0);
  await commit();
  const edit = page.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  await edit.click();
  const prompt = editor.getByRole("textbox", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  const apply = editor.getByRole("button", {
    name: messages.project_survey_apply,
    exact: true,
  });
  await prompt.fill("Which age range are you in?");
  await apply.click();
  await expect(editor).toHaveCount(0);
  await commit();
  await edit.click();
  await expect(prompt).toHaveValue("Which age range are you in?");
  await prompt.fill("What is the age range of your oldest child?");
  const invalidate = editor.getByRole("checkbox", {
    name: messages.survey_invalidate_question,
  });
  await expect(invalidate).not.toBeChecked();
  await expect(
    editor.getByRole("checkbox", { name: messages.survey_invalidate_option }),
  ).toHaveCount(0);
  for (const action of [messages.authoring_preview, messages.survey_remove]) {
    const opener = editor.getByRole("button", { name: action, exact: true });
    await opener.click();
    if (action === messages.authoring_preview) {
      await expect(editor).toHaveAccessibleName(action);
      await page.goBack();
      await expect(opener).toBeFocused();
      await page.goForward();
      await expect(editor).toHaveAccessibleName(action);
    }
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
    await expect(prompt).toHaveValue(
      "What is the age range of your oldest child?",
    );
  }
  await invalidate.check();
  await apply.click();
  await save.click();
  const review = page.getByRole("dialog", {
    name: messages.project_survey_review_confirm_title,
  });
  await expect(
    review.getByText(messages.project_survey_review_confirm_description),
  ).toBeVisible();
  await review
    .getByRole("button", { name: messages.project_survey_back, exact: true })
    .click();
  await edit.click();
  await expect(invalidate).toBeChecked();
  await expect(prompt).toHaveValue(
    "What is the age range of your oldest child?",
  );
  await apply.click();
  expect(writes).toHaveLength(2);
  await save.click();
  await commit(
    review.getByRole("button", {
      name: messages.project_survey_review_confirm_save,
      exact: true,
    }),
  );
  expect(writes[2]).toMatchObject({
    questions: [{ textChangeIsSemantic: true }],
  });
  await page.reload();
  await edit.click();
  await expect(prompt).toHaveValue(
    "What is the age range of your oldest child?",
  );
  await expect(invalidate).toHaveCount(0);
});

test("the project survey automatically switches from inline choices to search at nine options", async ({
  page,
}) => {
  const { commit, writes, save } = await openSurvey(page);
  const dialog = page.getByRole("dialog");
  const customQuestion = dialog.getByRole("group", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  const required = customQuestion.getByRole("checkbox", {
    name: messages.survey_participant_answer_required,
  });
  await required.check();
  await dialog
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await expect(required).toBeChecked();
  await customQuestion
    .getByRole("button", {
      name: m.project_survey_remove_question({ number: "1" }),
    })
    .click();
  const preview = dialog.getByRole("button", {
    name: messages.authoring_preview,
    exact: true,
  });
  await dialog
    .getByRole("button", { name: messages.project_survey_add_option })
    .click();
  await dialog
    .getByRole("textbox", { name: m.project_survey_option({ number: "8" }) })
    .fill("Unknown");
  await preview.click();
  await expect(dialog.getByRole("radio")).toHaveCount(8);
  await dialog
    .getByRole("button", { name: messages.project_survey_finish_preview })
    .click();
  await dialog
    .getByRole("button", { name: messages.project_survey_add_option })
    .click();
  const option = "Not listed – I use a different age range";
  await dialog
    .getByRole("textbox", { name: m.project_survey_option({ number: "9" }) })
    .fill(option);
  const allowText = dialog.getByRole("checkbox", {
    name: `${messages.survey_allow_option_text} · ${m.project_survey_option({ number: "9" })}`,
    exact: true,
  });
  await allowText.press("Space");
  await expect(allowText).toBeChecked();
  await required.check();
  await preview.click();
  const search = dialog.getByRole("combobox");
  const finish = dialog.getByRole("button", {
    name: messages.project_survey_finish_preview,
  });
  await expect(finish).toBeDisabled();
  await dialog
    .getByRole("button", { name: messages.survey_response_privacy })
    .press("Tab");
  await expect(search).toBeFocused();
  await expect(search).toHaveAccessibleDescription(
    messages.project_survey_choose_one,
  );
  await search.fill("listed");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: option }).click();
  await expect(search).toHaveValue(option);
  const detail = dialog.getByRole("textbox");
  await expect(detail).toHaveAccessibleName(
    `${messages.survey_option_specify} – ${option}`,
  );
  await expect(finish).toBeEnabled();
  await detail.fill("Somewhere else");
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(
    dialog.getByText(m.survey_option_text({ option })),
  ).toBeVisible();
  await expect(detail).toHaveValue("Somewhere else");
  await search.fill("18");
  await page.getByRole("option", { name: "18–24" }).click();
  await expect(detail).toHaveCount(0);
  await search.fill("listed");
  await page.getByRole("option", { name: option }).click();
  await expect(detail).toHaveValue("");
  await finish.click();
  await expect(preview).toBeFocused();
  await expect(allowText).toBeChecked();
  await dialog
    .getByRole("button", { name: messages.project_survey_apply })
    .click();
  await save.click();
  const impact = page.getByRole("dialog", {
    name: messages.survey_impact_title,
  });
  await expect(impact).toContainText(messages.survey_impact_project);
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(1);
  expect(writes).toHaveLength(0);
  await commit(
    impact.getByRole("button", { name: messages.survey_impact_save }),
  );
  expect(writes[0].questions[0].options[8]).toMatchObject({
    label: option,
    allowsText: true,
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page
    .getByRole("button", { name: new RegExp(messages.survey_edit_questions) })
    .click();
  await expect(allowText).toBeChecked();
  const warning = dialog.getByText(messages.survey_option_text_clear_warning);
  await expect(warning).toHaveCount(0);
  await allowText.press("Space");
  await expect(allowText).toHaveAccessibleDescription(
    messages.survey_option_text_clear_warning,
  );
  await expect(warning).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await allowText.press("Space");
  await expect(warning).toHaveCount(0);
});
