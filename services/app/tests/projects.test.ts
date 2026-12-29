import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };

test("signed-out Projects invites login without opening a dialog or creating a project", async ({
  page,
}) => {
  await page.goto("/projects");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: messages.project_create_projects_heading,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("button", {
      name: messages.project_list_create,
      exact: true,
    }),
  ).toBeVisible();
  await expect(main.getByRole("article")).toHaveCount(0);
  await expect(main).toContainText(messages.project_list_sign_in_description);
});

test("visitors can open legal and privacy links from mobile settings before login", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/projects");
  const navigation = page.getByRole("button", { name: messages.nav_open_menu });
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await navigation.click();
  await expect(
    page.getByRole("dialog", { name: messages.app_nav_workspace }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.app_account_settings, exact: true })
    .click();

  const settings = page.getByRole("dialog", {
    name: messages.app_account_settings,
    exact: true,
  });
  await expect(settings).toBeVisible();
  await expect(settings.locator("footer")).toHaveCount(0);
  await expect(
    settings.getByRole("combobox", {
      name: messages.settings_display_language,
    }),
  ).toHaveValue("English");
  await expect(
    settings.getByText(messages.settings_delete_account, { exact: true }),
  ).toHaveCount(0);

  const legalSection = settings.getByRole("button", {
    name: messages.legal_and_privacy,
    exact: true,
  });
  await legalSection.click();
  const legal = page.getByRole("dialog", {
    name: messages.legal_and_privacy,
    exact: true,
  });
  const back = legal.getByRole("button", {
    name: messages.app_account_settings,
    exact: true,
  });
  await expect(back).toBeFocused();
  for (const [name, path] of [
    [messages.legal_and_privacy, "/legal"],
    [messages.settings_privacy_policy, "/legal/privacy"],
    [messages.settings_terms_of_service, "/legal/terms"],
    [messages.settings_community_guidelines, "/legal/guidelines"],
  ]) {
    const link = legal.getByRole("link", { name, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", path);
    await expect(link).not.toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
  const privacy = legal.getByRole("link", {
    name: messages.settings_privacy_policy,
    exact: true,
  });
  await privacy.press("Enter");
  await expect(page).toHaveURL("/legal/privacy");
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.participant_activity_back })
    .click();
  await expect(privacy).toBeFocused();
  await back.click();
  await expect(legalSection).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(settings).not.toBeVisible();
  await expect(navigation).toBeFocused();
});

test("visitors can switch display language from the collapsed workspace sidebar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/projects?source=invite");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await page.getByRole("button", { name: messages.app_nav_collapse }).click();
  await expect(
    page.getByRole("button", { name: messages.app_nav_expand }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.app_account_settings, exact: true })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.app_account_settings,
    exact: true,
  });
  const language = settings.getByRole("combobox", {
    name: messages.settings_display_language,
  });
  await expect(language).toHaveValue("English");
  await language.fill("fran");
  await page.getByRole("option", { name: "Français", exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/manage\?source=invite$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});
