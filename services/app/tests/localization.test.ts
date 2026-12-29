import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };

import { locales } from "../src/lib/paraglide/runtime.js";

test("activity advice in the FAQ links to the AI skill and facilitation guide", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const group = page.locator("#faq > div > div > details").filter({
    hasText: messages.conversation_guide_title,
  });
  await group.locator(":scope > summary").click();
  await group.getByText(messages.conversation_guide_title).click();
  await expect(
    group.getByText(messages.conversation_guide_intro),
  ).toBeVisible();
  const answer = group.locator("details").filter({
    hasText: messages.conversation_guide_closing,
  });
  const download = page.waitForEvent("download");
  await answer.getByRole("link", { name: "Download the AI skill" }).click();
  expect((await download).suggestedFilename()).toBe("agora-facilitation.zip");
  await answer
    .getByRole("link", { name: "read the facilitation guide" })
    .click();
  await expect(
    page.locator("article").getByText(messages.conversation_guide_intro),
  ).toBeVisible();
});

test("switching to Kyrgyz localizes the privacy date without changing it", async ({
  page,
}) => {
  await page.goto("/ky/legal/privacy");
  await expect(page.locator("#svelte-announcer")).toBeAttached();
  const date = page.locator("main time");
  await expect(date).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}$/);
  const iso = await date.getAttribute("datetime");
  await expect(date).toHaveText(/[A-Za-z]/);
  await page.locator('button[aria-controls="privacy-policy-content"]').click();
  await expect(date).toHaveText(/[а-я]/i);
  expect(await date.getAttribute("datetime")).toBe(iso);
});

for (const locale of locales) {
  test(`${locale}: localized FAQ and case study work on mobile`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const prefix = locale === "en" ? "" : `/${locale}`;
    await page.goto(`${prefix}/`);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      ["ar", "fa", "he"].includes(locale) ? "rtl" : "ltr",
    );

    const comparison = page.locator("#faq details details").filter({
      has: page.locator("table"),
    });
    await page
      .locator("#faq > div > div > details")
      .filter({
        has: page.locator("table"),
      })
      .locator(":scope > summary")
      .click();
    await comparison.locator(":scope > summary").click();
    const table = comparison.getByRole("table");
    await expect(
      table.getByRole("columnheader", { name: "Agora", exact: true }),
    ).toBeVisible();
    await expect(
      table.getByRole("columnheader", { name: "Pol.is", exact: true }),
    ).toBeVisible();
    expect(
      await table.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    const link = page.locator(
      `a[href="${prefix}/resources/ai-charter-workshop"]`,
    );
    const card = page.locator("#resources article").filter({ has: link });
    await expect(card.locator("picture source").first()).toHaveAttribute(
      "srcset",
      /.+/,
    );
    await card.getByRole("link").click();
    await expect(page).toHaveURL(
      new RegExp(`${prefix}/resources/ai-charter-workshop/?$`),
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("article img").first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
  });
}

test("explicit locale links override a different saved preference", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("displayLanguage", "en");
  });
  await page.goto("/fr/resources/ai-charter-workshop");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "règles d’IA",
  );
});

test("retired resource bookmarks redirect to the localized resources index", async ({
  request,
}) => {
  const response = await request.get(
    "/ar/resources/broadcasting-to-broadlistening?source=bookmark",
    { maxRedirects: 0 },
  );

  expect(response.status()).toBe(308);
  expect(response.headers().location).toBe("/ar/resources?source=bookmark");
});

test("initial homepage visits use the saved language preference", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("displayLanguage", "fr");
  });
  await page.goto("/?source=review#faq");
  await expect(page).toHaveURL(/\/fr\?source=review#faq$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test("choosing English on an unprefixed resource replaces a saved French preference", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("displayLanguage", "fr");
  });
  await page.goto("/resources/ai-charter-workshop");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "AI Rules",
  );
  await page
    .getByRole("button", {
      name: `${messages.language_label} English EN`,
      exact: true,
    })
    .click();
  const picker = page.getByRole("dialog", { name: messages.language_label });
  await picker.getByRole("button", { name: "English", exact: true }).click();
  await expect(picker).toBeHidden();
  expect(
    await page.evaluate(() => localStorage.getItem("displayLanguage")),
  ).toBe("en");
});

test("language switching preserves the current resource, query and anchor", async ({
  page,
}) => {
  await page.goto("/resources/ai-charter-workshop?source=review#details");
  await page
    .getByRole("button", {
      name: `${messages.language_label} English EN`,
      exact: true,
    })
    .click();
  const picker = page.getByRole("dialog", { name: messages.language_label });
  await expect(picker.getByRole("button")).toHaveCount(locales.length);
  await picker.getByRole("button", { name: "Français", exact: true }).click();
  await expect(page).toHaveURL(
    /\/fr\/resources\/ai-charter-workshop\?source=review#details$/,
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("localized pages set direction and opt out of automatic translation", async ({
    page,
  }) => {
    await page.goto("/ar/resources/ai-charter-workshop");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("dir", "rtl");
    await expect(root).toHaveAttribute("translate", "no");
    await expect(root).toContainClass("notranslate");
    await expect(page.locator('meta[name="google"]')).toHaveAttribute(
      "content",
      "notranslate",
    );
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
