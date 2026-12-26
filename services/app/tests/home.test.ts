import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import fa from "../messages/fa.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };

const managementProject = "/manage/project/HomePro";

async function waitForWorkspaceNavigation(page: Page) {
  // The server renders the controls before SvelteKit attaches their handlers.
  await expect(page.locator("#svelte-announcer")).toBeAttached();
}

test("home redirects to the canonical projects route without authentication", async ({
  request,
}) => {
  const response = await request.get("/home", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(new URL(response.headers().location, response.url()).href).toBe(
    new URL("/manage", response.url()).href,
  );
});

test.describe("home server rendering", () => {
  test.use({ javaScriptEnabled: false });

  test("Projects renders its heading and skip link without assuming logout", async ({
    page,
  }) => {
    await page.goto("/home");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: messages.project_create_projects_heading,
        exact: true,
      }),
    ).toBeVisible();
    const main = page.getByRole("main");
    await expect(
      main.getByText(messages.project_list_sign_in_description),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: messages.app_account_login,
        exact: true,
      }),
    ).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: messages.nav_skip_to_content }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(main).toBeFocused();
  });

  test("the skip link leads into a protected route's sign-in gate", async ({
    page,
  }) => {
    await page.goto(managementProject);
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: messages.nav_skip_to_content }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    const main = page.getByRole("main");
    await expect(main).toBeFocused();
    await expect(
      main.getByRole("heading", {
        name: messages.collection_project,
        exact: true,
      }),
    ).toBeVisible();
  });

  test("the mobile workspace header is the only Back link before hydration", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto(managementProject);
    const back = page
      .getByRole("banner")
      .getByRole("link", { name: messages.app_nav_projects, exact: true });
    await expect(back).toHaveText(messages.app_nav_projects);
    await expect(
      page.getByRole("link", {
        name: messages.app_nav_projects,
        exact: true,
      }),
    ).toHaveCount(1);
    await back.click();
    await expect(page).toHaveURL("/manage");
    await expect(
      page
        .getByRole("banner")
        .getByRole("button", { name: messages.nav_open_menu }),
    ).toBeVisible();
  });
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 402, height: 874 },
]) {
  test(`home layout fits ${String(viewport.width)}px without marketing chrome`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize(viewport);
    await page.goto("/home");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: messages.project_create_projects_heading,
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page).toHaveURL("/manage");
    await expect(page.getByText(messages.landing_hero_heading)).toHaveCount(0);
    await expect(page.getByRole("contentinfo")).toHaveCount(0);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await page
        .getByRole("main")
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("home sidebar collapses without changing the route", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  await waitForWorkspaceNavigation(page);
  const collapse = page.getByRole("button", {
    name: messages.app_nav_collapse,
    exact: true,
  });
  await collapse.click();
  const expand = page.getByRole("button", {
    name: messages.app_nav_expand,
    exact: true,
  });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  const brand = page.getByRole("complementary").getByRole("link", {
    name: `Agora ${messages.nav_home}`,
    exact: true,
  });
  await expect(brand).toBeHidden();
  await expect(page).toHaveURL("/manage");
  await expect(
    page.getByRole("complementary").getByRole("button", {
      name: messages.app_account_login,
      exact: true,
    }),
  ).toBeVisible();
  await expand.click();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await expect(brand).toBeVisible();
  await expect(brand).toHaveAttribute("href", "/home");
});

