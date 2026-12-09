import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };

test("project creation is unavailable without an explicitly enabled adapter", async ({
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
  const create = page.getByRole("button", {
    name: messages.project_create_title,
    exact: true,
  });
  await expect(create.first()).toBeVisible();
  for (const button of await create.all()) {
    await expect(button).toBeDisabled();
  }
  await expect(
    page.getByText("Civic Tomorrow Collective", { exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test("visitors can open general settings from mobile navigation before login", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/projects");
  const navigation = page.getByRole("button", { name: messages.nav_open_menu });
  await expect(async () => {
    await navigation.click();
    await expect(
      page.getByRole("dialog", { name: messages.app_nav_workspace }),
    ).toBeVisible({ timeout: 1000 });
  }).toPass();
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
  for (const [name, path] of [
    [messages.settings_privacy_policy, "privacy"],
    [messages.settings_terms_of_service, "terms"],
    [messages.settings_community_guidelines, "guidelines"],
  ]) {
    const link = settings.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute(
      "href",
      `https://www.agoracitizen.app/legal/${path}/`,
    );
    await expect(link).toHaveAttribute("target", "_blank");
  }
  await expect(
    settings.getByText(messages.settings_delete_account, { exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(settings).not.toBeVisible();
  await expect(navigation).toBeFocused();
});

test("visitors can switch display language from the collapsed workspace sidebar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/projects?source=invite");
  await expect(async () => {
    await page.getByRole("button", { name: messages.app_nav_collapse }).click();
    await expect(
      page.getByRole("button", { name: messages.app_nav_expand }),
    ).toBeVisible({ timeout: 1000 });
  }).toPass();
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
  await expect(page).toHaveURL(/\/fr\/projects\?source=invite$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test.describe("project SSR", () => {
  test.use({ javaScriptEnabled: false });

  test("renders the project shell before browser mock data is available", async ({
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
    await expect(page.getByRole("main")).toBeVisible();
    await expect(
      page.getByText("Civic Tomorrow Collective", { exact: true }),
    ).toHaveCount(0);
  });
});
