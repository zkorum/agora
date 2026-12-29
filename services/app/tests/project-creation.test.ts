import { expect, type Page, test } from "@playwright/test";

import { z } from "zod";

import messages from "../messages/en.json" with { type: "json" };
import fa from "../messages/fa.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import { provisionExistingDevice } from "./scenarios/existing-device.js";
import {
  completeEmailLogin,
  expectBearerToken,
  mockEmptyProjectList,
  mockReturningLogin,
  provisionSignedInDevice,
  signedInSession,
} from "./scenarios/workspace-session.js";

const createOwner = {
  organizationSlugId: "qB-lWum",
  canManageOwners: false,
  name: "Town council",
};
const projectData = z.object({
  projectSlugId: z.string(),
  ownerOrganizationSlugIds: z.array(z.string()).min(1),
  projectTitle: z.string(),
});
const submittedProject = projectData.extend({
  projectSlugId: z.string().regex(/^[A-Za-z0-9_-]{7}$/u),
  participationMode: z.string(),
  emailUpdates: z.discriminatedUnion("enabled", [
    z.object({ enabled: z.literal(false) }),
    z.object({ enabled: z.literal(true), contactEmail: z.string() }),
  ]),
  languageSettings: z.object({
    dynamicTranslationEnabled: z.boolean(),
    targetLanguageCodes: z.array(z.string()),
  }),
});

async function fixtureProjectCreation(page: Page) {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  await page.route("**/api/v1/project/management/create-options", (route) =>
    route.fulfill({
      json: {
        organizations: [createOwner],
        defaultOwnerOrganizationSlugId: createOwner.organizationSlugId,
      },
    }),
  );
  const attempts: z.infer<typeof submittedProject>[] = [];
  await page.route("**/api/v1/project/management/create", (route) => {
    expectBearerToken(route.request());
    const request = submittedProject.parse(route.request().postDataJSON());
    attempts.push(request);
    return route.fulfill({
      json: { projectSlugId: request.projectSlugId },
    });
  });
  await page.route(
    "**/api/v1/project/management/{navigation,overview}",
    (route) => {
      const request = submittedProject
        .pick({ projectSlugId: true })
        .parse(route.request().postDataJSON());
      const project = attempts.find(
        (attempt) => attempt.projectSlugId === request.projectSlugId,
      );
      return project
        ? route.fulfill({
            json: {
              title: project.projectTitle,
              ...(route.request().url().endsWith("/navigation")
                ? { access: "managing" }
                : { draftCount: 0, publishedCount: 0 }),
              conversations: [],
            },
          })
        : route.fulfill({ status: 404, json: {} });
    },
  );
  return attempts;
}

test("mobile RTL creation validates the title and opens the localized project without reloading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 874 });
  const attempts = await fixtureProjectCreation(page);
  await page.goto("/fa/manage");
  await expect(
    page.getByRole("heading", { name: fa.project_create_empty, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByText(fa.org_mine)).toHaveCount(0);
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) navigations.push(request.url());
  });
  await page
    .getByRole("main")
    .getByRole("button", { name: fa.project_list_create, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: fa.project_create_title });
  const title = dialog.getByRole("textbox", { name: fa.project_create_name });
  const submit = dialog.getByRole("button", {
    name: fa.project_create_submit,
    exact: true,
  });
  await expect(dialog).toHaveAttribute("dir", "rtl");
  await expect(submit).toBeEnabled();
  await expect(title).toHaveValue("");
  await expect(title).not.toBeFocused();
  await dialog
    .getByRole("button", { name: fa.project_workspace_help_choose })
    .click();
  await expect(page.getByText(fa.project_workspace_email_help)).toBeVisible();
  await expect(page.getByText(fa.project_create_strong)).toHaveCount(0);
  expect(
    await page
      .getByRole("dialog")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await page
    .getByRole("button", { name: fa.help_dialog_done, exact: true })
    .click();
  await submit.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription(
    fa.project_form_name_required,
  );
  expect(attempts).toEqual([]);
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);

  const name = "پروژه محله";
  await title.fill(name);
  await submit.click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  expect(attempts).toMatchObject([
    {
      projectSlugId: expect.any(String),
      projectTitle: name,
      ownerOrganizationSlugIds: [createOwner.organizationSlugId],
    },
  ]);
  const { projectSlugId } = submittedProject.parse(attempts.at(0));
  await expect(page).toHaveURL(`/fa/manage/project/${projectSlugId}`);
  expect(navigations).toEqual([]);
});

