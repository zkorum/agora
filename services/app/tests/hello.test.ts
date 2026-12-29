import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import de from "../messages/de.json" with { type: "json" };
import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };

test("the first keyboard link skips public navigation to the localized resources", async ({
  page,
}) => {
  await page.goto("/fr/resources");
  await expect(page).toHaveTitle(`${fr.nav_casestudies} · ${fr.brand_name}`);
  const skip = page.getByRole("link", { name: fr.nav_skip_to_content });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(main.getByRole("link").first()).toBeFocused();
});

test("the landing page fits a narrow screen with doubled text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/fr");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = "200%";
    await document.fonts.ready;
  });
  await page
    .locator("#faq details")
    .filter({ has: page.locator("table") })
    .first()
    .locator(":scope > summary")
    .click();
  await page
    .locator("#faq details details")
    .filter({ has: page.locator("table") })
    .locator(":scope > summary")
    .click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("clicking landing content leaves page focus available for keyboard navigation", async ({
  page,
}) => {
  await page.goto("/fr#how-it-works");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const main = page.getByRole("main");
  await page.locator("#how-it-works h2").click();
  await page.keyboard.press("Shift");
  await expect(main).not.toBeFocused();
  await page.getByRole("link", { name: fr.nav_skip_to_content }).press("Enter");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(main.getByRole("button").first()).toBeFocused();
  await page.locator("#how-it-works h2").click();
  await expect(main).not.toBeFocused();
});

test("a hidden mobile header is immediately visible when tabbing into it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/");
  // SvelteKit mounts the route announcer after attaching the scroll handler.
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await page.evaluate(() => {
    window.scrollTo({ top: 600, behavior: "instant" });
  });
  const header = page.getByRole("banner");
  await expect(header).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: messages.nav_skip_to_content }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(header.getByRole("link").first()).toBeFocused();
  expect(
    await header.evaluate((element) => element.getBoundingClientRect().top),
  ).toBe(0);
});

test("direct and footer visits to legal pages share website navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const footer = page.getByRole("contentinfo");
  const menu = page.getByRole("banner").getByRole("button", {
    name: messages.nav_open_menu,
  });
  await page.goto("/legal");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await expect(menu).toBeVisible();
  await expect(footer).toBeAttached();
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await footer.getByRole("link", { name: messages.legal_and_privacy }).click();
  const privacy = page.getByRole("main").getByRole("link", {
    name: messages.settings_privacy_policy,
    exact: true,
  });
  await privacy.click();
  await expect(page).toHaveURL("/legal/privacy");
  await expect(footer).toBeAttached();
  await page.goBack();
  await expect(privacy).toBeVisible();
  await page.goForward();
  await expect(footer).toBeAttached();
  await page.reload();
  await expect(menu).toBeVisible();
});

test("the root shows the landing page and links to the app", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { name: messages.landing_hero_heading }),
  ).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
  const links = page.getByRole("link", { name: messages.landing_try_now });
  await expect(links.first()).toBeVisible();
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("href", "/manage?signup=1");
  }
  await links.first().click();
  await expect(page).toHaveURL("/manage");
});

test("choosing a different destination clears pending app entry feedback", async ({
  page,
}) => {
  const pending = Promise.withResolvers<undefined>();
  await page.route("**/manage/__data.json*", async (route) => {
    await pending.promise;
    await route.continue();
  });
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const progress = page.locator('a[aria-busy="true"]');
  try {
    const action = page
      .getByRole("main")
      .getByRole("link", { name: messages.landing_try_now });
    await action.press("Enter");
    await expect(action).toHaveAttribute("aria-busy", "true");
    const header = page.getByRole("banner");
    await expect(
      header.getByRole("link", { name: messages.landing_try_now }),
    ).toHaveAttribute("aria-busy", "true");
    await expect(progress).toHaveCount(2);
    await expect(
      page.getByRole("heading", { name: messages.landing_hero_heading }),
    ).toBeVisible();
    await page
      .getByRole("banner")
      .getByRole("link", { name: messages.nav_contribute })
      .click();
    await expect(page).toHaveURL("/contribute");
    await expect(progress).toHaveCount(0);
  } finally {
    pending.resolve(undefined);
  }
});

test("a keyboard vote advances inside the FAQ preview and Back restores the method", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const question = page.getByText(messages.landing_methods_question, {
    exact: true,
  });
  await page
    .locator("#faq details")
    .filter({ has: question })
    .first()
    .locator(":scope > summary")
    .click();
  await question.click();
  const method = page.getByRole("button", {
    name: messages.draft_preview_pairwise,
  });
  await method.press("Enter");
  const preview = page.getByRole("dialog", {
    name: messages.authoring_preview,
  });
  await preview.getByRole("radio").first().press("Space");
  await expect(preview.getByRole("progressbar")).not.toHaveAttribute(
    "aria-valuenow",
    "0",
  );
  await expect(
    preview.getByRole("group", {
      name: messages.participant_comparison_pairwise_prompt,
      exact: true,
    }),
  ).toBeFocused();
  await page.goBack();
  await expect(preview).toBeHidden();
  await expect(method).toBeFocused();
});

