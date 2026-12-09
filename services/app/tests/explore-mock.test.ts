import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };

const energyProjectTitle =
  "Energy for our neighbourhood: how can renters, shopkeepers and homeowners share the power from the solar panels on Harbour Market?";

test("full shelves append on scroll, preserve the New preview exclusion and restore discovery scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 480 });
  await page.goto("/explore");
  const main = page.getByRole("main");
  const back = page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_explore, exact: true });
  for (const [title, route] of [
    [messages.explore_active, "active"],
    [messages.explore_new, "new?previews=2"],
    [messages.explore_organizations, "organizations"],
  ] as const) {
    const region = main.getByRole("region", { name: title, exact: true });
    const heading = region.getByRole("heading", {
      level: 2,
      name: `${title} ${messages.explore_view_all}`,
      exact: true,
    });
    const link = heading.getByRole("link");
    await expect(link).toHaveAttribute("href", `/explore/${route}`);
    await expect(region.locator("article, ul > li:has(> a)")).toHaveCount(2);
    await link.scrollIntoViewIfNeeded();
    const scroll = await main.evaluate((el) => el.scrollTop);
    await link.getByText(title, { exact: true }).click();
    await expect(
      page.getByRole("heading", { name: title, level: 1, exact: true }),
    ).toBeVisible();
    const items = region.locator("article, ul > li:has(> a)");
    const total = route === "active" ? 7 : route === "organizations" ? 9 : 11;
    await expect(items).toHaveCount(6);
    await expect(
      page.getByRole("button", { name: messages.explore_load_more }),
    ).toHaveCount(0);
    await main.hover({ position: { x: 12, y: 30 } });
    await page.mouse.wheel(0, 6000);
    await expect(items).toHaveCount(total);
    const destinations = await items
      .locator("a")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(new Set(destinations).size).toBe(total);
    if (route === "active") {
      const bottom = await main.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      await page.reload();
      await expect(items).toHaveCount(total);
      await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(bottom);
    }
    if (route.startsWith("new")) {
      const library = main.getByRole("link", {
        name: "A new chapter for the library",
        exact: true,
      });
      await expect(library).toHaveCount(1);
      await page.setViewportSize({ width: 1280, height: 720 });
      await expect(library).toHaveCount(1);
      await library.click();
      await back.click();
      await expect(page).toHaveURL(/\/explore\/new\?previews=2$/);
      await expect(items).toHaveCount(total);
      await page.setViewportSize({ width: 375, height: 480 });
    }
    if (route === "organizations") {
      const filter = main.getByRole("searchbox", {
        name: messages.explore_search_organizations,
      });
      await filter.fill("Valley");
      await expect(items).toHaveCount(2);
      await page.reload();
      await expect(filter).toHaveValue("Valley");
    }
    await back.click();
    await expect(page).toHaveURL(/\/explore$/);
    await expect
      .poll(() => main.evaluate((el) => el.scrollTop))
      .toBeCloseTo(scroll, 0);
    await link.getByText(messages.explore_view_all, { exact: true }).click();
    await expect(
      page.getByRole("heading", { name: title, level: 1, exact: true }),
    ).toBeVisible();
    await page.goBack();
  }
  await page.goto("/explore/new?previews=invalid");
  await expect(main.getByRole("article")).toHaveCount(6);
  await expect(
    main.getByRole("link", {
      name: "A new chapter for the library",
      exact: true,
    }),
  ).toHaveCount(0);
});

test("organization name filter pages matching names and survives profile navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 480 });
  await page.goto("/explore/organizations");
  const field = page.getByRole("searchbox", {
    name: messages.explore_search_organizations,
  });
  const results = page.getByRole("region", {
    name: messages.explore_organizations,
    exact: true,
  });
  await field.fill("a");
  await expect(page).toHaveURL(/\/organizations\?q=a$/);
  await expect(results.getByRole("link")).toHaveCount(6);
  await results.getByRole("link").first().hover();
  const pageHeight = await page
    .getByRole("main")
    .evaluate((el) => el.scrollHeight);
  await page.mouse.wheel(0, pageHeight);
  await expect(results.getByRole("link")).toHaveCount(7);
  await expect(field).toBeFocused();
  await results.getByRole("link", { name: /^Valley Voices/ }).click();
  await expect(page.getByText(messages.explore_org_empty)).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_explore, exact: true })
    .click();
  await expect(field).toHaveValue("a");
  await expect(results.getByRole("link")).toHaveCount(7);
  await field.fill("No such public organization");
  await expect(page.getByText(messages.explore_no_organizations)).toBeVisible();
  await field.fill("");
  await expect(page).toHaveURL(/\/explore\/organizations$/);
  await expect(results.getByRole("link")).toHaveCount(6);
  await expect(
    page.getByRole("button", { name: messages.explore_load_more }),
  ).toHaveCount(0);
});