test("only administered organizations can be added as equal co-owners", async ({
  page,
}) => {
  const attempts = await fixtureProjectCreation(page);
  const first = {
    organizationSlugId: "senderA",
    name: "Library",
    canManageOwners: true,
  };
  const second = {
    organizationSlugId: "senderB",
    name: "Parks",
    canManageOwners: true,
  };
  await page.route("**/api/v1/project/management/create-options", (route) =>
    route.fulfill({
      json: {
        organizations: [createOwner, first, second],
        defaultOwnerOrganizationSlugId: createOwner.organizationSlugId,
      },
    }),
  );
  await page.goto("/manage");
  await page
    .getByRole("main")
    .getByRole("button", { name: messages.project_list_create })
    .click();
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  const owner = dialog.getByRole("combobox", { name: messages.org_managing });
  const add = dialog.getByRole("button", {
    name: messages.project_create_add_co_owner,
  });
  await expect(owner).toContainText(createOwner.name);
  await expect(add).toHaveCount(0);
  await owner.click();
  await page.getByRole("option", { name: first.name }).click();
  async function addOnlyEligibleOwner(name: string) {
    await add.click();
    await dialog
      .getByRole("combobox", { name: messages.project_create_add_co_owner })
      .click();
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.getByRole("option", { name }).click();
  }
  await addOnlyEligibleOwner(second.name);
  await expect(
    dialog
      .getByRole("list", { name: messages.project_create_owner_heading })
      .getByRole("listitem"),
  ).toHaveCount(2);
  await dialog
    .getByRole("button", {
      name: `${messages.project_ownership_remove} ${first.name}`,
    })
    .click();
  await expect(owner).toBeFocused();
  await expect(owner).toContainText(second.name);
  await addOnlyEligibleOwner(first.name);
  await dialog
    .getByRole("textbox", { name: messages.project_create_name })
    .fill("Shared garden");
  await dialog
    .getByRole("button", { name: messages.project_create_submit })
    .click();
  await expect(
    page.getByRole("heading", { name: "Shared garden" }),
  ).toBeVisible();
  expect(attempts).toMatchObject([
    {
      ownerOrganizationSlugIds: [
        second.organizationSlugId,
        first.organizationSlugId,
      ],
    },
  ]);
});

