import { expect, test } from "@playwright/test";

import * as m from "#lib/paraglide/messages.js";

import de from "../messages/de.json" with { type: "json" };
import messages from "../messages/en.json" with { type: "json" };
import {
  openMyOrganizations,
  signInAsJamie,
} from "./scenarios/preview-sign-in.js";

test.beforeEach(async ({ context }) => {
  await context.route("**/api/v1/**", (route) => {
    if (route.request().url().endsWith("/auth/phone/policy"))
      return route.fulfill({ json: { mode: "disabled" } });
    if (!route.request().url().endsWith("/auth/check-login-status"))
      throw new Error(
        "Local organization flow attempted a private API request",
      );
    return route.fulfill({
      json: {
        loggedInStatus: {
          isKnown: false,
          isRegistered: false,
          isLoggedIn: false,
          credentials: { email: null, phone: null, rarimo: null },
        },
      },
    });
  });
});

test("My organizations returns to the inbox entry it was opened from", async ({
  page,
}) => {
  const inbox = "/notifications?filter=unread#invitations";
  await page.goto(inbox);
  await signInAsJamie(page);
  await openMyOrganizations(page);
  const invitations = page.getByRole("tab", {
    name: messages.org_invitations_tab,
  });
  await invitations.click();
  await page.getByRole("searchbox").fill("Valley");
  await expect(page).toHaveURL("/organizations?tab=invitations");
  await page.getByRole("link", { name: messages.org_review }).click();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.org_mine })
    .click();
  await expect(invitations).toHaveAttribute("aria-selected", "true");
  const back = page.getByRole("banner").getByRole("link", {
    name: messages.app_nav_notifications,
    exact: true,
  });
  await back.click();
  await expect(page).toHaveURL(inbox);
  await page.goForward();
  await expect(back).toBeVisible();
});

