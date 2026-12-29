import { expect, test } from "@playwright/test";

import * as m from "#lib/paraglide/messages.js";

import messages from "../../messages/en.json" with { type: "json" };

test("Ask reveals one required public contact email and keeps it while toggling", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-project-creation--default&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  const askEmail = dialog.getByLabel(messages.project_create_contact_email, {
    exact: true,
  });
  const choice = dialog.getByRole("combobox", {
    name: messages.project_create_email_updates,
    exact: true,
  });
  await expect(askEmail).toHaveCount(0);
  await dialog
    .getByRole("combobox", {
      name: messages.project_create_authentication,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await choice.click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  await expect(choice).toBeFocused();
  await expect(askEmail).toBeVisible();
  await expect(askEmail).toHaveAttribute("required", "");
  await expect(askEmail).toHaveAccessibleDescription(
    messages.project_create_contact_email_public,
  );
  await askEmail.fill("team@example.org");
  await expect(askEmail).toBeFocused();
  await choice.click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_off,
      exact: true,
    })
    .click();
  await expect(askEmail).toHaveCount(0);
  await choice.click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  await expect(askEmail).toHaveValue("team@example.org");
});

test("project language search uses the full field width inside the creation dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto(
    "/iframe.html?id=agora-project-creation--default&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  await dialog
    .getByRole("navigation")
    .getByRole("button", {
      name: messages.project_create_languages,
      exact: true,
    })
    .click();
  const input = dialog.getByRole("combobox", {
    name: messages.project_create_additional_languages,
    exact: true,
  });
  await expect(input).toBeDisabled();
  await dialog
    .getByRole("switch", { name: messages.project_create_dynamic_translation })
    .click();
  await input.click();
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  const field = await dialog
    .getByRole("region", {
      name: messages.project_create_languages,
      exact: true,
    })
    .boundingBox();
  const menu = await list.boundingBox();
  expect(field).not.toBeNull();
  expect(menu).not.toBeNull();
  if (field && menu) {
    expect(Math.abs(field.width - menu.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(field.x - menu.x)).toBeLessThanOrEqual(1);
  }
  await input.pressSequentially("French");
  await page.getByRole("option", { name: "Français", exact: true }).click();
  await expect(
    dialog.getByRole("button", {
      name: m.selector_remove_selection({ name: "Français" }),
      exact: true,
    }),
  ).toBeVisible();
  await input.fill("not a supported language");
  await expect(
    list.getByText(messages.language_search_empty, { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue("");
  await expect(
    dialog.getByRole("button", {
      name: m.selector_remove_selection({ name: "Français" }),
      exact: true,
    }),
  ).toBeVisible();
  await expect(input).toBeFocused();
});

test("manual section scrolling updates navigation without moving the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(
    "/iframe.html?id=agora-project-creation--default&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  const section = dialog.getByRole("navigation").getByRole("button", {
    name: messages.project_create_languages,
    exact: true,
  });
  await dialog.locator("fieldset").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(section).toHaveAttribute("aria-current", "location");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await dialog
    .getByRole("navigation")
    .getByRole("button", {
      name: messages.project_create_details,
      exact: true,
    })
    .click();
  await expect(
    dialog.getByRole("navigation").getByRole("button", {
      name: messages.project_create_details,
      exact: true,
    }),
  ).toHaveAttribute("aria-current", "location");
  await expect(
    dialog.getByLabel(messages.project_create_name, { exact: true }),
  ).toBeInViewport();
  const email = dialog.getByRole("navigation").getByRole("button", {
    name: messages.project_create_email_updates,
    exact: true,
  });
  await email.click();
  await expect(
    dialog.getByRole("combobox", {
      name: messages.project_create_email_updates,
      exact: true,
    }),
  ).toBeInViewport();
  await expect(email).toHaveAttribute("aria-current", "location");
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("API failures retain the form instead of reporting a successful creation", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-project-creation--creation-error&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  const name = dialog.getByLabel(messages.project_create_name, { exact: true });
  await name.fill("Retain my input");
  await dialog
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    messages.project_create_error,
  );
  await expect(dialog.getByRole("alert")).toBeFocused();
  await expect(name).toHaveValue("Retain my input");
  await name.fill("Corrected project");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_submit,
      exact: true,
    }),
  ).toBeEnabled();
});

test("a pending mutation cannot be submitted again or dismissed accidentally", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-project-creation--pending-submission&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  await dialog
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Pending project");
  await dialog
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_submitting,
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_cancel,
      exact: true,
    }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
});

test("missing organization permission disables project creation", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-project-creation--no-organisations&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  await expect(dialog.getByRole("status")).toContainText(
    messages.project_create_no_organizations,
  );
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_submit,
      exact: true,
    }),
  ).toBeDisabled();
});

test("organization loading failures provide a retry without enabling submit", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-project-creation--organisation-loading-error&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  const loadError = dialog
    .getByRole("alert")
    .filter({ hasText: messages.project_create_options_error });
  await expect(loadError).toBeVisible();
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_submit,
      exact: true,
    }),
  ).toBeDisabled();
  await dialog
    .getByRole("button", { name: messages.project_create_retry, exact: true })
    .click();
  await expect(loadError).toBeVisible();
});

test("creation uses local Figma artwork without stretching its geometry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1157 });
  await page.goto(
    "/iframe.html?id=agora-project-creation--default&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  expect((await dialog.boundingBox())?.width).toBe(1024);
  expect((await dialog.boundingBox())?.height).toBe(800);
  const participation = dialog.getByRole("combobox", {
    name: messages.project_create_authentication,
    exact: true,
  });
  expect(await participation.boundingBox()).toMatchObject({
    width: 724,
    height: 58,
  });
  const images = dialog.locator("img");
  await expect(images).not.toHaveCount(0);
  for (const image of await images.all()) {
    await expect(image).toHaveJSProperty("complete", true);
    await expect(image).not.toHaveJSProperty("naturalWidth", 0);
    const geometry = await image.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      height: element.getBoundingClientRect().height,
      src: element.getAttribute("src"),
    }));
    expect(geometry.src).not.toContain("localhost:3845");
    const widths = [16, 20, 21.1094];
    expect(
      widths.some((width) => Math.abs(width - geometry.width) < 0.05),
    ).toBe(true);
    const heights = [16, 20, 10.8325];
    expect(
      heights.some((height) => Math.abs(height - geometry.height) < 0.05),
    ).toBe(true);
  }
});

test("creation leaves ownership and public credits for project settings", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-project-creation--default&viewMode=story",
  );
  const dialog = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  await expect(
    dialog.getByLabel(m.project_create_organization_label({ number: 1 }), {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: messages.project_create_add_credit,
      exact: true,
    }),
  ).toHaveCount(0);
});