test("creation sends the chosen language and email defaults only after explicit verification settings and a valid contact", async ({
  page,
}) => {
  const attempts = await fixtureProjectCreation(page);
  await page.goto("/manage");
  await expect(
    page.getByRole("heading", { name: messages.project_create_empty }),
  ).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("button", { name: messages.project_list_create, exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  const updates = dialog.getByRole("combobox", {
    name: messages.project_create_email_updates,
    exact: true,
  });
  const authentication = dialog.getByRole("combobox", {
    name: messages.project_create_authentication,
    exact: true,
  });
  const ask = page.getByRole("option", {
    name: messages.project_create_email_ask,
    exact: true,
  });
  const confirmation = page.getByRole("dialog", {
    name: messages.project_email_updates_switch_title,
  });
  const title = dialog.getByRole("textbox", {
    name: messages.project_create_name,
  });
  await authentication.click();
  await expect(page.getByRole("option")).toHaveText([
    messages.project_create_guest,
    messages.project_create_account,
    messages.project_create_email,
  ]);
  await page.keyboard.press("Escape");
  await updates.click();
  await ask.click();
  await expect(confirmation).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(updates).toBeFocused();
  await expect(updates).toContainText(messages.project_create_email_off);
  await updates.click();
  await ask.click();
  await confirmation
    .getByRole("button", {
      name: messages.project_email_updates_switch_confirm,
    })
    .click();
  await expect(authentication).toHaveText(messages.project_create_email);

  const contact = dialog.getByLabel(messages.project_create_contact_email, {
    exact: true,
  });
  const submit = dialog.getByRole("button", {
    name: messages.project_create_submit,
    exact: true,
  });
  await expect(contact).toHaveValue("");
  await expect(contact).toHaveAttribute("autocomplete", "off");
  await contact.fill("team@example");
  await submit.click();
  await expect(title).toBeFocused();
  const warning = dialog
    .getByRole("link", { name: messages.project_create_details })
    .or(
      dialog.getByRole("link", { name: messages.project_create_email_updates }),
    );
  await expect(warning).toHaveText([messages.project_create_details]);
  await title.fill("Town planning");
  await expect(warning).toHaveText([messages.project_create_email_updates]);
  await warning.click();
  await expect(contact).toBeFocused();
  await expect(contact).toHaveAccessibleDescription(
    `${messages.project_create_contact_email_public} ${messages.project_form_email_invalid}`,
  );
  expect(attempts).toEqual([]);
  await contact.fill("TEAM@Example.ORG");
  await expect(warning).toHaveCount(0);
  const languages = dialog.getByRole("combobox", {
    name: messages.project_create_additional_languages,
    exact: true,
  });
  await expect(languages).toBeDisabled();
  const translation = dialog.getByRole("switch", {
    name: messages.project_create_dynamic_translation,
  });
  await translation.click();
  await languages.click();
  await page.getByRole("option", { name: "Français", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(translation).toBeDisabled();
  await submit.click();
  await expect(page).toHaveURL(/\/manage\/project\/[A-Za-z0-9_-]{7}$/u);
  expect(attempts).toMatchObject([
    {
      ownerOrganizationSlugIds: [createOwner.organizationSlugId],
      participationMode: "email_verification",
      emailUpdates: { enabled: true, contactEmail: "TEAM@Example.ORG" },
      languageSettings: {
        dynamicTranslationEnabled: true,
        targetLanguageCodes: ["fr"],
      },
    },
  ]);
});

test("New project cancels without writing and recovers a lost reply after reload", async ({
  page,
}) => {
  await provisionExistingDevice(page);
  let userId = signedInSession.userId;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "signed-in", userId } }),
  );
  await mockEmptyProjectList(page);
  let hasOwner = false;
  await page.route("**/api/v1/project/management/create-options", (route) =>
    route.fulfill({
      json: hasOwner
        ? {
            organizations: [createOwner],
            defaultOwnerOrganizationSlugId: createOwner.organizationSlugId,
          }
        : { organizations: [] },
    }),
  );
  const attempts: z.infer<typeof projectData>[] = [];
  await page.route("**/api/v1/project/management/create", async (route) => {
    expectBearerToken(route.request());
    const request = projectData.parse(route.request().postDataJSON());
    attempts.push(request);
    if (attempts.length > 1) {
      await route.fulfill({
        json: { projectSlugId: request.projectSlugId },
      });
      return;
    }
    // The scenario records the committed project, then loses the write reply.
    await route.abort("connectionreset");
  });
  let canReadProject = false;
  let missing = false;
  await page.route(
    "**/api/v1/project/management/{navigation,overview}",
    async (route) => {
      const { projectSlugId } = projectData
        .pick({ projectSlugId: true })
        .parse(route.request().postDataJSON());
      const project = attempts.find(
        (attempt) => attempt.projectSlugId === projectSlugId,
      );
      expect(project).toBeDefined();
      if (missing) {
        await route.fulfill({ status: 404, json: {} });
        return;
      }
      if (!canReadProject) {
        await route.fulfill({ status: 503, json: {} });
        return;
      }
      await route.fulfill({
        json: {
          title: project?.projectTitle,
          ...(route.request().url().endsWith("/navigation")
            ? { access: "managing" }
            : { draftCount: 0, publishedCount: 0 }),
          conversations: [],
        },
      });
    },
  );

  await page.goto("/manage");
  const opener = page.getByRole("button", {
    name: messages.project_list_create,
  });
  await expect(
    page.getByRole("heading", { name: messages.project_create_empty }),
  ).toBeVisible();
  await opener.click();
  const missingOrganization = page.getByRole("dialog", {
    name: messages.project_create_organization_first,
  });
  await expect(missingOrganization).toBeVisible();
  await missingOrganization
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  expect(attempts).toHaveLength(0);
  hasOwner = true;
  await opener.click();
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  const title = dialog.getByRole("textbox", {
    name: messages.project_create_name,
  });
  await expect(title).toHaveValue("");
  await expect(title).toBeFocused();
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
  expect(attempts).toHaveLength(0);

  await opener.click();
  await title.fill("Town square");
  await dialog
    .getByRole("button", { name: messages.project_create_submit })
    .click();
  const check = page.getByRole("button", {
    name: messages.project_create_check_again,
  });
  await expect(check).toBeEnabled();
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({
    ownerOrganizationSlugIds: [createOwner.organizationSlugId],
    projectTitle: "Town square",
  });
  userId = "e5364960-2bc0-4103-9c46-50df19002dd4";
  await page.reload();
  await expect(opener).toBeEnabled();
  await expect(check).toHaveCount(0);
  expect(attempts).toHaveLength(1);
  userId = signedInSession.userId;
  await page.reload();
  await expect(check).toBeEnabled();
  canReadProject = true;
  await check.click();
  await expect(page).toHaveURL(`/manage/project/${attempts[0]?.projectSlugId}`);
  await expect(
    page.getByRole("heading", { name: "Town square", exact: true }),
  ).toBeVisible();
  expect(attempts).toHaveLength(1);

  await page.goBack();
  await expect(opener).toBeEnabled();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Town square", exact: true }),
  ).toBeVisible();
  const sidebarCreate = page.getByRole("button", {
    name: messages.app_nav_new_project,
    exact: true,
  });
  await sidebarCreate.click();
  await expect(title).toHaveValue("");
  await title.fill("Youth consultation");
  await dialog
    .getByRole("button", { name: messages.project_create_submit })
    .click();
  await expect(
    page.getByRole("heading", { name: "Youth consultation", exact: true }),
  ).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]?.projectSlugId).not.toBe(attempts[0]?.projectSlugId);
  await sidebarCreate.click();
  await page.route("**/api/v1/project/management/create", async (route) => {
    attempts.push(projectData.parse(route.request().postDataJSON()));
    missing = true;
    await route.abort("connectionreset");
  });
  await title.fill("Community garden");
  const body = dialog.getByRole("textbox", {
    name: messages.project_create_body,
    exact: true,
  });
  await body.fill("Where should we plant trees?");
  await dialog
    .getByRole("button", { name: messages.project_create_submit })
    .click();
  const stop = dialog.getByRole("button", {
    name: messages.project_create_stop_checking,
  });
  await expect(stop).toBeEnabled();
  await expect(body).toBeDisabled();
  await stop.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Community garden");
  await expect(title).toBeEditable();
  await expect(body).toHaveText("Where should we plant trees?");
  await expect(body).toBeEditable();
  await expect(
    dialog.getByRole("button", { name: messages.project_create_submit }),
  ).toBeEnabled();
  expect(attempts).toHaveLength(3);
});

