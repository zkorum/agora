import { expect, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };

test("activity settings, sent updates and the composer preserve the activity and return tab", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("main")
    .getByRole("link")
    .filter({ hasText: "Where do we agree on a greener neighbourhood?" })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  const activityUrl = new URL(page.url());
  await page
    .getByRole("button", {
      name: messages.conversation_settings_title,
      exact: true,
    })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  await settings
    .getByRole("button", { name: messages.email_update_section, exact: true })
    .click();
  await settings
    .getByRole("button", { name: messages.email_update_sent })
    .click();
  await expect(page).toHaveURL(/\/email-updates\/?\?/);
  const listUrl = page.url();
  const header = page.getByRole("banner");
  await expect(
    header.getByRole("link", {
      name: messages.email_update_workspace_settings,
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: messages.email_update_create }).click();
  await expect(page).toHaveURL(/\/email-updates\/new\?/);
  expect(new URL(page.url()).searchParams.get("activity")).toBe(
    activityUrl.pathname.split("/").at(-1),
  );
  const subject = page.getByRole("textbox", {
    name: messages.email_update_compose_subject,
  });
  await expect(
    page.getByRole("button", { name: messages.email_update_choose }),
  ).toHaveCount(0);
  await subject.fill("Keep the unsent draft");
  await header
    .getByRole("link", { name: messages.email_update_workspace_back_to_sent })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(subject).toHaveValue("Keep the unsent draft");
  const unload = page.waitForEvent("dialog");
  const reloading = page.evaluate(() => {
    location.reload();
  });
  const prompt = await unload;
  expect(prompt.type()).toBe("beforeunload");
  await prompt.dismiss();
  await reloading;
  await expect(subject).toHaveValue("Keep the unsent draft");
  await page.evaluate(() => {
    history.back();
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(page).toHaveURL(listUrl);
  await page.goForward();
  await expect(subject).toBeEmpty();
  await page.goBack();
  await expect(page).toHaveURL(listUrl);
  await header
    .getByRole("link", { name: messages.email_update_workspace_settings })
    .click();
  await expect(settings).toBeVisible();
  expect(new URL(page.url()).searchParams.get("tab")).toBe("analysis");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("tab", { name: messages.draft_preview_analysis }),
  ).toHaveAttribute("aria-selected", "true");
});

test("mail shortcuts return to their source and suggest an editable activity", async ({
  page,
}) => {
  const main = page.getByRole("main");
  const banner = page.getByRole("banner");
  const mail = banner.getByRole("link", { name: messages.email_update_create });
  const choose = main.getByRole("button", {
    name: messages.email_update_choose,
  });
  const picker = page.getByRole("dialog", {
    name: messages.email_update_choose,
  });
  await page.goto("/projects");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await expect(mail).toBeVisible();
  const projectUrl = page.url();
  await mail.click();
  await expect(choose).toBeVisible();
  await banner.getByRole("link", { name: /back to project/i }).click();
  await expect(page).toHaveURL(projectUrl);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const title = "Where do we agree on a greener neighbourhood?";
  await page.setViewportSize({ width: 375, height: 720 });
  await main.getByRole("link").filter({ hasText: title }).click();
  const analysis = page.getByRole("tab", {
    name: messages.draft_preview_analysis,
  });
  await analysis.click();
  const projectBack = banner.getByRole("link", { name: /back to project/i });
  const switcher = banner.getByRole("button", { name: /switch activity/i });
  const backBox = await projectBack.boundingBox();
  const switchBox = await switcher.boundingBox();
  if (!backBox || !switchBox) throw new Error("Missing activity navigation");
  expect(backBox.height).toBeLessThanOrEqual(switchBox.height + 2);
  expect(switchBox.x - (backBox.x + backBox.width)).toBeGreaterThanOrEqual(0);
  expect(switchBox.x - (backBox.x + backBox.width)).toBeLessThanOrEqual(8);
  await mail.click();
  const sections = main.getByRole("navigation", {
    name: messages.email_update_section,
  });
  const compose = sections.getByRole("link", {
    name: messages.email_update_create,
  });
  const sent = sections.getByRole("link", { name: messages.email_update_sent });
  await expect(compose).toHaveAttribute("aria-current", "page");
  await sent.click();
  await expect(sent).toHaveAttribute("aria-current", "page");
  await compose.click();
  await expect(compose).toHaveAttribute("aria-current", "page");
  await page.goForward();
  await expect(sent).toHaveAttribute("aria-current", "page");
  await banner
    .getByRole("link", { name: `Back: ${messages.email_update_create}` })
    .click();
  await expect(compose).toHaveAttribute("aria-current", "page");
  await choose.click();
  const suggested = picker.getByRole("checkbox", { name: title });
  await expect(suggested).toBeChecked();
  await suggested.uncheck();
  await suggested.check();
  await picker.getByRole("button", { name: messages.authoring_done }).click();
  const activityBack = banner.getByRole("link", { name: `Back: ${title}` });
  await expect(activityBack).toBeVisible();
  const activityBackBox = await activityBack.boundingBox();
  if (!activityBackBox) throw new Error("Missing activity return link");
  expect(activityBackBox.width).toBeLessThan(375 * 0.8);
  await activityBack.click();
  await expect(analysis).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an unknown activity URL never falls back to composing for the whole project", async ({
  page,
}) => {
  await page.goto("/projects");
  const project = page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project });
  const href = await project.getAttribute("href");
  if (!href) throw new Error("Missing project link");
  const missingId = "dd21a9aa-edba-42ff-8701-000000000001";
  for (const search of [
    `activity=${missingId}`,
    "activity=&activity=other",
    "from=activity",
  ]) {
    await page.goto(`${href}/email-updates/new?${search}`);
    await expect(
      page.getByText(messages.email_update_workspace_scope_missing),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  }
});