test("Back from an organization opened in History preserves browser Forward", async ({
  page,
}) => {
  // Keep the exact entry, including an empty fragment from a bookmark.
  const historyUrl = "/history?tab=projects#";
  await page.goto(historyUrl);
  const projects = page.getByRole("tab", { name: /Projects/ });
  await page
    .getByRole("button", {
      name: `${messages.project_create_credits}: Riverside Trust + 1`,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Riverside Trust", exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore\/organizations\/riverside-trust$/);
  const profileUrl = page.url();

  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_history, exact: true })
    .click();
  await expect(page).toHaveURL(historyUrl);
  await expect(projects).toHaveAttribute("aria-selected", "true");
  await page.goForward();
  await expect(page).toHaveURL(profileUrl);
});

test("History activity rows open the activity while the project name opens its project", async ({
  page,
}) => {
  await page.goto("/history");
  await page.getByRole("radio", { name: messages.collection_list }).click();
  const row = page.getByRole("row").filter({
    has: page.getByRole("link", { name: "Pinpoint difficult crossings" }),
  });
  await row.getByRole("link", { name: "Safer streets for Riverside" }).click();
  await expect(page).toHaveURL(
    "/participate/safer-streets?from=history&tab=activities",
  );
  await page.goBack();

  await row.click({ position: { x: 4, y: 4 } });
  await expect(page).toHaveURL(
    /\/participate\/safer-streets\/activity\/[^?]+\?from=history$/,
  );
});

test("keyboard fallback appends a page without IntersectionObserver", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "IntersectionObserver", { value: undefined }),
  );
  await page.goto("/explore/active");
  const more = page.getByRole("button", { name: messages.explore_load_more });
  await expect(page.getByRole("article")).toHaveCount(6);
  await more.press("Enter");
  await expect(page.getByRole("article")).toHaveCount(7);
  await expect(more).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "A future for the wetlands", exact: true }),
  ).toBeFocused();
});

test("nested Explore routes have one workspace back link above the surface", async ({
  page,
}) => {
  const back = { name: messages.app_nav_explore, exact: true };
  const main = page.getByRole("main");
  const link = page.getByRole("banner").getByRole("link", back);
  for (const width of [1600, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const url of [
      "/explore/organizations/civic-tomorrow",
      "/explore/search?q=civic&tab=projects",
    ]) {
      await page.goto(url);
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", "/explore");
      await expect(main.getByRole("link", back)).toHaveCount(0);
      const bounds = await link.boundingBox();
      const surface = await main.boundingBox();
      if (!bounds || !surface)
        throw new Error("Missing workspace back link or surface");
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(surface.y);
      await link.click();
      await expect(page).toHaveURL(/\/explore$/);
      await expect(link).toHaveCount(0);
    }
  }
});