for (const locale of ["en", "ar"] as const) {
  test(`membership search and default actions work independently of layout (${locale})`, async ({
    page,
  }) => {
    const phone = locale === "ar";
    await page.setViewportSize({
      width: phone ? 375 : 1440,
      height: phone ? 667 : 900,
    });
    const route = `${phone ? "/ar" : ""}/organizations`;
    await page.goto(route);
    await signInAsJamie(page);
    const options = { locale };
    const search = page.getByRole("searchbox", {
      name: m.explore_search_organizations({}, options),
    });
    const civic = "Civic Tomorrow Collective";
    const riverside = "Riverside Trust";
    const menuFor = (name: string) =>
      page.getByRole("button", { name: m.org_actions({ name }, options) });
    const makeDefault = page.getByRole("menuitem", {
      name: m.org_make_default({}, options),
    });
    const linkFor = (name: string) =>
      page.getByRole("link", { name: m.org_open({ name }, options) });
    const card = page.getByRole("listitem").filter({ has: linkFor(civic) });
    await expect(card).toContainText(m.org_default({}, options));
    await expect(menuFor(civic)).toHaveCount(0);
    await expect(menuFor("Harbour Energy Co-op")).toHaveCount(0);
    await expect(
      page.locator(
        "a[href*='personal-organization'], a[href$='/organizations/valley-trails']",
      ),
    ).toHaveCount(0);
    await search.fill("  riverSIDE ");
    await page
      .getByRole("radio", { name: m.collection_list({}, options) })
      .click();
    const row = page.getByRole("row").filter({ has: linkFor(riverside) });
    await expect(row).toContainText(m.org_manager({}, options));
    await expect(menuFor(civic)).toHaveCount(0);
    await menuFor(riverside).click();
    await makeDefault.click();
    await expect(page).toHaveURL(route);
    await expect(row).toContainText(m.org_default({}, options));
    await expect(menuFor(riverside)).toHaveCount(0);
    await search.fill("Civic");
    await menuFor(civic).press("Enter");
    await expect(page.getByRole("menuitem")).toHaveCount(1);
    await makeDefault.press("Enter");
    await expect(linkFor(civic)).toBeFocused();
    await expect(
      page.getByRole("row").filter({ has: linkFor(civic) }),
    ).toContainText(m.org_default({}, options));
    await page
      .getByRole("radio", { name: m.collection_grid({}, options) })
      .click();
    await expect(card).toContainText(m.org_default({}, options));
    await search.fill("no matching organization");
    await expect(
      page.getByText(m.explore_no_organizations({}, options)),
    ).toBeVisible();
    await page
      .getByRole("button", { name: m.plural_clear_search({}, options) })
      .click();
    await expect(search).toBeFocused();
    await expect(
      page.getByRole("link", {
        name: m.org_open({ name: "Harbour Energy Co-op" }, options),
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(phone ? 375 : 1440);
    await card.getByRole("link").click();
    await expect(page).toHaveURL(`${route}/civic-tomorrow`);
    await page
      .getByRole("banner")
      .getByRole("link", { name: m.org_mine({}, options) })
      .click();
    await expect(page).toHaveURL(route);
  });
}

test("My organizations returns to the filtered Explore directory", async ({
  page,
}) => {
  await page.goto("/explore/organizations");
  await signInAsJamie(page);
  const search = page.getByRole("searchbox", {
    name: messages.explore_search_organizations,
  });
  await search.fill("Riverside");
  await expect(page).toHaveURL("/explore/organizations?q=Riverside");
  await openMyOrganizations(page);
  await page
    .getByRole("banner")
    .getByRole("link", {
      name: messages.app_nav_explore,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL("/explore/organizations?q=Riverside");
  await expect(search).toHaveValue("Riverside");
});

test("My organizations remembers History only in the tab that opened it", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const history = "/fr/history?tab=activities#recent";
  await page.goto(history);
  await signInAsJamie(page);
  const locale = "fr";
  const menu = page.getByRole("button", {
    name: m.app_account_menu_for({ name: "jamie" }, { locale }),
  });
  await menu.click();
  const entry = page.getByRole("menuitem", {
    name: m.app_account_organizations({}, { locale }),
  });
  const opened = context.waitForEvent("page");
  await entry.click({ modifiers: ["ControlOrMeta"] });
  const fresh = await opened;
  await expect(fresh).toHaveURL("/fr/organizations");
  const fallback = fresh.getByRole("banner").getByRole("link", {
    name: m.app_nav_projects({}, { locale }),
    exact: true,
  });
  await expect(fallback).toHaveAttribute("href", "/fr/home");
  await fallback.click();
  await expect(fresh).toHaveURL("/fr/projects");
  await fresh.close();
  await expect(page).toHaveURL(history);
  await page.keyboard.press("Escape");
  await menu.click();
  await entry.click();
  await expect(page).toHaveURL("/fr/organizations");
  await page
    .getByRole("banner")
    .getByRole("link", {
      name: m.app_nav_history({}, { locale }),
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(history);
});

test("members see the full roster, while only admins can manage it", async ({
  page,
}) => {
  await page.clock.install();
  const main = page.getByRole("main");
  await page.goto("/projects");
  await signInAsJamie(page);
  await openMyOrganizations(page);
  await page
    .getByRole("link", { name: m.org_open({ name: "Riverside Trust" }) })
    .click();
  await main.getByRole("link", { name: messages.org_members }).click();
  await expect(page.getByText("@robin", { exact: true })).toBeVisible();
  await expect(page.getByText("robin@example.org")).toHaveCount(0);
  await expect(page.getByText("jamie@example.org")).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.org_invite }),
  ).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await openMyOrganizations(page);
  await page
    .getByRole("link", {
      name: m.org_open({ name: "Civic Tomorrow Collective" }),
    })
    .click();
  await main.getByRole("link", { name: messages.org_members }).click();
  await expect(
    page.getByRole("combobox", { name: m.org_role_for({ name: "@jamie" }) }),
  ).toHaveCount(0);
  const inviteEmail = "newcomer@council.example";
  await page.getByLabel(messages.org_email).fill(inviteEmail);
  await page
    .getByRole("button", { name: messages.org_invite, exact: true })
    .click();
  const pending = page.getByRole("list", { name: messages.org_pending });
  const offer = pending.getByRole("listitem").filter({ hasText: inviteEmail });
  await expect(offer.getByText(messages.org_invitation_sent)).toBeVisible();
  await expect(offer.getByText(messages.org_invitation_expires)).toBeVisible();
  await page.getByLabel(messages.org_email).fill(inviteEmail.toUpperCase());
  await page
    .getByRole("button", { name: messages.org_invite, exact: true })
    .click();
  await expect(
    page.getByText(messages.org_invited, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(messages.org_email)).toHaveValue("");
  await page.getByLabel(messages.org_email).fill(inviteEmail);
  await page
    .getByRole("combobox", { name: messages.org_role, exact: true })
    .click();
  await page.getByRole("option", { name: messages.org_moderator }).click();
  await page
    .getByRole("button", { name: messages.org_invite, exact: true })
    .click();
  await expect(page.getByText(messages.org_invite_role_conflict)).toBeVisible();
  await expect(offer.getByText(messages.org_manager)).toBeVisible();
  await expect(pending.getByText(inviteEmail)).toHaveCount(1);
  await expect(
    page
      .getByRole("list", { name: messages.org_members })
      .getByText(inviteEmail),
  ).toHaveCount(0);
  await page
    .getByRole("combobox", { name: m.org_role_for({ name: "@alex" }) })
    .click();
  await page.getByRole("option", { name: messages.org_moderator }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.org_change_role })
    .click();
  await expect(
    page.getByRole("combobox", { name: m.org_role_for({ name: "@alex" }) }),
  ).toHaveText(messages.org_moderator);
  await page
    .getByRole("button", { name: m.org_remove_member({ name: "alex" }) })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.org_remove, exact: true })
    .click();
  await expect(page.getByText("alex@example.org")).toHaveCount(0);
  await offer.getByRole("button", { name: messages.org_revoke }).click();
  await expect(page.getByRole("dialog")).toContainText(inviteEmail);
  await page.clock.fastForward(7 * 24 * 60 * 60_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(messages.org_no_pending)).toBeVisible();
});

test("preview account deletion requires the localized confirmation and a replacement admin", async ({
  page,
}) => {
  await page.goto("/de/organizations/civic-tomorrow/members");
  await signInAsJamie(page);
  const menu = page.getByRole("button", {
    name: m.app_account_menu_for({ name: "jamie" }, { locale: "de" }),
  });
  const confirmation = page.getByRole("dialog", {
    name: de.account_deletion_confirm_title,
  });
  const deleteButton = { name: de.settings_delete_account, exact: true };
  const confirmDelete = confirmation.getByRole("button", deleteButton);
  const token = de.account_deletion_token;
  const input = confirmation.getByRole("textbox", {
    name: m.account_deletion_type_token({ token }, { locale: "de" }),
  });
  async function openConfirmation() {
    await menu.click();
    await page.getByRole("menuitem", { name: /jamie/ }).click();
    await page.getByRole("button", deleteButton).click();
  }

  await openConfirmation();
  const cancel = confirmation.getByRole("button", {
    name: de.project_create_cancel,
  });
  await expect(input).toBeFocused();
  await expect(confirmDelete).toBeDisabled();
  await input.fill(token.toLowerCase());
  await input.press("Enter");
  await expect(confirmDelete).toBeDisabled();
  // Keyboards may enter Ö as O followed by a combining diaeresis.
  await input.fill(token.normalize("NFD"));
  await expect(confirmDelete).toBeEnabled();
  await cancel.press("Enter");
  await expect(confirmation).toHaveCount(0);
  await page.getByRole("button", deleteButton).press("Enter");
  await expect(input).toHaveValue("");
  await expect(confirmDelete).toBeDisabled();
  await input.dispatchEvent("compositionstart");
  await input.fill(token);
  await expect(confirmDelete).toBeDisabled();
  await input.dispatchEvent("compositionend");
  await input.press("Enter");
  await expect(
    page.getByText(
      m.account_deletion_blocked(
        { organization: "Civic Tomorrow Collective" },
        { locale: "de" },
      ),
    ),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: de.org_members })
    .click();

  await page
    .getByRole("combobox", {
      name: m.org_role_for({ name: "@alex" }, { locale: "de" }),
    })
    .click();
  await page.getByRole("option", { name: de.org_admin }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: de.org_change_role })
    .click();
  await openConfirmation();
  await expect(confirmDelete).toBeDisabled();
  await input.fill(token);
  await confirmDelete.click();
  await expect(menu).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByText(de.account_deletion_done)).toBeVisible();
});

