import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import fa from "../messages/fa.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };

test("home redirects to the canonical projects route without authentication", async ({
  request,
}) => {
  const response = await request.get("/home", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/projects");
});

test.describe("home server rendering", () => {
  test.use({ javaScriptEnabled: false });

  test("home content is available before hydration", async ({ page }) => {
    await page.goto("/home");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: messages.project_create_projects_heading,
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: messages.nav_skip_to_content }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
  });

  test("mobile home resolves to projects without the removed About action", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto("/home");
    await expect(
      page.getByRole("link", { name: "About Agora", exact: true }),
    ).toHaveCount(0);
    await expect(page).toHaveURL("/projects");
    await expect(
      page.getByRole("banner").getByRole("button", {
        name: messages.nav_open_menu,
        exact: true,
      }),
    ).toBeVisible();
  });

  test("the skip link leads into a protected route's sign-in gate", async ({
    page,
  }) => {
    await page.goto("/project/missing/draft/missing");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: messages.nav_skip_to_content }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    const main = page.getByRole("main");
    await expect(main).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      main.getByRole("link", { name: messages.project_create_back }),
    ).toBeFocused();
  });

  test("mobile detail renders its back navigation before hydration", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await page.goto("/project/missing");
    const back = page
      .getByRole("banner")
      .getByRole("link", { name: messages.project_create_back, exact: true });
    await expect(back).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: messages.project_create_back,
        exact: true,
      }),
    ).toHaveCount(1);
    await back.click();
    await expect(page).toHaveURL("/projects");
  });
});

test("home navigation uses a real route", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  const homeLink = page.getByRole("link", {
    name: `Agora ${messages.nav_home}`,
    exact: true,
  });
  await expect(homeLink).toHaveAttribute("href", "/home");
  await expect(
    page.getByRole("link", { name: messages.app_nav_projects, exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: messages.project_create_projects_heading,
      exact: true,
    }),
  ).toBeVisible();
});

test("home mobile navigation dismisses and restores keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/home");
  const trigger = page.getByRole("button", {
    name: messages.nav_open_menu,
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: messages.app_nav_workspace,
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("link", {
      name: `Agora ${messages.nav_home}`,
      exact: true,
    }),
  ).toHaveAttribute("href", "/home");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 402, height: 874 },
]) {
  test(`home layout fits ${String(viewport.width)}px without marketing chrome`, async ({
    page,
  }, testInfo) => {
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
    await expect(page).toHaveURL("/projects");
    await expect(page.getByText("A Greener Riverside")).toHaveCount(0);
    await expect(page.getByText("Jamie", { exact: true })).toHaveCount(0);
    for (const button of await page
      .getByRole("button", { name: messages.project_create_title, exact: true })
      .all()) {
      await expect(button).toBeDisabled();
    }
    await expect(page.getByText(messages.hero_tagline)).toHaveCount(0);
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
    await testInfo.attach(`home-${String(viewport.width)}.png`, {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
  });
}

test("home sidebar collapses without changing the route", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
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
  await expect(page).toHaveURL("/projects");
  await expect(page.getByRole("complementary")).toHaveJSProperty(
    "clientWidth",
    69,
  );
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

test("workspace navigation links to available product pages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  await expect(
    page.getByRole("link", { name: messages.app_nav_projects, exact: true }),
  ).toHaveAttribute("href", "/projects");
  await expect(
    page.getByRole("link", { name: messages.app_nav_history, exact: true }),
  ).toHaveAttribute("href", "/history");
  await expect(page.getByRole("link", { name: /Notifications/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: messages.app_nav_explore, exact: true }),
  ).toBeDisabled();
});

test("sidebar follows the Figma groups without adding account identities", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  const sidebar = page.getByRole("complementary");
  await expect(
    sidebar.getByRole("heading", {
      name: messages.app_nav_facilitate,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("heading", {
      name: messages.app_nav_participate,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name: messages.app_account_login }),
  ).toBeDisabled();
  await expect(sidebar.getByText("Workspace", { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText("Jamie", { exact: true })).toHaveCount(0);
  await expect(sidebar.getByText(/Civic Tomorrow|Civic Tech/)).toHaveCount(0);
  await expect(
    sidebar.getByRole("button", { name: messages.app_account_menu }),
  ).toHaveCount(0);
  await expect(sidebar).toHaveJSProperty("clientWidth", 196);
  const disclosure = sidebar.getByRole("button", {
    name: messages.app_nav_toggle_projects,
  });
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await expect(
    sidebar.getByRole("button", {
      name: messages.app_nav_new_project,
      exact: true,
    }),
  ).toBeDisabled();
  await expect(page.getByRole("main")).toContainText(
    messages.project_create_projects_heading,
  );
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(
    sidebar.getByRole("button", {
      name: messages.app_nav_new_project,
      exact: true,
    }),
  ).not.toBeVisible();
});

test("project disclosure survives collapse, drawer dismissal and breakpoint changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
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
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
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
    await page.goto(mobile ? "/projects" : "/project/missing");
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
    await expect(page).toHaveURL("/projects");
    if (mobile) await menu.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");

    await projects.click();
    if (mobile) await menu.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL("/projects");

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
  await page.goto("/projects");
  await page
    .getByRole("button", { name: messages.app_nav_collapse, exact: true })
    .click();
  await expect(page.getByRole("complementary")).toHaveJSProperty(
    "clientWidth",
    69,
  );
  await page
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page.getByRole("complementary")).toHaveJSProperty(
    "clientWidth",
    69,
  );
  await page
    .getByRole("button", { name: messages.app_nav_expand, exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: messages.app_nav_toggle_projects,
      exact: true,
    }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(page).toHaveURL("/projects");
});

test("home alias uses client-side routing without adding a duplicate overview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/home");
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) {
      navigations.push(request.url());
    }
  });
  await expect(
    page.getByRole("link", { name: "About Agora", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("link", { name: `Agora ${messages.nav_home}`, exact: true })
    .click();
  await expect(page).toHaveURL("/projects");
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
  await expect(page.locator('a[href="/fr/projects"]')).toHaveCount(1);
  await expect(page).toHaveURL("/fr/projects");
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
  await expect(page).toHaveURL("/fa/projects");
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

test("the root stays the landing page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(page.getByText(messages.hero_tagline)).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});