test("a project update returns to scoped history after a simulated send on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.project_detail_settings,
  });
  await settings
    .getByRole("combobox", { name: messages.settings_section })
    .click();
  await page
    .getByRole("option", { name: messages.email_update_section })
    .click();
  await settings
    .getByRole("button", { name: messages.email_update_create })
    .click();
  const main = page.getByRole("main");
  await expect(
    main.getByRole("radio", { name: messages.email_update_compose_preview }),
  ).toHaveCount(0);
  await expect(
    main.getByRole("article", { name: messages.email_update_compose_preview }),
  ).toHaveCount(0);
  await main
    .getByRole("textbox", { name: messages.email_update_compose_subject })
    .fill("Riverside results");
  const body = "The <strong>results</strong> are ready to read.";
  await main
    .getByRole("textbox", { name: messages.email_update_compose_body })
    .fill(body);
  await main
    .getByRole("button", { name: messages.email_update_choose })
    .click();
  const picker = page.getByRole("dialog", {
    name: messages.email_update_choose,
  });
  const search = picker.getByRole("searchbox");
  await search.fill("quadratic");
  const quadratic = picker.getByRole("checkbox", { name: /quadratic voting/i });
  await expect(
    picker.getByRole("img", { name: /prioritizing.*quadratic/i }),
  ).toBeVisible();
  await search.press("ArrowDown");
  await expect(quadratic).toBeFocused();
  await quadratic.press("Space");
  await expect(quadratic).toBeChecked();
  await picker.getByRole("button", { name: messages.selector_clear }).click();
  await expect(quadratic).not.toBeChecked();
  await search.fill("neighbourhood");
  const mapping = picker.getByRole("checkbox", { name: /Where do we agree/ });
  await picker
    .getByRole("button", { name: messages.email_update_select_matches })
    .click();
  await expect(mapping).toBeChecked();
  await search.fill("quadratic");
  await expect(quadratic).not.toBeChecked();
  await picker
    .getByRole("button", { name: messages.email_update_select_all })
    .click();
  await picker.getByRole("button", { name: messages.authoring_done }).click();
  await main
    .getByRole("button", { name: messages.email_update_compose_test })
    .click();
  await expect(
    main.getByRole("heading", { name: messages.email_update_compose_review }),
  ).toBeVisible();
  const preview = main.getByRole("article", {
    name: messages.email_update_compose_preview,
  });
  await expect(preview.getByText(body, { exact: true })).toBeVisible();
  await expect(
    preview.getByRole("link", { name: /quadratic voting/i }),
  ).toBeVisible();
  await expect(
    preview.getByRole("link", { name: /Where do we agree/ }),
  ).toBeVisible();
  await expect(preview.getByRole("link", { name: "Pairwise" })).toBeVisible();
  const confirm = main.getByRole("button", {
    name: messages.email_update_compose_confirm,
  });
  await expect(confirm).toBeDisabled();
  const acknowledge = main.getByRole("checkbox", {
    name: messages.email_update_compose_acknowledge,
  });
  await expect(acknowledge).toHaveAttribute("aria-required", "true");
  await expect(acknowledge).toHaveAccessibleDescription(
    messages.email_update_compose_policy,
  );
  await acknowledge.check();
  await expect(confirm).toBeEnabled();
  await main
    .getByRole("button", { name: messages.email_update_compose_edit })
    .click();
  await main
    .getByRole("button", { name: messages.email_update_compose_test })
    .click();
  await expect(acknowledge).not.toBeChecked();
  await expect(confirm).toBeDisabled();
  await acknowledge.check();
  await acknowledge.uncheck();
  await expect(confirm).toBeDisabled();
  await acknowledge.check();
  await confirm.click();
  await expect(
    main.getByRole("heading", { name: messages.email_update_sent }),
  ).toBeVisible();
  await page.goBack();
  await expect(settings).toBeVisible();
  await page.goForward();
  await main.getByRole("link", { name: /Riverside results/ }).click();
  await expect(main.getByText(body, { exact: true })).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.email_update_workspace_back_to_sent })
    .click();
  await page.getByRole("link", { name: messages.email_update_create }).click();
  await expect(
    main.getByRole("textbox", { name: messages.email_update_compose_subject }),
  ).toBeEmpty();
});