test("the account identity opens its settings without turning its backing owner into a membership", async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "languages", { value: ["en-GB"] });
  });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/projects");
  await signInAsJamie(page);
  const menu = page.getByRole("button", {
    name: m.app_account_menu_for({ name: "jamie" }),
  });
  await menu.click();
  const [organizationsTab] = await Promise.all([
    context.waitForEvent("page"),
    page
      .getByRole("menuitem", { name: messages.app_account_organizations })
      .click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await expect(organizationsTab).toHaveURL("/organizations");
  await organizationsTab.close();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page).toHaveURL("/projects");
  await page.getByRole("menuitem", { name: /jamie/ }).press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(page).toHaveURL("/projects?settings=account");
  await expect(
    dialog.getByText("jamie@example.org", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await dialog
    .getByRole("link", { name: messages.settings_change_username })
    .click();
  const username = dialog.getByRole("textbox", {
    name: messages.settings_username,
  });
  await expect(username).toHaveValue("jamie");
  await expect(username).toBeFocused();
  await username.fill("river_reader");
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(dialog.getByText("river_reader", { exact: true })).toBeVisible();
  const addPhone = dialog.getByRole("link", {
    name: messages.settings_add_phone,
  });
  await addPhone.click();
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toHaveAccessibleName(messages.settings_add_phone);
  const country = dialog.getByRole("combobox", { name: messages.auth_country });
  await expect(country).toHaveValue("🇬🇧 United Kingdom (+44)");
  await country.fill("+33");
  await page.getByRole("option", { name: /🇫🇷 France \(\+33\)/ }).click();
  await expect(country).toHaveValue("🇫🇷 France (+33)");
  const phone = dialog.getByRole("textbox", { name: messages.auth_phone });
  await phone.pressSequentially("+34");
  await expect(country).toHaveValue("🇪🇸 Spain (+34)");
  await phone.pressSequentially("122447881");
  await expect(phone).toBeFocused();
  await expect(country).toHaveValue("🇪🇸 Spain (+34)");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    messages.auth_invalid_phone,
  );
  await phone.fill("+1");
  await expect(country).toHaveValue("");
  await expect(country).toHaveAttribute("placeholder", "+1");
  await phone.fill("+12025550144");
  await expect(country).toHaveValue("🇺🇸 United States (+1)");
  await phone.fill("+1");
  await expect(country).toHaveValue("");
  await phone.fill("+12025550144");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await dialog
    .getByRole("button", { name: messages.auth_change_phone })
    .click();
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_phone }),
  ).toHaveValue("+12025550144");
  await phone.fill("+33612345678");
  await page.goForward();
  await expect(phone).toHaveValue("+33612345678");
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_code_label }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await expect(dialog.getByText("+33612345678", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(phone).toBeFocused();
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(addPhone).toBeFocused();
  await addPhone.click();
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_phone }),
  ).toHaveValue("");
  await dialog
    .getByRole("textbox", { name: messages.auth_phone })
    .fill("+12025550144");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await dialog
    .getByRole("textbox", { name: messages.auth_code_label })
    .fill("000001");
  await dialog.getByRole("button", { name: messages.auth_confirm }).click();
  await expect(dialog.getByText("+1 ******44", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: messages.settings_add_phone }),
  ).toHaveCount(0);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", {
      name: m.app_account_menu_for({ name: "river_reader" }),
    })
    .click();
  await page
    .getByRole("menuitem", { name: messages.app_account_organizations })
    .click();
  await expect(page.locator("a[href*='personal-organization']")).toHaveCount(0);
  await page
    .getByRole("link", {
      name: m.org_open({ name: "Civic Tomorrow Collective" }),
    })
    .click();
  await page.getByRole("link", { name: messages.org_members }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: "@river_reader" }),
  ).toContainText("jamie@example.org");
  await page.goto("/organizations/personal-organization/members");
  await expect(page.getByText(messages.org_unavailable)).toBeVisible();
});