test("signed-out workspace groups link to the available pages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  await waitForWorkspaceNavigation(page);
  const sidebar = page.getByRole("complementary");
  for (const name of [
    messages.app_nav_facilitate,
    messages.app_nav_participate,
  ]) {
    await expect(
      sidebar.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  for (const [name, href] of [
    [messages.app_nav_projects, "/manage"],
    [messages.app_nav_history, "/history"],
    [messages.app_nav_explore, "/explore"],
  ]) {
    await expect(
      sidebar.getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", href);
  }
  await expect(
    sidebar.getByRole("link", { name: messages.app_nav_projects, exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    sidebar.getByRole("link", { name: messages.app_nav_notifications }),
  ).toHaveCount(0);
  await expect(
    sidebar.getByRole("button", { name: messages.app_account_login }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name: messages.app_account_menu }),
  ).toHaveCount(0);
});

test("project disclosure survives collapse, drawer dismissal and breakpoint changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  await waitForWorkspaceNavigation(page);
  const disclosure = page.getByRole("button", {
    name: messages.app_nav_toggle_projects,
    exact: true,
  });
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: messages.app_nav_collapse }).click();
  await page.getByRole("button", { name: messages.app_nav_expand }).click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");

  await page.setViewportSize({ width: 402, height: 874 });
  const trigger = page.getByRole("button", {
    name: messages.nav_open_menu,
    exact: true,
  });
  const drawer = page.getByRole("dialog", {
    name: messages.app_nav_workspace,
    exact: true,
  });
  await trigger.click();
  await expect(drawer).toBeVisible();
  await expect(
    drawer.getByRole("link", {
      name: `Agora ${messages.nav_home}`,
      exact: true,
    }),
  ).toHaveAttribute("href", "/home");
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(
    drawer.getByRole("button", { name: messages.app_nav_new_project }),
  ).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(drawer).toBeVisible();
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(drawer).toHaveCount(0);
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 402, height: 874 });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(drawer).toHaveCount(0);
  await trigger.click();
  await expect(drawer).toBeVisible();
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 402, height: 874 },
]) {
  test(`Projects navigation preserves the disclosure choice at ${String(viewport.width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const mobile = viewport.width <= 760;
    await page.goto(mobile ? "/manage" : "/explore");
    await waitForWorkspaceNavigation(page);
    const menu = page.getByRole("button", {
      name: messages.nav_open_menu,
      exact: true,
    });
    if (mobile) await menu.click();
    const navigation = mobile
      ? page.getByRole("dialog", {
          name: messages.app_nav_workspace,
          exact: true,
        })
      : page.getByRole("complementary");
    const projects = navigation.getByRole("link", {
      name: messages.app_nav_projects,
      exact: true,
    });
    const disclosure = page.getByRole("button", {
      name: messages.app_nav_toggle_projects,
      exact: true,
    });
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    const documents: string[] = [];
    page.on("request", (request) => {
      if (request.isNavigationRequest()) documents.push(request.url());
    });

    // The row's padded area must behave like its label, not just the text.
    await projects.click({ position: { x: 8, y: 8 } });
    await expect(page).toHaveURL("/manage");
    if (mobile) await menu.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");

    await projects.click();
    if (mobile) await menu.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL("/manage");

    await projects.focus();
    await page.keyboard.press("Enter");
    if (mobile) await menu.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(documents).toEqual([]);
  });
}

test("the collapsed Projects icon navigates without changing sidebar expansion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/history");
  await waitForWorkspaceNavigation(page);
  await page
    .getByRole("button", { name: messages.app_nav_collapse, exact: true })
    .click();
  const expand = page.getByRole("button", {
    name: messages.app_nav_expand,
    exact: true,
  });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await page
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page).toHaveURL("/manage");
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expand.click();
  await expect(
    page.getByRole("button", {
      name: messages.app_nav_toggle_projects,
      exact: true,
    }),
  ).toHaveAttribute("aria-expanded", "true");
});

test("home alias uses client-side routing without adding a duplicate overview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  await waitForWorkspaceNavigation(page);
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) {
      navigations.push(request.url());
    }
  });
  await page
    .getByRole("link", { name: `Agora ${messages.nav_home}`, exact: true })
    .click();
  await expect(page).toHaveURL("/manage");
  await expect(
    page.getByRole("heading", {
      name: messages.project_create_projects_heading,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  expect(navigations).toEqual([]);
});

test("home navigation preserves the selected language", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/fr/home");
  await expect(
    page.getByRole("link", { name: `Agora ${fr.nav_home}`, exact: true }),
  ).toHaveAttribute("href", "/fr/home");
  await expect(page.locator('a[href="/fr/"]')).toHaveCount(0);
  await expect(page.locator('a[href="/fr/manage"]')).toHaveCount(1);
  await expect(page).toHaveURL("/fr/manage");
  await expect(page.getByRole("main")).toContainText(
    fr.project_create_projects_heading,
  );
});

test("RTL home places the sidebar on the right without overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/fa/home");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page).toHaveURL("/fa/manage");
  await expect(page.getByRole("main")).toContainText(
    fa.project_create_projects_heading,
  );
  const sidebar = await page.getByRole("complementary").boundingBox();
  const content = await page.getByRole("main").boundingBox();
  expect(sidebar).not.toBeNull();
  expect(content).not.toBeNull();
  if (sidebar !== null && content !== null) {
    expect(sidebar.x).toBeGreaterThanOrEqual(content.x + content.width);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