test("no eligible owner: cancel, recover the exact organization, then explicitly create the project", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  const organizationData = z.object({
    organizationSlugId: z.string().regex(/^[A-Za-z0-9_-]{7}$/),
    displayName: z.string(),
    organizationHandle: z.literal("town-council"),
    defaultLanguageCode: z.string(),
  });
  const organizationWrites: z.infer<typeof organizationData>[] = [];
  const projects: z.infer<typeof projectData>[] = [];
  let canReadMembership = false;
  await page.route("**/api/v1/organization/handle/suggest", (route) =>
    route.fulfill({ json: { organizationHandle: "town-council" } }),
  );
  await page.route(
    "**/api/v1/organization/management/create",
    async (route) => {
      expectBearerToken(route.request());
      organizationWrites.push(
        organizationData.parse(route.request().postDataJSON()),
      );
      await route.abort("connectionreset");
    },
  );
  await page.route("**/api/v1/organization/memberships/list", async (route) => {
    if (!canReadMembership) {
      await route.fulfill({ status: 503, json: {} });
      return;
    }
    await route.fulfill({
      json: {
        organizations: organizationWrites.map(
          ({ organizationSlugId, displayName }) => ({
            organizationSlugId,
            name: displayName,
            role: "admin",
          }),
        ),
      },
    });
  });
  await page.route(
    "**/api/v1/project/management/create-options",
    async (route) => {
      const org = organizationWrites.at(0);
      await route.fulfill({
        json: org
          ? {
              organizations: [
                {
                  organizationSlugId: org.organizationSlugId,
                  name: org.displayName,
                  canManageOwners: true,
                },
              ],
              defaultOwnerOrganizationSlugId: org.organizationSlugId,
            }
          : { organizations: [] },
      });
    },
  );
  await page.route("**/api/v1/project/management/create", async (route) => {
    const project = projectData.parse(route.request().postDataJSON());
    projects.push(project);
    await route.fulfill({
      json: { projectSlugId: project.projectSlugId },
    });
  });
  await page.route(
    "**/api/v1/project/management/{navigation,overview}",
    (route) =>
      route.fulfill({
        json: {
          title: projects.at(0)?.projectTitle,
          ...(route.request().url().endsWith("/navigation")
            ? { access: "managing" }
            : { draftCount: 0, publishedCount: 0 }),
          conversations: [],
        },
      }),
  );

  await page.goto("/manage");
  const opener = page.getByRole("button", {
    name: messages.project_list_create,
  });
  const createOrganization = page.getByRole("button", {
    name: messages.org_create,
    exact: true,
  });
  await expect(
    page.getByRole("heading", { name: messages.project_create_empty }),
  ).toBeVisible();
  await opener.click();
  await createOrganization.click();
  await page
    .getByRole("textbox", { name: messages.org_name })
    .fill("Town council");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(organizationWrites).toHaveLength(0);
  expect(projects).toHaveLength(0);

  await opener.click();
  await createOrganization.click();
  await page
    .getByRole("textbox", { name: messages.org_name })
    .fill("Town council");
  await createOrganization.click();
  await expect(
    page.getByText(messages.org_create_check_unavailable),
  ).toBeVisible();
  expect(organizationWrites).toHaveLength(1);
  expect(projects).toHaveLength(0);

  await page.reload();
  await expect(
    page.getByRole("heading", { name: messages.project_create_empty }),
  ).toBeVisible();
  await opener.click();
  await expect(
    page.getByRole("dialog", { name: messages.org_create_check_title }),
  ).toBeVisible();
  canReadMembership = true;
  await page
    .getByRole("button", { name: messages.project_create_check_again })
    .click();
  const projectDialog = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  await expect(
    projectDialog.getByText("Town council", { exact: true }),
  ).toBeVisible();
  expect(organizationWrites).toHaveLength(1);
  expect(projects).toHaveLength(0);

  await projectDialog
    .getByRole("textbox", { name: messages.project_create_name })
    .fill("Town square");
  await projectDialog
    .getByRole("button", { name: messages.project_create_submit })
    .click();
  await expect(
    page.getByRole("heading", { name: "Town square", exact: true }),
  ).toBeVisible();
  expect(organizationWrites).toHaveLength(1);
  expect(projects).toHaveLength(1);
  expect(projects[0]).toMatchObject({
    ownerOrganizationSlugIds: [organizationWrites[0]?.organizationSlugId],
    projectTitle: "Town square",
  });
});