test("reloading a deep-linked verification never restores the phone or jumps to an unrelated page", async ({
  page,
}) => {
  await page.goto("/explore");
  await signInAsJamie(page);
  const action = "/projects?settings=account&accountAction=add-phone";
  await page.goto(action);
  const dialog = page.getByRole("dialog");
  const phone = dialog.getByRole("textbox", { name: messages.auth_phone });
  await phone.fill("+12025550144");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await expect(
    dialog.getByRole("textbox", { name: messages.auth_code_label }),
  ).toBeVisible();
  await page.reload();
  await expect(phone).toHaveValue("");
  await phone.fill("+33612345678");
  await dialog.getByRole("button", { name: messages.auth_continue }).click();
  await dialog
    .getByRole("button", { name: messages.auth_change_phone })
    .click();
  await expect(phone).toHaveValue("+33612345678");
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(page).toHaveURL("/projects?settings=account");
  await expect(
    dialog.getByRole("link", { name: messages.settings_add_phone }),
  ).toBeFocused();
  await dialog
    .getByRole("button", { name: messages.workspace_dialog_close })
    .click();
  await expect(page).toHaveURL("/projects");
  await expect(dialog).toHaveCount(0);
});

test("saving spoken languages does not change the interface or get overwritten by a display-language change", async ({
  page,
}) => {
  await page.goto("/projects");
  await signInAsJamie(page);
  const openLanguage = async (locale: "en" | "fr") => {
    await page
      .getByRole("button", {
        name: m.app_account_menu_for({ name: "jamie" }, { locale }),
      })
      .click();
    await page.getByRole("menuitem", { name: /jamie/ }).click();
    await page
      .getByRole("button", {
        name: m.language_label({}, { locale }),
        exact: true,
      })
      .click();
  };
  await openLanguage("en");
  const dialog = page.getByRole("dialog");
  const spoken = dialog.getByRole("combobox", {
    name: messages.settings_spoken_languages,
  });
  await dialog
    .getByRole("button", {
      name: m.selector_remove_selection({ name: "English" }),
    })
    .click();
  const save = dialog.getByRole("button", {
    name: messages.conversation_settings_save,
  });
  await expect(save).toBeDisabled();
  await spoken.fill("Swahili");
  await page.getByRole("option", { name: "Swahili", exact: true }).click();
  await spoken.press("Escape");
  await save.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await dialog
    .getByRole("combobox", { name: messages.settings_display_language })
    .fill("Français");
  await page.getByRole("option", { name: "Français", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  // The account deep link still points to Account details after locale navigation.
  await dialog
    .getByRole("button", {
      name: m.language_label({}, { locale: "fr" }),
      exact: true,
    })
    .click();
  await expect(
    dialog.getByRole("button", {
      name: m.selector_remove_selection({ name: "swahili" }, { locale: "fr" }),
    }),
  ).toBeVisible();
});

test("both private invitation links open the same review and acceptance unlocks ownership", async ({
  page,
}) => {
  await page.goto("/organizations");
  await signInAsJamie(page);
  const invitations = page.getByRole("tab", {
    name: messages.org_invitations_tab,
  });
  await invitations.click();
  const review = page.getByRole("link", { name: messages.org_review });
  const invitation = await review.getAttribute("href");
  expect(invitation).toMatch(/^\/invitations\/[0-9a-f-]{36}$/u);
  const inbox = page.getByRole("link", { name: /^Notifications/ });
  await expect(inbox).toHaveAccessibleName("Notifications (3)");
  await inbox.click();
  const inviteTitle = m.notification_organization_invitation({
    organization: "Valley Trails Association",
  });
  const inviteRow = page.getByRole("listitem").filter({ hasText: inviteTitle });
  const inviteLink = inviteRow.getByRole("link", { name: inviteTitle });
  await expect(inviteLink).toHaveAttribute("href", invitation ?? "");
  await expect(inviteRow).toContainText(messages.notification_unread);
  await expect(inviteRow.locator("time")).toBeVisible();
  await expect(inbox).toHaveAccessibleName("Notifications");
  await expect(page.getByText(messages.notification_add_email)).toHaveCount(0);
  await expect(page.getByText(messages.org_invitations)).toHaveCount(0);
  const dates = await page
    .locator("ol > li time")
    .evaluateAll((times) =>
      times.map((time) => Date.parse(time.getAttribute("datetime") ?? "")),
    );
  expect(dates).toEqual([...dates].sort((a, b) => b - a));
  await inviteLink.press("Enter");
  await expect(page.getByText(messages.org_accept_notice)).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_notifications })
    .click();
  await expect(page).toHaveURL("/notifications");
  await expect(inviteLink).toBeVisible();
  await expect(inviteRow).not.toContainText(messages.notification_unread);
  await page.goForward();
  await expect(page).toHaveURL(invitation ?? "");
  await page.getByRole("button", { name: messages.org_accept }).click();
  await page.getByRole("link", { name: messages.org_view }).click();
  await page.getByRole("link", { name: messages.org_members }).click();
  await expect(page.getByText("jamie@example.org")).toBeVisible();
  await openMyOrganizations(page);
  await invitations.click();
  await expect(invitations).toContainText("0");
  await expect(page.getByText(messages.org_no_pending)).toBeVisible();
  await expect(review).toHaveCount(0);
  await page.getByRole("tab", { name: messages.org_memberships }).click();
  await expect(
    page.getByRole("link", {
      name: m.org_open({ name: messages.project_mock_personal_organization }),
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: m.org_actions({ name: "Harbour Energy Co-op" }),
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: m.org_actions({ name: "Valley Trails Association" }),
    })
    .click();
  await page.getByRole("menuitem", { name: messages.org_make_default }).click();
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("combobox", { name: messages.org_managing }),
  ).toHaveText("Valley Trails Association");
  await page.getByRole("combobox", { name: messages.org_managing }).click();
  await page.getByRole("option", { name: "Riverside Trust" }).click();
  await page
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("River consultation");
  await page
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "River consultation", level: 1 }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  const projectSettings = page.getByRole("dialog", {
    name: messages.project_detail_settings,
    exact: true,
  });
  await expect(projectSettings).toContainText("Riverside Trust");
  await expect(
    projectSettings.getByRole("link", { name: messages.org_mine }),
  ).toHaveAttribute("href", "/organizations");
  await expect(
    projectSettings.getByRole("link", {
      name: m.project_workspace_manage_organization({
        name: "Riverside Trust",
      }),
      exact: true,
    }),
  ).toHaveCount(0);
});