for (const width of [375, 1280]) {
  test(`scrolling shows the current page title and keeps Back separate at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 480 });
    const main = page.getByRole("main");
    const header = page.getByRole("banner");
    await page.goto("/explore");
    const shelf = main.getByRole("region", {
      name: messages.explore_organizations,
      exact: true,
    });
    const allOrganizations = shelf.getByRole("heading").getByRole("link");
    await allOrganizations.scrollIntoViewIfNeeded();
    const exploreTitle = header.getByText(messages.app_nav_explore, {
      exact: true,
    });
    await expect(exploreTitle).toBeInViewport();
    await header.click({ position: { x: 2, y: 2 } });
    await expect.poll(() => main.evaluate((pane) => pane.scrollTop)).toBe(0);
    await allOrganizations.scrollIntoViewIfNeeded();
    await allOrganizations.click();

    const back = header.getByRole("link", {
      name: messages.app_nav_explore,
      exact: true,
    });
    const currentTitle = header.getByText(messages.explore_organizations, {
      exact: true,
    });
    await expect(back).toHaveText(messages.app_nav_explore);
    await expect(currentTitle).toBeHidden();
    await main.getByRole("link", { name: /^Riverside Trust/ }).waitFor();
    await main.evaluate((pane) => {
      pane.scrollTo(0, pane.scrollHeight);
    });
    await expect(currentTitle).toBeInViewport();
    await expect(back).toHaveAttribute("href", "/explore");
    await expect(back).toHaveText("");
    // Click at the text: the underlying header button receives the pointer event.
    await currentTitle.click({ force: true });
    await expect.poll(() => main.evaluate((pane) => pane.scrollTop)).toBe(0);
    await expect(currentTitle).toBeHidden();
    await expect(back).toHaveText(messages.app_nav_explore);
  });
}

test("the mobile menu preserves scroll and the top bar supports keyboard scroll-to-top", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/explore");
  const main = page.getByRole("main");
  const header = page.getByRole("banner");
  await main.getByRole("heading", { name: messages.explore_active }).waitFor();
  await main.evaluate((pane) => {
    pane.scrollTo(0, pane.scrollHeight);
  });
  const compactTitle = header.getByText(messages.app_nav_explore, {
    exact: true,
  });
  await expect(compactTitle).toBeInViewport();
  const beforeMenu = await main.evaluate((pane) => pane.scrollTop);
  await header.getByRole("button", { name: messages.nav_open_menu }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await main.evaluate((pane) => pane.scrollTop)).toBe(beforeMenu);
  const scrollToTop = header.getByRole("button", {
    name: messages.app_nav_scroll_to_top,
  });
  await scrollToTop.press("Enter");
  await expect.poll(() => main.evaluate((pane) => pane.scrollTop)).toBe(0);
  await expect(compactTitle).toBeHidden();
  await expect(scrollToTop).toBeFocused();
  await expect(page).toHaveURL(/\/explore$/);
});

test("Explore shelves do not repeat projects and typing does not replace discovery", async ({
  page,
}) => {
  await page.goto("/explore");
  const active = page.locator("section").filter({
    has: page.getByRole("heading", {
      name: messages.explore_active,
      exact: false,
    }),
  });
  const newest = page.locator("section").filter({
    has: page.getByRole("heading", {
      name: messages.explore_new,
      exact: false,
    }),
  });
  const titles = (section: typeof active) =>
    section.locator('a[href*="/participate/"]');
  await expect(titles(active)).toHaveText([
    "Safer streets for Riverside",
    energyProjectTitle,
    "Youth assembly priorities",
    "A new chapter for the library",
  ]);
  await expect(titles(newest)).toHaveText([
    "Room to grow",
    "Warmer homes this winter",
    "Walking the valley paths",
    "Market opening hours",
  ]);
  await page
    .getByRole("searchbox", { name: messages.explore_search_hint })
    .fill("insulation");
  await expect(titles(active)).toHaveCount(4);
  await page
    .getByRole("button", { name: messages.explore_search, exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Warmer homes this winter", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: messages.explore_organizations }).click();
  await expect(page.getByText(messages.explore_no_results)).toBeVisible();
});

test("phone project lists give the title room and keep all metrics on one line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/explore");
  await page.getByRole("radio", { name: messages.collection_list }).click();
  const shelf = page.getByRole("region", { name: messages.explore_active });
  const projectLink = page.getByRole("link", { name: energyProjectTitle });
  const row = shelf.getByRole("row").filter({ has: projectLink });
  const title = shelf.locator(projectLink);
  await expect(title).toBeVisible();
  const titleBox = await title.boundingBox();
  const shelfBox = await shelf.boundingBox();
  if (!titleBox || !shelfBox) throw new Error("Missing project or shelf");
  expect(titleBox.width).toBeGreaterThan(shelfBox.width * 0.75);

  const items = row.getByRole("listitem");
  await expect(items).toHaveCount(3);
  const positions = await items.evaluateAll((elements) =>
    elements.map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { left, right, top, bottom };
    }),
  );
  expect(Math.min(...positions.map((box) => box.left))).toBeGreaterThanOrEqual(
    shelfBox.x,
  );
  expect(Math.max(...positions.map((box) => box.right))).toBeLessThanOrEqual(
    shelfBox.x + shelfBox.width,
  );
  // All three metrics must share a horizontal band inside the visible shelf.
  expect(Math.max(...positions.map((box) => box.top))).toBeLessThan(
    Math.min(...positions.map((box) => box.bottom)),
  );
});

test("card credits are independent of project navigation in grid and list", async ({
  page,
}) => {
  await page.goto("/explore/search?q=youth&tab=projects");
  const project = page.getByRole("link", {
    name: "Youth assembly priorities",
    exact: true,
  });
  const credits = page.getByRole("button", {
    name: `${messages.project_create_credits}: Civic Tomorrow Collective + 1`,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_credits,
    exact: true,
  });
  await credits.click();
  await expect(
    dialog.getByRole("heading", {
      name: messages.project_create_credit_project_owner,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("heading", {
      name: messages.project_create_credit_sponsor,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByText("Neighbourhood Greening Fund", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("link", {
      name: "Neighbourhood Greening Fund",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(credits).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(project).toBeFocused();
  await project.press("Enter");
  await expect(page).toHaveURL(/\/participate\/youth-assembly$/);
  await expect(
    page.getByRole("heading", {
      name: "Youth assembly priorities",
      level: 1,
      exact: true,
    }),
  ).toBeVisible();
  await page.goBack();
  await page
    .getByRole("radio", { name: messages.collection_list, exact: true })
    .click();
  await credits.press("Enter");
  await dialog
    .getByRole("link", { name: "Civic Tomorrow Collective", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Civic Tomorrow Collective",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_explore, exact: true })
    .click();
  await expect(page).toHaveURL(/\/explore\/search\?q=youth&tab=projects$/);
  await page
    .getByRole("row")
    .filter({ has: project })
    .click({ position: { x: 4, y: 4 } });
  await expect(page).toHaveURL(/\/participate\/youth-assembly$/);
});

test("the entire organization tile is a single hover and keyboard target", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/explore");
  const link = page.getByRole("link", { name: /^Harbour Energy Co-op/ });
  const tile = page.getByRole("listitem").filter({ has: link });
  await tile.scrollIntoViewIfNeeded();
  // A taller neighbour must not leave the bottom of the shorter tile inert.
  await page
    .getByRole("link", { name: /^Civic Tomorrow Collective/ })
    .evaluate((el) => {
      const name = el.querySelector("bdi");
      if (name)
        name.textContent +=
          " — Community development and neighbourhood services";
    });
  const bounds = await tile.boundingBox();
  if (!bounds) throw new Error("Tile not visible");
  const bottom = {
    x: Math.floor(bounds.width / 2),
    y: Math.floor(bounds.height) - 4,
  };
  const before = await link.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  await tile.hover({ position: bottom });
  await expect(link).not.toHaveCSS("background-color", before);
  await tile.click({ position: bottom });
  await expect(
    page.getByRole("heading", { name: "Harbour Energy Co-op", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await link.focus();
  await link.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Harbour Energy Co-op", exact: true }),
  ).toBeVisible();
});

test("organization → project → activity returns to the original Explore search, but portable links do not", async ({
  page,
  context,
}) => {
  await page.goto("/explore/search?q=Riverside&tab=organizations");
  await page
    .getByRole("radio", { name: messages.collection_grid, exact: true })
    .press("ArrowRight");
  await page.getByRole("link", { name: /^Riverside Trust/ }).click();
  await expect(
    page.getByRole("heading", { name: "Riverside Trust" }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: messages.explore_org_search })
    .fill("locally generated");
  const project = page.getByRole("link", {
    name: energyProjectTitle,
    exact: true,
  });
  await expect(project).toBeVisible();
  await expect(
    page.getByRole("radio", { name: messages.collection_grid, exact: true }),
  ).toBeChecked();
  await expect(
    page.getByText(messages.project_create_credit_partner, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: "Safer streets for Riverside",
      exact: true,
    }),
  ).toHaveCount(0);
  const href = await project.getAttribute("href");
  if (!href) throw new Error("Missing participant link");
  await project.click();
  await page
    .getByRole("link", { name: "Choose our energy priorities", exact: true })
    .click();
  await page
    .getByRole("link", {
      name: `${messages.app_nav_back_project} ${energyProjectTitle}`,
      exact: true,
    })
    .click();
  await page
    .getByRole("link", { name: messages.app_nav_explore, exact: true })
    .click();
  await expect(page).toHaveURL(
    /\/explore\/search\?q=Riverside&tab=organizations$/,
  );
  await expect(
    page.getByRole("radio", { name: messages.collection_list, exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("tab", { name: messages.explore_organizations }),
  ).toHaveAttribute("aria-selected", "true");
  const direct = await context.newPage();
  await direct.goto(href);
  await expect(
    direct.getByRole("heading", {
      name: energyProjectTitle,
      exact: true,
    }),
  ).toBeVisible();
  await direct
    .getByRole("link", { name: messages.app_nav_history, exact: true })
    .click();
  await expect(direct).toHaveURL(/\/history$/);
});