test("Back restores the open FAQ and its comparison link on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#faq");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const faq = page.locator("#faq");
  const question = page.locator("summary").filter({ hasText: "Pol.is" });
  await faq
    .locator("details")
    .filter({ has: question })
    .first()
    .locator(":scope > summary")
    .click();
  await question.click();
  const link = faq.locator('a[href$="/agora-vs-polis#moderation"]:visible');
  await link.scrollIntoViewIfNeeded();
  await link.press("Enter");
  const section = page.locator("#moderation");
  await expect(section).toBeInViewport();
  await expect(section.locator("table")).toBeVisible();
  await page.goBack();
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();
  await page.goForward();
  await expect(section).toBeInViewport();
});

test("comparison sections share localized links without adding history entries", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const article = "/fr/resources/agora-vs-polis";
  await page.goto("/fr/resources", { waitUntil: "domcontentloaded" });
  await page.goto(`${article}?source=review`);
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const address = page.url();
  const toggle = (id: string) => page.locator(`details:has(#${id}) > summary`);
  await toggle("communication").press("Enter");
  await expect(page).toHaveURL(`${address}#communication`);
  await toggle("privacy").click();
  await expect(page).toHaveURL(`${address}#privacy`);
  await toggle("privacy").click();
  await expect(page).toHaveURL(`${address}#communication`);
  await page
    .getByRole("button", {
      name: /Copier le lien.*Communication et mobilisation/,
    })
    .click();
  await expect(
    page
      .getByRole("region", { name: fr.project_workspace_notifications })
      .getByText(fr.participant_share_copied),
  ).toBeInViewport();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(new URL(`${article}#communication`, address).href);
  await expect(page.locator("#communication")).toBeVisible();
  await toggle("communication").click();
  await expect(page).toHaveURL(address);
  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL("/fr/resources");
  await page.goto(`${article}#algorithms`);
  await expect(page.locator("#algorithms")).toBeInViewport();
});

test("landing mobile drawer traps focus, restores it and closes at desktop width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const trigger = page.getByRole("button", {
    name: messages.nav_open_menu,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.mobile_nav_title,
    exact: true,
  });
  await trigger.click();
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole("button", {
    name: messages.mobile_nav_close,
    exact: true,
  });
  await close.focus();
  await page.keyboard.press("Shift+Tab");
  expect(
    await dialog.evaluate((element) =>
      element.contains(document.activeElement),
    ),
  ).toBe(true);
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 874 });
  await expect(dialog).not.toBeVisible();
  await page.setViewportSize({ width: 402, height: 874 });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(dialog).toBeVisible();
  await close.click();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("the landing header keeps navigation and language controls accessible across breakpoints", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/de");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: de.nav_open_menu }).click();
  const drawer = page.getByRole("dialog", { name: de.mobile_nav_title });
  await expect(drawer).toBeVisible();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(
    drawer.getByRole("button", { name: de.language_label }),
  ).toBeInViewport();

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(drawer).toBeHidden();
  await expect(header.getByRole("link", { name: de.brand_name })).toBeFocused();
  await expect(
    header.getByRole("button", { name: de.language_label }),
  ).toBeInViewport();
  await expect(
    header.getByRole("button", { name: de.nav_usecases }),
  ).toBeInViewport();

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(
    header.getByRole("button", { name: de.language_label }),
  ).toBeInViewport();
  await expect(
    header.getByRole("link", { name: de.landing_try_now }),
  ).toBeInViewport();
  await expect(
    header.getByRole("button", { name: de.nav_open_menu }),
  ).toBeInViewport();
});

test("switching to French keeps desktop links and actions visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: messages.language_label }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Français", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  await expect(
    header.getByRole("button", { name: fr.nav_usecases }),
  ).toBeInViewport();
  const discover = header.getByRole("button", { name: fr.nav_discover });
  await discover.press("Enter");
  const contribute = header.getByRole("link", { name: fr.nav_contribute });
  await expect(contribute).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(discover).toBeHidden();
  await expect(contribute).toBeInViewport();
  await expect(header.getByRole("link", { name: fr.brand_name })).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(discover).toHaveAttribute("aria-expanded", "false");
  await expect(
    header.getByRole("link", { name: fr.landing_try_now }),
  ).toBeInViewport();
  await expect(
    header.getByRole("link", { name: fr.app_account_login }),
  ).toBeInViewport();
  await expect(
    header.getByRole("button", { name: fr.language_label }),
  ).toBeInViewport();
});

test("Tab leaves the scrollable navigation menu in landscape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 300 });
  await page.goto("/fr");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: fr.nav_discover }).press("Enter");
  await header.getByRole("link", { name: fr.nav_contribute }).focus();
  await page.keyboard.press("Tab");
  await expect(
    header.getByRole("button", { name: fr.nav_usecases }),
  ).toBeFocused();
});

test("the production app does not emit Storybook data", async () => {
  for (const output of ["client", "server"]) {
    const manifest: unknown = JSON.parse(
      await readFile(
        new URL(
          `../.svelte-kit/output/${output}/.vite/manifest.json`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
    if (typeof manifest !== "object" || manifest === null) {
      throw new Error("Expected a Vite production manifest object");
    }
    expect(
      Object.keys(manifest).filter((id) => id.includes("/lib/mock-data.")),
    ).toEqual([]);
  }
});

for (const [path, heading] of [
  ["/dev/design-system", messages.error_page_not_found],
  ["/resources/not-a-real-resource", messages.resources_post_not_found],
  ["/manage/draft/malformed", messages.project_draft_not_found],
] as const) {
  test(`${path} stays at the missing address after hydration`, async ({
    page,
  }) => {
    expect((await page.goto(path))?.status()).toBe(404);
    await expect(page.locator("#svelte-announcer")).toBeAttached();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page).toHaveURL(path);
  });
}