test("saving a profile updates its public directory identity without publishing the roster or retaining the uploads", async ({
  page,
}) => {
  await page.goto("/organizations/civic-tomorrow");
  await signInAsJamie(page);
  await page.getByRole("link", { name: messages.org_profile }).click();
  await page
    .getByLabel(messages.org_name, { exact: true })
    .fill("Town Assembly");
  await page
    .getByLabel(messages.org_description)
    .fill("Neighbourhood consultations.");
  const png = {
    name: "local-logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=",
      "base64",
    ),
  };
  await page.getByLabel(messages.org_logo, { exact: true }).setInputFiles(png);
  await expect(page.getByText(png.name)).toBeVisible();
  await page.getByRole("button", { name: messages.org_save_profile }).click();
  await page.getByRole("link", { name: messages.org_view_public }).click();
  await expect(
    page.getByRole("heading", { name: "Town Assembly", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Neighbourhood consultations.")).toBeVisible();
  await expect(page.locator('header img[src^="blob:"]')).toHaveJSProperty(
    "naturalWidth",
    1,
  );
  await expect(page.getByText("jamie@example.org")).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Civic Tomorrow Collective",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('header img[src^="blob:"]')).toHaveCount(0);
});

test("phone account menu, organization rows, deep links and Back follow the same hierarchy", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/projects");
  await page.getByRole("button", { name: messages.nav_open_menu }).click();
  await expect(
    page.getByRole("dialog").getByText(messages.app_account_organizations),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await signInAsJamie(page);
  await openMyOrganizations(page);
  await expect(page).toHaveURL("/organizations");
  await expect(
    page.getByRole("button", { name: messages.project_create_mock_reset }),
  ).toHaveCount(0);
  const row = page.getByRole("link", {
    name: m.org_open({ name: "Civic Tomorrow Collective" }),
  });
  await expect(row).toBeVisible();
  expect(
    await row.evaluate((el) => el.getBoundingClientRect().width),
  ).toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await row.click();
  await page.getByRole("link", { name: messages.org_members }).click();
  await expect(page).toHaveURL("/organizations/civic-tomorrow/members");
  await page
    .getByRole("link", { name: messages.org_view, exact: true })
    .click();
  await expect(page).toHaveURL("/organizations/civic-tomorrow");
  await page.goBack();
  await expect(page).toHaveURL("/organizations");
  await page
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page).toHaveURL("/projects");

  await page.goto("/organizations/civic-tomorrow/profile");
  await page.getByLabel(messages.org_name, { exact: true }).fill("Do not save");
  await page
    .getByRole("link", { name: messages.org_view, exact: true })
    .click();
  await page
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(page).toHaveURL("/organizations/civic-tomorrow");
  await page.goBack();
  await expect(page).toHaveURL("/projects");
});

test("logout gates private history and open tabs; signing in returns to the pending review", async ({
  page,
  context,
}) => {
  await page.goto("/organizations/civic-tomorrow/members");
  const gate = page.getByRole("heading", {
    name: messages.auth_login_required,
  });
  await expect(gate).toBeVisible();
  await expect(page.getByText("jamie@example.org")).toHaveCount(0);
  await signInAsJamie(page);
  await expect(page.getByText("jamie@example.org")).toBeVisible();
  await openMyOrganizations(page);
  await page.getByRole("tab", { name: messages.org_invitations_tab }).click();
  await page.getByRole("link", { name: messages.org_review }).click();
  await expect(
    page.getByRole("button", { name: messages.org_accept }),
  ).toBeVisible();
  const review = page.url();
  const second = await context.newPage();
  await second.goto(review);
  await expect(
    second.getByRole("button", { name: messages.org_accept }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: m.app_account_menu_for({ name: "jamie" }) })
    .click();
  await page
    .getByRole("menuitem", { name: messages.app_account_logout })
    .click();
  await expect(gate).toBeVisible();
  await expect(
    second.getByRole("heading", { name: messages.auth_login_required }),
  ).toBeVisible();
  await page.goBack();
  await expect(gate).toBeVisible();
  await expect(
    page.getByRole("link", { name: messages.org_review }),
  ).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(review);
  await expect(page.getByText("jamie@example.org")).toHaveCount(0);
  await signInAsJamie(page);
  await expect(page).toHaveURL(review);
  await expect(
    page.getByRole("button", { name: messages.org_accept }),
  ).toBeVisible();
});