test("the organization warning leads back from Languages to inline retry without losing the draft", async ({
  page,
}) => {
  const attempts = await fixtureProjectCreation(page);
  let available = false;
  await page.route("**/api/v1/project/management/create-options", (route) =>
    available ? route.fallback() : route.fulfill({ status: 503, json: {} }),
  );
  await page.goto("/fr/manage");
  await page
    .getByRole("main")
    .getByRole("button", { name: fr.project_list_create })
    .click();
  const dialog = page.getByRole("dialog", { name: fr.project_create_title });
  const title = dialog.getByRole("textbox", { name: fr.project_create_name });
  await title.fill("Conseil municipal");
  const retry = dialog.getByRole("button", { name: fr.project_create_retry });
  await expect(retry).toHaveAccessibleDescription(
    fr.project_create_options_error,
  );
  await dialog
    .getByText(fr.project_create_languages_description)
    .scrollIntoViewIfNeeded();
  await expect(retry).not.toBeInViewport();
  const warning = dialog.getByRole("link", {
    name: fr.project_create_owner_heading,
  });
  await warning.focus();
  await page.keyboard.press("Enter");
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport();
  available = true;
  await page.keyboard.press("Enter");
  await expect(warning).toHaveCount(0);
  await expect(
    dialog.getByRole("combobox", { name: fr.org_managing }),
  ).toBeFocused();
  await expect(title).toHaveValue("Conseil municipal");
  await expect(
    dialog.getByRole("button", { name: fr.project_create_submit }),
  ).toBeEnabled();
  expect(attempts).toHaveLength(0);
});

