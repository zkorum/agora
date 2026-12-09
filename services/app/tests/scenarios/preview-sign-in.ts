import { expect, type Page } from "@playwright/test";

import * as m from "#lib/paraglide/messages.js";
import { isLocale } from "#lib/paraglide/runtime.js";

export async function signInAsJamie(page: Page) {
  const locale = await page.locator("html").getAttribute("lang");
  if (!isLocale(locale)) throw new Error("Missing page locale");
  await page
    .getByRole("button", {
      name: m.app_account_login({}, { locale }),
      exact: true,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: m.auth_preview_jamie({}, { locale }) })
    .click();
}

export async function openMyOrganizations(page: Page) {
  await page
    .getByRole("button", { name: m.app_account_menu_for({ name: "jamie" }) })
    .click();
  const entry = page.getByRole("menuitem", {
    name: m.app_account_organizations(),
  });
  await expect(entry).toHaveAttribute("href", "/organizations");
  await entry.press("Enter");
}