test("losing the last eligible owner keeps the project draft through organization cancellation", async ({
  page,
}) => {
  await fixtureProjectCreation(page);
  let writes = 0;
  await page.route("**/api/v1/project/management/create", (route) => {
    writes++;
    return route.fulfill({ status: 403, json: {} });
  });
  await page.route("**/api/v1/project/management/create-options", (route) =>
    writes ? route.fulfill({ json: { organizations: [] } }) : route.fallback(),
  );
  await page.goto("/manage");
  await page
    .getByRole("main")
    .getByRole("button", { name: messages.project_list_create })
    .click();
  const project = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  const title = project.getByRole("textbox", {
    name: messages.project_create_name,
  });
  const submit = project.getByRole("button", {
    name: messages.project_create_submit,
  });
  await title.fill("Keep this draft");
  await submit.click();
  const create = project.getByRole("button", { name: messages.org_create });
  await expect(create).toBeFocused();
  await expect(
    project.getByText(messages.project_create_organization_error),
  ).toHaveCount(0);
  await create.click();
  await expect(
    page.getByRole("dialog", {
      name: messages.project_create_organization_first,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await expect(title).toHaveValue("Keep this draft");
  await expect(submit).toBeDisabled();
  expect(writes).toBe(1);
});

test("a new organization that loses eligibility is not replaced by the default owner", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  const otherOwner = {
    organizationSlugId: "qB-lWum",
    name: "Other owner",
    canManageOwners: false,
  };
  await page.route("**/api/v1/organization/handle/suggest", (route) =>
    route.fulfill({ json: { organizationHandle: "town-council" } }),
  );
  let created = false;
  await page.route("**/api/v1/project/management/create-options", (route) =>
    route.fulfill({
      json: created
        ? {
            organizations: [otherOwner],
            defaultOwnerOrganizationSlugId: otherOwner.organizationSlugId,
          }
        : { organizations: [] },
    }),
  );
  await page.route("**/api/v1/organization/management/create", (route) => {
    const { organizationSlugId } = z
      .object({ organizationSlugId: z.string() })
      .parse(route.request().postDataJSON());
    created = true;
    return route.fulfill({
      json: { organizationSlugId, organizationHandle: "town-council" },
    });
  });
  await page.goto("/manage");
  await expect(
    page.getByRole("heading", { name: messages.project_create_empty }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.project_list_create })
    .click();
  const dialog = page.getByRole("dialog");
  const create = dialog.getByRole("button", {
    name: messages.org_create,
    exact: true,
  });
  await create.click();
  await dialog
    .getByRole("textbox", { name: messages.org_name })
    .fill("Town council");
  await create.click();
  const save = dialog.getByRole("button", {
    name: messages.project_create_submit,
  });
  await expect(dialog.getByRole("status")).toHaveText(
    messages.project_create_choose_organization,
  );
  await expect(save).toBeDisabled();
  await dialog.getByRole("combobox", { name: messages.org_managing }).click();
  await page.getByRole("option", { name: otherOwner.name }).click();
  await expect(save).toBeEnabled();
});

test("the default owner survives a failed refresh but not a confirmed denial", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  const organization = {
    organizationSlugId: "testOrg",
    name: "Town council",
  };
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: { organizations: [{ ...organization, role: "manager" }] },
    }),
  );
  let status = 200;
  const optionsPath = "**/api/v1/project/management/create-options";
  await page.route(optionsPath, (route) =>
    route.fulfill({
      status,
      json:
        status === 200
          ? {
              organizations: [{ ...organization, canManageOwners: false }],
              defaultOwnerOrganizationSlugId: organization.organizationSlugId,
            }
          : {},
    }),
  );
  await page.goto("/organizations");
  const membership = page
    .getByRole("listitem")
    .filter({ hasText: organization.name });
  const badge = membership.getByText(messages.org_default);
  await expect(badge).toBeVisible();
  await membership.getByRole("link").click();
  await expect(page).toHaveURL(
    `/organizations/${organization.organizationSlugId}`,
  );
  status = 503;
  await page.goBack();
  const retry = page.getByRole("button", {
    name: messages.auth_retry,
    exact: true,
  });
  await expect(retry).toBeEnabled();
  await expect(badge).toBeVisible();
  status = 403;
  await retry.click();
  await expect(badge).toHaveCount(0);
  status = 503;
  const refresh = page.waitForResponse(
    (response) =>
      response.url().endsWith("/create-options") && response.status() === 503,
  );
  await retry.click();
  await refresh;
  await expect(retry).toBeEnabled();
  await expect(badge).toHaveCount(0);
  await expect(membership.getByRole("link")).toBeVisible();
});

test("signed-out Create cancels or returns from login without creating", async ({
  page,
}) => {
  await mockReturningLogin(page);
  let projectRequests = 0;
  let listReads = 0;
  await page.route("**/api/v1/project/management/**", async (route) => {
    projectRequests++;
    await route.abort();
  });
  await page.route("**/api/v1/project/management/list", async (route) => {
    listReads++;
    await route.fulfill({ json: { projects: [] } });
  });
  await page.goto("/manage");
  const opener = page.getByRole("button", {
    name: messages.project_list_create,
  });
  const sidebarCreate = page.getByRole("button", {
    name: messages.app_nav_new_project,
    exact: true,
  });
  await expect(sidebarCreate).toBeEnabled();
  await sidebarCreate.press("Enter");
  const login = page.getByRole("dialog", { name: messages.app_account_login });
  await expect(login).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(login).not.toBeVisible();
  await expect(sidebarCreate).toBeFocused();
  await expect(page).toHaveURL("/manage");
  expect(projectRequests).toBe(0);
  expect(listReads).toBe(0);

  await page.setViewportSize({ width: 375, height: 667 });
  const menu = page.getByRole("button", { name: messages.nav_open_menu });
  await menu.click();
  await sidebarCreate.click();
  await expect(login).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  expect(projectRequests).toBe(0);

  await opener.click();
  await completeEmailLogin({ page, labels: messages });
  await expect(page).toHaveURL("/manage");
  await expect(opener).toBeEnabled();
  await expect.poll(() => listReads).toBeGreaterThan(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(projectRequests).toBe(0);
});
