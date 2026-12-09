import { expect, type Page, test } from "@playwright/test";

import type { PostApiV1AuthCheckLoginStatusResponse } from "#lib/api/generated/types.gen.js";
import * as m from "#lib/paraglide/messages.js";

import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };

async function openParticipantProject(page: Page) {
  await page.goto("/projects");
  const project = page.getByRole("main").getByRole("link", {
    name: messages.project_mock_default_project,
    exact: true,
  });
  const href = await project.getAttribute("href");
  if (!href?.startsWith("/project/")) throw new Error("Missing project link");
  const participantUrl = href.replace("/project/", "/participate/");
  await page.goto(participantUrl);
  return participantUrl;
}

const mappingTitle = /Where do we agree on a greener neighbourhood/;

test.describe("participant touch menus", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 812 },
  });

  test("a statement menu consumes the first tap on Share", async ({ page }) => {
    await openParticipantProject(page);
    await page.getByRole("link", { name: mappingTitle }).tap();
    const actions = page
      .getByRole("button", { name: messages.moderation_statement_actions })
      .first();
    const share = page.getByRole("button", {
      name: messages.project_detail_share,
      exact: true,
    });
    await actions.tap();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await share.tap({ force: true });
    await expect(menu).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await share.tap();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: messages.project_workspace_copy_link }),
    ).toBeVisible();
  });
});

test("participants can open project and activity email preferences when onboarding does not ask", async ({
  page,
}) => {
  // The default mock project has emailUpdates set to "off".
  await openParticipantProject(page);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  const projectBell = main.getByRole("button", {
    name: messages.participant_email_project,
  });
  const offLabel = messages.project_create_dynamic_translation_off;
  const onLabel = messages.project_create_dynamic_translation_on;
  await expect(projectBell).toHaveAccessibleDescription(offLabel);
  await projectBell.click();
  const email = dialog.getByRole("textbox", { name: messages.auth_email });
  await expect(email).toBeFocused();
  await email.fill("reader@example.com");
  await dialog.getByRole("button", { name: messages.authoring_next }).click();
  const code = dialog.getByLabel(messages.auth_code_label);
  await expect(code).toBeFocused();
  await dialog
    .getByRole("button", { name: messages.participant_activity_back })
    .click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue("reader@example.com");
  await email.press("Enter");
  await code.fill("123456");
  await dialog.getByRole("button", { name: messages.auth_confirm }).click();
  const off = dialog.getByRole("radio", { name: offLabel, exact: true });
  const on = dialog.getByRole("radio", { name: onLabel, exact: true });
  await expect(off).toBeFocused();
  await expect(off).toBeChecked();
  await on.check();
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(projectBell).toBeFocused();
  await projectBell.click();
  await expect(off).toBeChecked();
  await on.check();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(projectBell).toHaveAccessibleDescription(onLabel);
  await page.getByRole("link", { name: mappingTitle }).click();
  const activityBell = main.getByRole("button", {
    name: messages.participant_email_conversation,
  });
  const inherited = m.conversation_settings_inherit_value(
    { value: onLabel },
    { locale: "en" },
  );
  await expect(activityBell).toHaveAccessibleDescription(inherited);
  await activityBell.click();
  await expect(
    dialog.getByRole("radio", { name: inherited, exact: true }),
  ).toBeChecked();
  await off.check();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await activityBell.click();
  await expect(off).toBeChecked();
});

test("a participant can download the public Mapping export from a shared activity", async ({
  page,
}) => {
  await page.goto("/participate/riverside-demo");
  await page.getByRole("link", { name: mappingTitle }).click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  await page
    .getByRole("button", { name: messages.conversation_export_title })
    .click();
  const dialog = page.getByRole("dialog");
  const request = dialog.getByRole("button", {
    name: messages.conversation_export_request,
  });
  await expect(request).toBeEnabled();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await request.click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("link", { name: /activity\.xlsx/ }).click();
  expect((await download).suggestedFilename()).toBe("activity.xlsx");
});

async function openSurveyReport(page: Page) {
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  await page
    .getByRole("button", { name: messages.polis_analysis_survey, exact: true })
    .click();
}

async function reviewSurveyAnswers(page: Page) {
  await openSurveyReport(page);
  await page
    .getByRole("button", {
      name: messages.participant_survey_review,
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName(
    messages.participant_survey_my_answers,
  );
}

async function closeSurveySummary(page: Page) {
  const summary = page.getByRole("dialog", {
    name: messages.participant_survey_my_answers,
  });
  await summary
    .getByRole("button", {
      name: messages.participant_activity_close_survey,
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function openProjectWithVerification({
  page,
  modeLabel,
}: {
  page: Page;
  modeLabel: string;
}) {
  await page.setViewportSize({ width: 375, height: 800 });
  const projectUrl = await openParticipantProject(page);
  await page.goto(projectUrl.replace("/participate/", "/project/"));
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: messages.settings_section, exact: true })
    .click();
  await page
    .getByRole("option", { name: messages.project_workspace_settings_access })
    .click();
  await dialog
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page.getByRole("option", { name: modeLabel, exact: true }).click();
  await dialog
    .getByRole("button", { name: messages.project_workspace_settings_save })
    .click();
  await expect(dialog).toHaveCount(0);

  await page.goto(projectUrl);
}

test("phone-only onboarding can unlock an activity without casting the interrupted vote", async ({
  page,
}) => {
  await openProjectWithVerification({
    page,
    modeLabel: messages.project_create_strong,
  });
  const dialog = page.getByRole("dialog");
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  const most = page.getByRole("radio", { name: /^Most:/ }).first();
  await most.click();
  await expect(dialog).toHaveAccessibleName(
    messages.participant_verification_title,
  );
  await expect(
    dialog.getByRole("button", {
      name: messages.participant_verification_email,
    }),
  ).toHaveCount(0);
  const phone = dialog.getByRole("textbox", { name: messages.auth_phone });
  await expect(phone).toBeFocused();
  const back = dialog.getByRole("button", {
    name: messages.participant_activity_back,
    exact: true,
  });
  await back.click();
  await expect(dialog).toHaveCount(0);
  await expect(most).not.toBeChecked();
  await most.click();
  await phone.fill("2025550133");
  await dialog.locator('button[type="submit"]').click();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await phone.fill("+33 6 12 34 56 78");
  await dialog.locator('button[type="submit"]').click();
  const code = dialog.getByRole("textbox", { name: messages.auth_code_label });
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription(
    messages.participant_verification_code_hint,
  );
  await back.click();
  await expect(phone).toBeFocused();
  await expect(phone).toHaveValue("+33 6 12 34 56 78");
  await dialog.locator('button[type="submit"]').click();
  await code.fill("98765");
  await code.press("a");
  await code.press("Enter");
  await expect(code).toBeVisible();
  await expect(code).toHaveValue("98765");
  await code.press("4");
  await dialog.getByRole("button", { name: messages.auth_confirm }).click();
  await skipComparisonAgeQuestion({ page });
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText(messages.participant_onboarding_ready_notice, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(most).not.toBeChecked();
  await most.click();
  await expect(most).toBeChecked();
});

test("an unanswered activity survey can be completed directly from participant analysis", async ({
  page,
}) => {
  await openProjectWithVerification({
    page,
    modeLabel: messages.project_create_account,
  });
  await page.getByRole("link", { name: mappingTitle }).click();
  await expect(
    page.getByRole("button", { name: messages.participant_survey_complete }),
  ).toHaveCount(0);
  await openSurveyReport(page);
  const reportUrl = page.url();
  await expect(
    page.getByRole("button", {
      name: messages.participant_survey_review,
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: messages.participant_survey_complete })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(page).toHaveURL(reportUrl);
  await expect(dialog.getByRole("radio")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: messages.participant_verification_phone,
    }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: messages.participant_verification_email })
    .click();
  await dialog
    .getByRole("textbox", { name: messages.auth_email })
    .fill("riverside@example.com");
  await dialog
    .getByRole("button", { name: messages.authoring_next, exact: true })
    .click();
  await dialog
    .getByRole("textbox", { name: messages.auth_code_label })
    .fill("000000");
  await dialog.getByRole("button", { name: messages.auth_confirm }).click();
  await dialog.getByRole("radio", { name: "On foot or by bike" }).check();
  const next = dialog.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  await next.click();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  const callout = page.getByRole("region", {
    name: messages.participant_survey_my_answers,
  });
  await expect(
    callout.getByText(messages.participant_survey_in_progress),
  ).toBeVisible();
  await callout
    .getByRole("button", { name: messages.participant_survey_manage_continue })
    .click();
  await expect(dialog.getByText("2 of 4", { exact: true })).toBeVisible();
  for (let step = 1; step < 4; step++) await next.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    callout.getByRole("button", {
      name: messages.participant_survey_review,
      exact: true,
    }),
  ).toBeFocused();
  await expect(
    page.getByText(messages.participant_onboarding_ready_notice, {
      exact: true,
    }),
  ).toBeVisible();
  await callout
    .getByRole("button", {
      name: messages.participant_survey_review,
      exact: true,
    })
    .click();
  await expect(dialog).toHaveAccessibleName(
    messages.participant_survey_my_answers,
  );
  await expect(
    dialog.getByRole("region", {
      name: messages.participant_survey_project_questions,
    }),
  ).toHaveCount(0);
  const activity = dialog.getByRole("region", {
    name: messages.participant_survey_activity_questions,
  });
  await expect(activity.getByText("On foot or by bike")).toBeVisible();
  await expect(
    activity.getByRole("button", {
      name: messages.participant_survey_manage_withdraw_activity,
    }),
  ).toBeVisible();
  await closeSurveySummary(page);
  await expect(page).toHaveURL(reportUrl);
  await expect(
    page.getByRole("button", {
      name: messages.participant_survey_review,
      exact: true,
    }),
  ).toBeFocused();
});

test("a Mapping card links to the same statement in a fresh browser and keeps demo reports local", async ({
  page,
  context,
  browser,
}) => {
  await openParticipantProject(page);
  await page.getByRole("link", { name: mappingTitle }).click();
  const wording = "Keep two kerbside spaces outside the library";
  const card = page
    .getByRole("tabpanel")
    .getByRole("article")
    .filter({ hasText: wording });
  const trigger = card.getByRole("button", {
    name: messages.moderation_statement_actions,
  });
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    messages.project_workspace_copy_link,
    messages.participant_statement_report,
  ]);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await menu
    .getByRole("menuitem", { name: messages.project_workspace_copy_link })
    .click();
  await expect(page.getByText(messages.participant_share_copied)).toBeVisible();
  const href = await page.evaluate(() => navigator.clipboard.readText());
  const recipient = await browser.newPage();
  try {
    await recipient.goto(href);
    const linked = recipient
      .locator("[id^='statement-']")
      .filter({ hasText: wording });
    await expect(linked).toBeFocused();
    await expect(linked).toBeInViewport();
  } finally {
    await recipient.close();
  }
  const reportRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/report/"))
      reportRequests.push(request.url());
  });
  await trigger.press("ArrowDown");
  const copy = menu.getByRole("menuitem", {
    name: messages.project_workspace_copy_link,
  });
  await expect(copy).toBeFocused();
  await copy.press("ArrowDown");
  const report = menu.getByRole("menuitem", {
    name: messages.participant_statement_report,
  });
  await expect(report).toBeFocused();
  await report.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: messages.participant_statement_report,
  });
  await dialog.getByRole("combobox").click();
  await page
    .getByRole("option", { name: messages.opinion_reason_spam })
    .click();
  await dialog
    .getByRole("button", { name: messages.participant_statement_report })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText(messages.participant_statement_report_sent, { exact: true }),
  ).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(menu.getByRole("menuitem")).toHaveText([
    messages.project_workspace_copy_link,
  ]);
  expect(reportRequests).toEqual([]);
});

test("the quadratic ballot footer meets the bottom of the pane while statements scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openParticipantProject(page);
  await page.getByRole("link", { name: messages.draft_preview_qv }).click();
  await page.getByRole("tab", { name: messages.app_nav_participate }).click();

  const main = page.getByRole("main");
  const ballot = main.getByRole("region", { name: messages.draft_preview_qv });
  const rows = ballot.getByRole("listitem");
  const footer = ballot.locator("footer");
  await rows.first().scrollIntoViewIfNeeded();
  await expect(ballot.getByText("riverside_team", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    ballot.getByText(messages.participant_seed_item, { exact: true }),
  ).toHaveCount(0);
  await expect(rows.locator("time, img")).toHaveCount(0);
  await expect(
    main.getByRole("combobox", { name: messages.polis_filter_title }),
  ).toHaveCount(0);
  await expect(
    main.getByRole("button", { name: messages.participant_statement_add }),
  ).toHaveCount(0);
  const paneBottom = await main.evaluate(
    (el) => el.getBoundingClientRect().bottom,
  );
  await expect
    .poll(async () => {
      const footerBottom = await footer.evaluate(
        (el) => el.getBoundingClientRect().bottom,
      );
      return Math.abs(paneBottom - footerBottom);
    })
    .toBeLessThan(1);

  await main.evaluate((el) => {
    el.scrollTo(0, el.scrollHeight);
  });
  const lastRowBottom = await rows
    .last()
    .evaluate((el) => el.getBoundingClientRect().bottom);
  expect(lastRowBottom).toBeLessThanOrEqual(
    await footer.evaluate((el) => el.getBoundingClientRect().top),
  );
});

test("Mapping distinguishes seed statements from other participants' statements", async ({
  page,
}) => {
  await openParticipantProject(page);
  await page.getByRole("link", { name: mappingTitle }).click();
  const cards = page.getByRole("tabpanel").getByRole("article");
  const editedSeed = cards.filter({
    hasText: "Replace one in three kerbside parking spaces",
  });
  await expect(
    editedSeed.getByText(messages.participant_seed_item, { exact: true }),
  ).toBeVisible();
  await expect(
    editedSeed.getByText(messages.polis_analysis_edited, { exact: true }),
  ).toBeVisible();
  await expect(editedSeed.locator("time")).toHaveCount(0);
  for (const username of ["blue_basil", "silver_maple"]) {
    const participant = cards.filter({ hasText: username });
    await expect(participant.locator("time")).toBeVisible();
    await expect(
      participant.getByText(messages.participant_seed_item, { exact: true }),
    ).toHaveCount(0);
  }
});

test("keyboard navigation brings the focused ranking heading into view on a short screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 480 });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  const community = page
    .getByRole("navigation", { name: messages.polis_analysis_sections })
    .getByRole("button", { name: messages.comparison_analysis_community });
  await community.focus();
  await community.evaluate((button) => {
    button.scrollIntoView({ block: "end", behavior: "instant" });
  });
  await community.press("Enter");

  const heading = page.getByRole("heading", {
    name: messages.comparison_analysis_community,
    exact: true,
  });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 0.99 });
});

test("participants can read comparison survey results and small checkpoint counts stay private", async ({
  page,
}) => {
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  const analysis = page.getByRole("tabpanel", {
    name: messages.draft_preview_analysis,
  });
  const survey = analysis.getByRole("button", {
    name: messages.polis_analysis_survey,
    exact: true,
  });
  const previous = analysis.getByRole("button", {
    name: messages.polis_controls_previous,
  });
  const preview = analysis.getByRole("region", {
    name: messages.polis_analysis_survey_results,
  });
  const fade = preview.locator("[data-survey-fade]");
  await expect(preview.getByRole("article")).toHaveCount(1);
  await expect(fade).toBeVisible();
  await expect(fade).toHaveCSS("pointer-events", "none");
  await expect(fade).toHaveCSS("height", "48px");
  const clip = preview
    .locator(".overflow-hidden")
    .filter({ has: page.getByRole("article") });
  await expect(clip).toHaveCSS("max-height", "352px");
  await expect(clip.getByRole("button")).toHaveCount(0);
  await previous.click();
  await expect(preview.getByRole("term")).toHaveCount(0);
  await expect(preview).toContainText(
    messages.participant_activity_survey_suppressed,
  );
  await expect(fade).toHaveCount(0);
  // The same protected result can wrap beyond the cap in a narrow pane.
  await preview.evaluate((el) => {
    el.style.inlineSize = "4ch";
  });
  await expect(fade).toBeVisible();
  await preview.evaluate((el) => {
    el.style.removeProperty("inline-size");
  });
  await expect(fade).toHaveCount(0);
  await preview
    .getByRole("button", {
      name: m.polis_analysis_view_section({
        section: messages.polis_analysis_survey,
      }),
    })
    .click();
  await expect(survey).toHaveAttribute("aria-current", "page");
  const question = analysis.getByRole("article").filter({
    has: page.getByRole("heading", {
      name: messages.project_survey_age_prompt,
    }),
  });
  await expect(
    question.getByText(messages.participant_activity_survey_suppressed),
  ).toBeVisible();
  await expect(question.getByRole("definition")).toHaveCount(0);
  await expect(question.getByText(/answers · All participants$/)).toHaveCount(
    0,
  );
  await analysis
    .getByRole("button", { name: messages.polis_controls_next })
    .click();
  await expect(
    question.getByText("48 answers · All participants"),
  ).toBeVisible();
  await expect(question.getByText("25–34", { exact: true })).toBeVisible();
  await expect(question.getByRole("term")).toHaveCount(8);
  await expect(fade).toHaveCount(0);
  await expect(clip).toHaveCount(0);
  await previous.click();
  await expect(
    question.getByText(messages.participant_activity_survey_suppressed),
  ).toBeVisible();
});

test("the public mobile Pairwise survey lets a participant answer, edit and withdraw without changing the report", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/participate/riverside-demo");
  await page
    .getByRole("link", { name: messages.draft_preview_pairwise, exact: true })
    .click();
  await openSurveyReport(page);
  const reportUrl = page.url();
  const answers = page.getByRole("region", {
    name: messages.participant_survey_my_answers,
  });
  const results = page.getByRole("region", {
    name: messages.polis_analysis_survey_results,
  });
  const answer = answers.getByRole("button", {
    name: messages.participant_survey_complete,
  });
  const review = answers.getByRole("button", {
    name: messages.participant_survey_review,
    exact: true,
  });
  const dialog = page.getByRole("dialog");
  const activity = dialog.getByRole("region", {
    name: messages.participant_survey_activity_questions,
  });
  await expect(answer).toBeInViewport();
  await expect(review).toHaveCount(0);
  await expect(
    results.getByRole("heading", { name: messages.project_survey_age_prompt }),
  ).toBeVisible();
  await expect(results.getByRole("term")).toHaveCount(8);
  const aggregate = await results.innerText();
  await answer.click();
  const firstAge = dialog.getByRole("radio", { name: "18–24" });
  await firstAge.check();
  await dialog
    .getByRole("button", { name: messages.authoring_next, exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText(messages.participant_onboarding_ready_notice, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(review).toBeFocused();
  await review.click();
  await expect(
    dialog.getByRole("region", {
      name: messages.participant_survey_project_questions,
    }),
  ).toHaveCount(0);
  await expect(activity.getByText("18–24", { exact: true })).toBeVisible();
  await activity
    .getByRole("button", {
      name: messages.participant_survey_manage_edit_answer,
    })
    .click();
  await expect(firstAge).toBeChecked();
  await dialog.getByRole("radio", { name: "35–44" }).check();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(activity.getByText("35–44", { exact: true })).toBeVisible();
  await closeSurveySummary(page);
  await expect(page).toHaveURL(reportUrl);
  await expect(results).toHaveText(aggregate, { useInnerText: true });

  // Both comparisons ask the same age question; their answers must not be shared.
  const projectLink = page.getByRole("banner").getByRole("link", {
    name: new RegExp(messages.project_mock_default_project),
  });
  await projectLink.click();
  await page
    .getByRole("link", { name: messages.draft_preview_bws, exact: true })
    .click();
  await openSurveyReport(page);
  await expect(answer).toBeVisible();
  await expect(review).toHaveCount(0);
  await projectLink.click();
  await page
    .getByRole("link", { name: messages.draft_preview_pairwise, exact: true })
    .click();
  await openSurveyReport(page);
  await review.click();
  await expect(activity.getByText("35–44", { exact: true })).toBeVisible();
  const withdrawActivity = activity.getByRole("button", {
    name: messages.participant_survey_manage_withdraw_activity,
  });
  await withdrawActivity.click();
  await expect(dialog).toHaveAccessibleDescription(
    messages.participant_survey_withdraw_activity_help,
  );
  const back = dialog.locator("header").getByRole("button", {
    name: messages.participant_activity_back,
    exact: true,
  });
  await back.click();
  await expect(withdrawActivity).toBeFocused();
  await expect(activity.getByText("35–44", { exact: true })).toBeVisible();
  await withdrawActivity.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(back).toBeInViewport();
  await expect(dialog.locator("[data-dialog-scroll-body]")).toHaveCount(0);
  await dialog
    .getByRole("button", { name: messages.participant_survey_withdraw })
    .click();
  await closeSurveySummary(page);
  await expect(review).toHaveCount(0);
  await expect(answer).toBeVisible();
  await expect(results).toHaveText(aggregate, { useInnerText: true });
});

for (const activity of ["qv", "gathering"] as const) {
  test(`participant ${activity} report does not infer survey counts from participation`, async ({
    page,
  }) => {
    await openParticipantProject(page);
    await page
      .getByRole("link", {
        name:
          activity === "qv"
            ? messages.draft_preview_qv
            : /What would make our neighbourhood greener/,
      })
      .click();
    if (activity === "gathering") await openSurveyReport(page);
    else
      await page
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .click();
    const survey = page.getByRole("region", {
      name: messages.polis_analysis_survey_results,
    });
    if (activity === "qv") {
      await expect(
        page.getByRole("heading", {
          name: messages.comparison_analysis_personal,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: messages.comparison_analysis_community,
        }),
      ).toBeVisible();
      await expect(
        survey.getByText("47 answers · All participants"),
      ).toBeVisible();
      return;
    }
    await expect(survey).toContainText(messages.polis_analysis_no_survey);
    await expect(survey.getByRole("article")).toHaveCount(0);
    await expect(survey.getByRole("button")).toHaveCount(0);
  });
}

for (const width of [375, 1024]) {
  test(`participant action bar shows Analysis and opens count details and Share at ${String(width)}px`, async ({
    page,
  }) => {
    const height = 720;
    await page.setViewportSize({ width, height });
    await openParticipantProject(page);
    await page.getByRole("link", { name: mappingTitle }).click();
    const analysis = page.getByRole("tab", { name: "Analysis", exact: true });
    const share = page.getByRole("button", { name: "Share", exact: true });
    await analysis.scrollIntoViewIfNeeded();
    // An icon-only tab can still have the accessible name “Analysis”.
    const labelBounds = await analysis
      .getByText("Analysis", { exact: true })
      .boundingBox();
    expect(labelBounds?.width ?? 0).toBeGreaterThan(10);
    const shareBounds = await share.boundingBox();
    if (!labelBounds || !shareBounds) throw new Error("Missing action bar");
    const labelCenter = labelBounds.y + labelBounds.height / 2;
    expect(labelCenter).toBeGreaterThanOrEqual(shareBounds.y);
    expect(labelCenter).toBeLessThanOrEqual(shareBounds.y + shareBounds.height);

    await analysis.click();
    await page.getByRole("button", { name: /^Opening/ }).click();
    for (const name of ["Votes", "Participants", "Share"]) {
      const trigger = page.getByRole("button", {
        name: new RegExp(`^${name}\\b`),
      });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name, exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog).toBeInViewport({ ratio: 1 });
      const bounds = await dialog.boundingBox();
      if (!bounds) throw new Error(`Missing ${name} dialog`);
      if (width === 375) {
        expect(bounds.width).toBeCloseTo(width, 0);
        expect(bounds.y + bounds.height).toBeCloseTo(height, 0);
      } else if (name === "Share") {
        const anchor = await trigger.boundingBox();
        if (!anchor) throw new Error("Missing Share button");
        expect(
          Math.min(
            Math.abs(bounds.y - (anchor.y + anchor.height)),
            Math.abs(bounds.y + bounds.height - anchor.y),
          ),
        ).toBeLessThan(16);
      } else {
        expect(bounds.width).toBeLessThan(width);
        expect(bounds.y + bounds.height / 2).toBeCloseTo(height / 2, 0);
      }
      if (name === "Participants") {
        await expect(dialog.getByText("28", { exact: true })).toBeVisible();
        await expect(dialog.getByText("312", { exact: true })).toBeVisible();
      } else if (name === "Share") {
        await expect(
          dialog.getByRole("button", {
            name: messages.project_workspace_copy_link,
          }),
        ).toBeEnabled();
      } else {
        await expect(dialog).toContainText(
          messages.participant_counts_votes_help,
        );
      }
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    }
  });
}

test("the mobile Share drawer follows the grip, snaps back, and dismisses on a longer pull", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await openParticipantProject(page);
  await page.getByRole("link", { name: mappingTitle }).click();
  const share = page.getByRole("button", {
    name: messages.project_detail_share,
    exact: true,
  });
  await share.click();
  const drawer = page.getByRole("dialog", {
    name: messages.project_detail_share,
    exact: true,
  });
  const handle = drawer.getByRole("button", {
    name: messages.workspace_dialog_close,
    exact: true,
  });
  await expect(drawer).toBeInViewport({ ratio: 1 });
  const grip = await handle.boundingBox();
  const bounds = await drawer.boundingBox();
  if (!grip || !bounds) throw new Error("Missing drawer or grip");
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 20, { steps: 4 });
  await expect
    .poll(async () => (await drawer.boundingBox())?.y)
    .toBeCloseTo(bounds.y + 20, 0);
  // Once a downward pull starts, horizontal drift must not snap it back.
  await page.mouse.move(x + 50, y + 20);
  await expect
    .poll(async () => (await drawer.boundingBox())?.y)
    .toBeCloseTo(bounds.y + 20, 0);
  await page.mouse.up();
  await expect
    .poll(async () => (await drawer.boundingBox())?.y)
    .toBeCloseTo(bounds.y, 0);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 110, { steps: 6 });
  await page.mouse.up();
  await expect(drawer).toBeHidden();
  await expect(share).toBeFocused();
});

test("copy, QR and native sharing use a portable participant link", async ({
  browser,
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    navigator.share = (data) => {
      sessionStorage.setItem("test-shared-url", data?.url ?? "");
      return Promise.resolve();
    };
  });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_qv) })
    .click();
  const share = page.getByRole("button", {
    name: messages.project_detail_share,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.project_detail_share,
    exact: true,
  });
  await share.click();
  await dialog
    .getByRole("button", { name: messages.project_workspace_copy_link })
    .click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const destination = new URL(url);
  expect(destination.origin).toBe(new URL(page.url()).origin);
  expect(destination.pathname).toMatch(
    /\/participate\/riverside-demo\/activity\//,
  );
  expect(destination.hash).toBe("");
  await expect(dialog).toBeHidden();
  await share.click();
  await dialog
    .getByRole("button", { name: messages.project_workspace_share_via })
    .click();
  expect(
    await page.evaluate(() => sessionStorage.getItem("test-shared-url")),
  ).toBe(url);
  await expect(dialog).toBeHidden();
  await share.click();
  await dialog
    .getByRole("button", { name: messages.project_workspace_show_qr_code })
    .click();
  const qrDialog = page.getByRole("dialog", {
    name: messages.participant_share_qr_title,
    exact: true,
  });
  const code = qrDialog.getByRole("img");
  await expect(code).toBeVisible();
  // Changing the Share menu's breakpoint must not unmount its open QR dialog.
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(code).toBeInViewport({ ratio: 1 });
  // Verify a fresh copy from inside the modal, independently of the menu action above.
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await qrDialog
    .getByRole("button", { name: messages.project_workspace_copy_link })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(url);
  await expect(code).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(qrDialog).toBeHidden();
  await expect(
    dialog.getByRole("button", {
      name: messages.project_workspace_show_qr_code,
    }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();
  const recipient = await browser.newContext();
  try {
    const tab = await recipient.newPage();
    await tab.goto(url);
    await expect(
      tab.getByRole("heading", {
        name: messages.draft_preview_qv,
        exact: true,
      }),
    ).toBeVisible();
    await tab.reload();
    await expect(
      tab.getByRole("tab", {
        name: messages.draft_preview_analysis,
        exact: true,
      }),
    ).toBeVisible();
  } finally {
    await recipient.close();
  }
});

test("Cancel preserves a visitor's saved statement; dismissing the editor can save or discard the draft", async ({
  page,
}) => {
  const visitor = {
    isKnown: false,
    isRegistered: false,
    isLoggedIn: false,
    credentials: { email: null, phone: null, rarimo: null },
  } satisfies PostApiV1AuthCheckLoginStatusResponse["loggedInStatus"];
  await page.route("**/api/v1/auth/check-login-status", (route) =>
    route.fulfill({ json: { loggedInStatus: visitor } }),
  );
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();
  await page
    .getByRole("button", {
      name: messages.participant_statement_add,
      exact: true,
    })
    .click();

  const composer = page.getByRole("dialog", {
    name: messages.participant_statement_add,
  });
  await skipComparisonAgeQuestion({ page });
  await expect(composer).toBeVisible();
  await expect(
    composer.getByRole("button", { name: messages.language_label }),
  ).toHaveCount(0);
  const editor = page.getByRole("dialog").getByRole("textbox");
  await expect(editor).toHaveAttribute(
    "aria-placeholder",
    messages.participant_statement_placeholder,
  );
  await expect(
    composer.getByRole("button", {
      name: messages.opinion_writing_tips_short,
    }),
  ).toHaveCount(0);
  const statement = "Make the riverside path accessible.";
  await editor.fill(statement);
  await page
    .locator("[data-dialog-overlay]")
    .click({ position: { x: 5, y: 5 } });
  await page
    .getByRole("button", { name: messages.participant_statement_draft_save })
    .click();

  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.language_label })
    .click();
  await page.getByRole("button", { name: "Français", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  const add = page.getByRole("button", {
    name: fr.participant_statement_add,
    exact: true,
  });
  await add.click();
  await skipComparisonAgeQuestion({ page, nextLabel: fr.authoring_next });
  await expect(editor).toHaveText(statement);
  const edited = `${statement} Add lighting.`;
  await editor.fill(edited);
  const cancel = page.getByRole("button", {
    name: fr.project_create_cancel,
    exact: true,
  });
  const prompt = page.getByRole("dialog", { name: fr.editor_discard_title });
  await cancel.click();
  await expect(prompt).toBeVisible();
  await expect(
    prompt.getByRole("button", { name: fr.participant_statement_draft_save }),
  ).toHaveCount(0);
  await prompt.getByRole("button", { name: fr.editor_keep_editing }).click();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveText(edited);
  await cancel.click();
  await prompt.getByRole("button", { name: fr.editor_discard_changes }).click();
  await add.click();
  await expect(editor).toHaveText(statement);
  await editor.fill(`${statement} Add benches.`);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: fr.participant_statement_draft_discard })
    .click();
  await page.reload();
  await add.click();
  await skipComparisonAgeQuestion({ page, nextLabel: fr.authoring_next });
  await expect(editor).toHaveText("");
});

test("an expired participant link cannot reopen the receiving tab's local copy", async ({
  page,
}) => {
  await openParticipantProject(page);
  const mapping = page.getByRole("link", { name: mappingTitle });
  const href = await mapping.getAttribute("href");
  if (!href) throw new Error("Missing activity link");
  await page.goto(`${href}#participant-preview=${crypto.randomUUID()}`);
  await expect(page.getByRole("alert")).toHaveText(
    messages.project_create_workspace_error,
  );
  await expect(page.getByRole("heading", { name: mappingTitle })).toHaveCount(
    0,
  );
});

test("the participant header keeps its controls and language search usable with enlarged text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await openParticipantProject(page);
  await page.getByRole("link", { name: mappingTitle }).click();
  await expect(page.getByRole("heading", { name: mappingTitle })).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 200%; }" });

  const header = page.getByRole("banner");
  const back = header.getByRole("link", {
    name: new RegExp(messages.project_mock_default_project),
  });
  const language = header.getByRole("button", {
    name: `${messages.language_label} English EN`,
    exact: true,
  });
  const login = header.getByRole("button", {
    name: messages.app_account_login,
  });
  for (const control of [back, language, login]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await language.click();
  const picker = page.getByRole("dialog", { name: messages.language_label });
  const search = picker.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("French");
  const result = picker.getByRole("button", { name: "Français", exact: true });
  await expect(picker.getByRole("button")).toHaveCount(1);
  await expect(result).toBeInViewport();
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test("public credits match across project and activity and restore after visiting an organization", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const projectUrl = await openParticipantProject(page);
  const credits = page.getByRole("button", { name: /credits/i });
  const dialog = page.getByRole("dialog", { name: /credits/i });
  async function openAndCheckCredits() {
    await credits.click();
    await expect(dialog).toContainText(
      messages.project_mock_personal_organization,
    );
    await expect(dialog).toContainText("Civic Tomorrow Collective");
    await expect(dialog).toContainText("Neighbourhood Greening Fund");
    await expect(dialog.getByText("Partner", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Sponsor", { exact: true })).toBeVisible();
  }
  await openAndCheckCredits();
  await page.keyboard.press("Escape");
  await expect(credits).toBeFocused();
  await page.getByRole("link", { name: mappingTitle }).click();
  const header = page.getByRole("banner");
  await expect(
    header.getByRole("link", {
      name: new RegExp(messages.project_mock_default_project),
    }),
  ).toHaveAttribute("href", projectUrl);
  await expect(header.getByRole("img", { name: "Agora" })).toHaveCount(0);
  const analysis = page.getByRole("tab", {
    name: messages.draft_preview_analysis,
    exact: true,
  });
  await analysis.click();
  await openAndCheckCredits();
  const activityUrl = page.url();
  const partner = dialog.getByRole("link", {
    name: "Civic Tomorrow Collective",
  });
  await partner.click();
  await expect(page).toHaveURL(/\/explore\/organizations\/civic-tomorrow$/);
  const riverside = page.getByRole("article").filter({
    has: page.getByRole("link", { name: "Safer streets for Riverside" }),
  });
  await riverside.getByRole("button", { name: /credits/i }).click();
  await expect(dialog.getByText("Civic Tomorrow Collective")).toBeVisible();
  await expect(partner).toHaveCount(0);
  await expect(
    dialog.getByRole("link", { name: "Riverside Trust" }),
  ).toHaveAttribute("href", "/explore/organizations/riverside-trust");
  await page.keyboard.press("Escape");
  await header
    .getByRole("link", { name: messages.project_create_credits, exact: true })
    .click();
  await expect(page).toHaveURL(activityUrl);
  await expect(partner).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(credits).toBeFocused();
  await expect(analysis).toHaveAttribute("aria-selected", "true");
});

test("the top bar follows a jump past an activity heading that starts below the fold", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 320 });
  await openParticipantProject(page);
  const main = page.getByRole("main");
  await main.getByRole("link", { name: mappingTitle }).click();
  const heading = main.getByRole("heading", { name: mappingTitle });
  const topBarTitle = page.getByRole("banner").getByText(mappingTitle);
  await expect(heading).toBeVisible();
  await expect(heading).not.toBeInViewport();
  await expect(topBarTitle).toBeHidden();

  await main.evaluate((pane) => {
    pane.scrollTop = pane.scrollHeight;
  });
  await expect(topBarTitle).toBeInViewport();
  await main.evaluate((pane) => {
    pane.scrollTop = 0;
  });
  await expect(topBarTitle).toBeHidden();
});

test("Gathering onboarding preserves a draft until the participant submits, and the saved response remains editable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openParticipantProject(page);
  const source = page.getByRole("link", {
    name: /What would make our neighbourhood greener/,
  });
  const back = page.getByRole("banner").getByRole("link", {
    name: new RegExp(messages.project_mock_default_project),
  });
  const idea = page.getByRole("textbox", { name: /Idea/ });
  await source.click();
  await idea.fill("Add benches at the library.");
  await expect(page.getByRole("tablist").getByRole("tab")).toHaveCount(2);
  await openSurveyReport(page);
  const sections = page.getByRole("navigation", {
    name: messages.polis_analysis_sections,
  });
  const yourResponse = sections.getByRole("button", {
    name: messages.authoring_response_preview,
    exact: true,
  });
  await yourResponse.click();
  await expect(page.getByText("Add benches at the library.")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /^Participants:/ }),
  ).toHaveCount(0);
  const responseTab = page.getByRole("tab", {
    name: messages.authoring_response_preview,
  });
  await page
    .getByRole("region", { name: messages.authoring_response_preview })
    .getByRole("button", { name: messages.authoring_response_preview })
    .press("Enter");
  await expect(responseTab).toBeFocused();
  await expect(idea).toHaveValue("Add benches at the library.");
  const description = "Place a bench next to the library entrance.\n"
    .repeat(18)
    .trim();
  await page.getByRole("textbox", { name: /Description/ }).fill(description);
  const submit = page.getByRole("button", {
    name: messages.participant_gather_submit,
  });
  const survey = page.getByRole("dialog");
  const notice = page.getByText(messages.participant_gather_submitted, {
    exact: true,
  });
  await submit.click();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_welcome_title,
  );
  await page.keyboard.press("Escape");
  await expect(submit).toBeFocused();
  await expect(notice).toHaveCount(0);
  await submit.click();
  await survey
    .getByRole("radio", { name: messages.project_survey_nearby })
    .check();
  await survey
    .getByRole("button", { name: messages.authoring_next, exact: true })
    .click();
  await expect(survey).toHaveCount(0);
  await expect(idea).toHaveValue("Add benches at the library.");
  await expect(page.getByRole("textbox", { name: /Description/ })).toHaveValue(
    description,
  );
  await expect(notice).toHaveCount(0);
  await submit.click();
  await expect(notice).toBeVisible();
  const review = page.getByRole("button", {
    name: messages.participant_survey_review,
    exact: true,
  });
  await expect(review).toHaveCount(0);
  await openSurveyReport(page);
  await review.click();
  const editSurvey = survey.getByRole("button", {
    name: messages.participant_survey_manage_edit_answer,
  });
  await editSurvey.click();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_activity_questions,
  );
  await expect(
    survey.getByRole("radio", { name: messages.project_survey_nearby }),
  ).toBeChecked();
  await page.goBack();
  await expect(editSurvey).toBeFocused();
  await editSurvey.click();
  await expect(survey.getByRole("radio").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await yourResponse.click();
  await expect(
    page
      .getByRole("definition")
      .filter({ hasText: "Add benches at the library." }),
  ).toBeVisible();
  await back.click();
  await expect(source).toBeVisible();
  await page.goBack();
  await expect(yourResponse).toHaveAttribute("aria-current", "page");
  await responseTab.click();
  const more = page
    .getByRole("tabpanel")
    .getByRole("button", { name: messages.common_see_more });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await page.getByRole("button", { name: messages.common_see_less }).click();
  await back.click();
  await source.click();
  await page
    .getByRole("button", { name: messages.authoring_edit_response })
    .click();
  await expect(idea).toHaveValue("Add benches at the library.");
  await idea.fill("Add benches with armrests.");
  await page.getByRole("button", { name: /Save/ }).click();
  await expect(
    page
      .getByRole("definition")
      .filter({ hasText: "Add benches with armrests." }),
  ).toBeVisible();
  await back.click();
  await source.click();
  await expect(
    page
      .getByRole("definition")
      .filter({ hasText: "Add benches with armrests." }),
  ).toBeVisible();
});

test("the mobile response reader keeps Next in place and restores focus on close", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 640 });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: /What would make our neighbourhood greener/ })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  const responses = page.getByRole("button", {
    name: new RegExp(`^${RegExp.escape(messages.gathering_analysis_read)}:`),
  });
  const opener = responses.first();
  await expect(opener).toBeVisible();
  const total = String(await responses.count());
  await opener.press("Enter");
  const reader = page.getByRole("dialog", {
    name: messages.gathering_analysis_read,
  });
  const next = reader.getByRole("button", { name: messages.authoring_next });
  const position = await next.boundingBox();
  if (!position) throw new Error("Missing reader navigation");
  await next.press("Enter");
  await expect(
    reader.getByRole("heading", {
      name: m.gathering_response_position({ current: "2", total }),
      exact: true,
    }),
  ).toBeFocused();
  await page.mouse.click(
    position.x + position.width / 2,
    position.y + position.height / 2,
  );
  await expect(
    reader.getByRole("heading", {
      name: m.gathering_response_position({ current: "3", total }),
      exact: true,
    }),
  ).toBeFocused();
  await reader
    .getByRole("button", { name: messages.authoring_previous })
    .press("Enter");
  await expect(
    reader.getByRole("heading", {
      name: m.gathering_response_position({ current: "2", total }),
      exact: true,
    }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

for (const width of [320, 1280]) {
  test(`Mapping fits the viewport and keeps navigation and the composer reachable at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openParticipantProject(page);
    await page.getByRole("link", { name: mappingTitle }).click();
    const topBar = page.getByRole("banner");
    const topBarTitle = topBar.getByText(mappingTitle);
    await expect(
      page.getByRole("heading", { name: mappingTitle }),
    ).toBeInViewport();
    await expect(topBarTitle).toBeHidden();
    const survey = page.getByRole("dialog");
    await expect(survey).toHaveCount(0);
    await page
      .getByRole("radio", {
        name:
          width === 320
            ? messages.authoring_disagree
            : messages.authoring_unsure,
        exact: true,
      })
      .first()
      .click();
    const next = survey.getByRole("button", {
      name: messages.authoring_next,
      exact: true,
    });
    await expect(next).toBeInViewport({ ratio: 1 });
    await expect(survey.getByText("1 of 4", { exact: true })).toBeVisible();
    const bounds = await survey.boundingBox();
    if (!bounds) throw new Error("Missing survey dialog");
    if (width === 320) {
      expect(bounds.x).toBeCloseTo(0, 0);
      expect(bounds.y + bounds.height).toBeCloseTo(800, 0);
    } else {
      expect(bounds.x).toBeGreaterThan(0);
      expect(bounds.y + bounds.height / 2).toBeCloseTo(400, 0);
    }
    for (let step = 0; step < 4; step++) await next.click();

    const firstOpinion = page.getByRole("radiogroup").first();
    const choices = firstOpinion.getByRole("radio");
    await expect(choices).toHaveText(["Disagree", "Unsure", "Agree"]);
    const [disagree, unsure, agree] = await choices.evaluateAll((radios) =>
      radios.map((radio) => radio.getBoundingClientRect().y),
    );
    expect(unsure).toBe(disagree);
    expect(agree).toBe(disagree);
    const add = page.getByRole("button", {
      name: "Add statement",
      exact: true,
    });
    await expect(add).toBeInViewport();
    const top = await add.evaluate(
      (button) => button.getBoundingClientRect().top,
    );
    if (width === 320) expect(top).toBeGreaterThan(700);
    else expect(top).toBeLessThan(disagree);

    const main = page.getByRole("main");
    const analysis = page.getByRole("tab", { name: "Analysis", exact: true });
    const filter = main.getByRole("combobox", {
      name: messages.polis_filter_title,
    });
    async function expectContentToFit() {
      const { scrollWidth, clientWidth } = await main.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(scrollWidth).toBe(clientWidth);
    }
    await expectContentToFit();
    await main.evaluate((el) => {
      el.scrollTo(0, el.scrollHeight);
    });
    await expect(analysis).toBeInViewport({ ratio: 1 });
    await expect(add).toBeInViewport({ ratio: 1 });
    if (width === 320) {
      await expect(filter).not.toBeInViewport();
    } else {
      await expect(filter).toBeInViewport({ ratio: 1 });
    }
    await expect(topBarTitle).toBeInViewport();
    await expect(
      topBar.getByRole("img", { name: messages.project_detail_polis }),
    ).toBeInViewport();
    await analysis.click();
    const timeline = page.getByRole("group", {
      name: messages.polis_controls_timeline,
    });
    await expect(timeline).toBeVisible();
    await expect(
      main.getByTitle("Participants: 312", { exact: true }),
    ).toBeVisible();
    await timeline.getByRole("button", { name: /^Opening/ }).click();
    await expect(
      main.getByTitle("Participants: 28", { exact: true }),
    ).toBeVisible();
    await main.evaluate((el) => {
      el.scrollTo(0, 0);
    });
    await expect(topBarTitle).toBeHidden();
    await expectContentToFit();
    await page.getByRole("tab", { name: "Statements", exact: true }).click();
    await expect(
      main.getByTitle("Participants: 312", { exact: true }),
    ).toBeVisible();
    const cards = main.getByRole("tabpanel").getByRole("article");
    const originalAvatar = await cards
      .filter({ hasText: "silver_maple" })
      .locator("img")
      .getAttribute("src");
    if (!originalAvatar) throw new Error("Missing participant avatar");
    await add.click();
    const dialog = page.getByRole("dialog", { name: "Add statement" });
    const submit = dialog.getByRole("button", {
      name: "Submit statement",
      exact: true,
    });
    await expect(submit).toBeDisabled();
    const statement = "Improve crossings at the entrance.";
    const editor = dialog.getByRole("textbox");
    await expect(editor).toHaveAttribute(
      "aria-placeholder",
      messages.opinion_placeholder,
    );
    await editor.fill("Improve crossings.");
    await editor.press("End");
    await editor.press("ArrowLeft");
    const tips = dialog.getByRole("button", {
      name: messages.opinion_writing_tips_short,
    });
    await tips.click();
    const help = page.getByRole("dialog", {
      name: messages.opinion_writing_tips,
    });
    await expect(
      help.getByText(messages.opinion_writing_split_example),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(help).toBeHidden();
    await expect(editor).toBeFocused();
    await tips.click();
    await page.evaluate(() => {
      history.back();
    });
    const keepEditing = page.getByRole("button", {
      name: messages.editor_keep_editing,
    });
    await expect(keepEditing).toBeFocused();
    await expect(help).toBeHidden();
    await keepEditing.click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText(" at the entrance");
    await expect(editor).toHaveText(statement);
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expect(add).toBeFocused();
    await expect(
      page.getByText(messages.participant_statement_submitted, { exact: true }),
    ).toBeVisible();
    const submittedCard = cards.filter({ hasText: statement });
    await expect(
      submittedCard.getByText("silver_maple", { exact: true }),
    ).toBeVisible();
    await expect(submittedCard.locator("img")).toHaveAttribute(
      "src",
      originalAvatar,
    );
    await expect(submittedCard.locator("time")).toBeVisible();
    const agreeWithSubmission = submittedCard
      .getByRole("radiogroup", { name: statement, exact: true })
      .getByRole("radio", { name: "Agree", exact: true });
    await agreeWithSubmission.click();
    await filter.click();
    await page.getByRole("option", { name: /^Moderation History/ }).click();
    await expect(
      main.getByText(messages.demo_buses, { exact: true }),
    ).toBeVisible();
    await expect(main.getByRole("radio")).toHaveCount(0);
    await expectContentToFit();
    await filter.click();
    await page.getByRole("option", { name: /^New\b/ }).click();
    await expect(agreeWithSubmission).toBeChecked();
  });
}

async function pauseComparisonClock(page: Page) {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
}

async function skipComparisonAgeQuestion({
  page,
  nextLabel = messages.authoring_next,
}: {
  page: Page;
  nextLabel?: string;
}) {
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "18–24" })).not.toBeChecked();
  await dialog.getByRole("button", { name: nextLabel, exact: true }).click();
}

async function unlockComparisonBallot(page: Page) {
  const choice = page.getByRole("tabpanel").getByRole("radio").first();
  await choice.click();
  await skipComparisonAgeQuestion({ page });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(choice).not.toBeChecked();
}

test("desktop participants can add a statement from the bottom of a comparison ballot and find it in My statements", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  const main = page.getByRole("main");
  await expect(main.getByRole("table")).toBeVisible();
  await main.evaluate((pane) => {
    pane.scrollTo({ top: pane.scrollHeight, behavior: "instant" });
  });
  const add = main.getByRole("button", { name: "Add statement", exact: true });
  await expect(add).toBeInViewport({ ratio: 1 });
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add statement" });
  await skipComparisonAgeQuestion({ page });
  const statement = "Add a pedestrian crossing by the school.";
  await dialog.getByRole("textbox").fill(statement);
  await dialog.getByRole("button", { name: "Submit statement" }).click();
  await expect(dialog).toHaveCount(0);
  const panel = main.getByRole("tabpanel", {
    name: messages.app_nav_participate,
  });
  await main
    .getByRole("combobox", { name: messages.polis_filter_title })
    .click();
  await expect(page.getByRole("option", { name: /^My votes/ })).toHaveCount(0);
  await page.getByRole("option", { name: /^My statements/ }).click();
  await expect(panel.getByText(statement, { exact: true })).toBeVisible();
  await expect(
    panel.getByText("Keep the public library open on Sundays."),
  ).toHaveCount(0);
  const time = panel.locator("time");
  await expect(time).toBeVisible();
  const createdAt = await time.getAttribute("datetime");
  if (!createdAt) throw new Error("Missing statement timestamp");
  await expect(
    panel.getByRole("button", { name: messages.common_see_more }),
  ).toHaveCount(0);
  // Revising an existing statement is participation, even if the only
  // outstanding question is optional. Reading the original remains available.
  await reviewSurveyAnswers(page);
  await page
    .getByRole("button", {
      name: messages.participant_survey_manage_withdraw_activity,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.participant_survey_withdraw })
    .click();
  await closeSurveySummary(page);
  await page
    .getByRole("tab", { name: messages.app_nav_participate, exact: true })
    .click();
  await expect(panel.getByText(statement, { exact: true })).toBeVisible();
  await panel
    .getByRole("button", { name: messages.moderation_statement_actions })
    .click();
  await expect(
    page.getByRole("menuitem", { name: messages.participant_statement_report }),
  ).toHaveCount(0);
  await page
    .getByRole("menuitem", { name: messages.authoring_edit_statement })
    .click();
  const edit = page.getByRole("dialog", {
    name: messages.authoring_edit_statement,
  });
  await expect(edit).toHaveCount(0);
  await skipComparisonAgeQuestion({ page });
  const updated =
    "Add a raised crossing by the school. Families walking to the library need a safe place to cross the road. Keep the pavement clear on both sides so that people using wheelchairs or pushing prams can see approaching traffic.";
  await edit.getByRole("textbox").fill(updated);
  await edit
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(edit).toHaveCount(0);
  await expect(panel.getByText(updated, { exact: true })).toBeVisible();
  await expect(time).toHaveAttribute("datetime", createdAt);
  await page.setViewportSize({ width: 320, height: 740 });
  const enlargedText = await page.addStyleTag({
    content: "html { font-size: 200%; }",
  });
  await panel.getByRole("button", { name: messages.common_see_more }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await panel.getByRole("button", { name: messages.common_see_less }).click();
  await enlargedText.evaluate((style) => {
    style.parentNode?.removeChild(style);
  });
  await page.setViewportSize({ width: 1280, height: 600 });
  await panel
    .getByRole("button", { name: messages.moderation_statement_actions })
    .click();
  await page
    .getByRole("menuitem", { name: messages.authoring_delete_statement })
    .press("Enter");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.authoring_delete_statement })
    .click();
  await expect(
    panel.getByText(messages.polis_filter_empty_my_opinions),
  ).toBeVisible();
});

test("viewing My statements preserves an unfinished best–worst set", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openParticipantProject(page);
  await page.getByRole("link", { name: messages.draft_preview_bws }).click();
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  const panel = page.getByRole("tabpanel", {
    name: messages.app_nav_participate,
  });
  const filter = page.getByRole("combobox", {
    name: messages.polis_filter_title,
  });
  const library = "Keep the public library open on Sundays.";
  const most = panel.getByRole("radio", {
    name: `Most: ${library}`,
    exact: true,
  });
  await most.press("Space");
  await filter.click();
  await page.getByRole("option", { name: /^My statements/ }).click();
  await expect(
    panel.getByText(messages.polis_filter_empty_my_opinions),
  ).toBeVisible();
  await filter.click();
  await page
    .getByRole("option", {
      name: messages.comparison_analysis_comparisons,
      exact: true,
    })
    .click();
  await expect(most).toBeChecked();
});

for (const method of ["bws", "pairwise"] as const) {
  test(`finishing ${method} opens the participant’s own ranking`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openParticipantProject(page);
    await page
      .getByRole("link", {
        name: new RegExp(messages[`draft_preview_${method}`]),
      })
      .click();
    await unlockComparisonBallot(page);
    await pauseComparisonClock(page);
    const next = page.getByRole("button", {
      name: messages.authoring_next,
      exact: true,
    });
    const viewRanking = page.getByRole("button", {
      name: messages.participant_comparison_view_my_ranking,
    });
    // Prefer later statements in every comparison; the last one must rank first.
    while (!(await viewRanking.isVisible())) {
      if (method === "bws") {
        await page
          .getByRole("radio", { name: /^Most:/ })
          .last()
          .press("Space");
        await page
          .getByRole("radio", { name: /^Least:/ })
          .first()
          .press("Space");
      } else {
        await page
          .getByRole("radiogroup")
          .getByRole("radio")
          .last()
          .press("Space");
      }
      await next.press("Enter");
    }

    await page
      .getByRole("button", { name: messages.authoring_previous, exact: true })
      .click();
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(
      method === "bws" ? 2 : 1,
    );
    await next.press("Enter");
    await viewRanking.click();
    await expect(
      page.getByRole("tab", {
        name: messages.draft_preview_analysis,
        exact: true,
      }),
    ).toHaveAttribute("aria-selected", "true");
    const personalRanking = page.getByRole("region", {
      name: messages.comparison_analysis_personal,
    });
    await expect(
      page
        .getByRole("navigation", { name: messages.polis_analysis_sections })
        .getByRole("button", { name: messages.comparison_analysis_personal }),
    ).toHaveAttribute("aria-current", "page");
    await expect(personalRanking.getByRole("heading")).toBeFocused();
    await expect(personalRanking.getByRole("listitem").first()).toContainText(
      "Make the riverside footpath accessible to wheelchair users.",
    );
  });
}

test("on mobile a participant can pick Least first in the voting columns and revisit the completed set", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  const previous = page.getByRole("button", {
    name: messages.authoring_previous,
    exact: true,
  });
  const next = page.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  await expect(
    page.getByText(messages.participant_comparison_bws_advance, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(next).toHaveText("");
  await expect(next).toBeDisabled();
  await expect(previous).toBeDisabled();
  const statementHeader = page.getByRole("columnheader", {
    name: messages.authoring_statement,
  });
  const statementWidth = await statementHeader.evaluate(
    (header) => header.clientWidth,
  );
  const table = page.getByRole("table");
  await expect(table.getByRole("radio")).toHaveCount(8);
  await table.scrollIntoViewIfNeeded();
  await expect(table).toBeInViewport({ ratio: 0.99 });
  const tableWidth = await table.evaluate((element) => element.clientWidth);
  expect(statementWidth).toBeGreaterThan(tableWidth * 0.6);
  const least = page.getByRole("radio", { name: /^Least:/ }).nth(1);
  const most = page.getByRole("radio", { name: /^Most:/ }).first();
  for (const [heading, radio] of [
    ["Most", most],
    ["Least", least],
  ] as const) {
    const header = await page
      .getByRole("columnheader", { name: heading })
      .boundingBox();
    const choice = await radio.boundingBox();
    if (!header || !choice) throw new Error(`Missing ${heading} voting column`);
    const center = choice.x + choice.width / 2;
    expect(center).toBeGreaterThan(header.x);
    expect(center).toBeLessThan(header.x + header.width);
  }
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  await least.press("Space");
  await expect(next).toBeDisabled();
  await page.clock.runFor(850);
  await expect(previous).toBeDisabled();
  await most.press("Space");
  await expect(next).toBeEnabled();
  await expect(
    page
      .getByRole("tabpanel", { name: messages.app_nav_participate })
      .getByText(messages.mapping_preview_next_in_second),
  ).toBeHidden();
  await page.clock.runFor(849);
  await expect(previous).toBeDisabled();
  await page.clock.runFor(1);
  await expect(previous).toBeEnabled();
  await expect(
    page.getByRole("group", {
      name: messages.participant_comparison_bws_prompt,
      exact: true,
    }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await previous.click();
  await expect(previous).toBeDisabled();
  await expect(least).toBeChecked();
  await expect(most).toBeChecked();
  await next.press("Enter");
  await expect(previous).toBeEnabled();
  await previous.click();
  await expect(most).toBeChecked();

  // Revising the first round must remove its inferred comparisons before
  // continuing; clearing it requires a new answer.
  await most.click();
  await least.click();
  await expect(page.getByText("0%", { exact: true })).toBeVisible();
  await expect(next).toBeDisabled();
});

test("a short best–worst statement fits in full on a phone with enlarged text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await unlockComparisonBallot(page);
  await page.addStyleTag({ content: "html { font-size: 200%; }" });

  const statement = "Keep the public library open on Sundays.";
  const copy = page
    .getByText(statement, { exact: true })
    .filter({ visible: true });
  await expect(copy).toBeVisible();
  expect(
    await copy.evaluate(
      (element) =>
        element.scrollWidth <= element.clientWidth + 1 &&
        element.scrollHeight <= element.clientHeight + 1,
    ),
  ).toBe(true);
  const row = page.getByRole("row").filter({ has: copy });
  await expect(row.getByText("riverside_team", { exact: true })).toHaveCount(0);
  await expect(row.locator("time, img")).toHaveCount(0);
  await row.getByRole("button", { name: messages.common_view_details }).click();
  const details = page.getByRole("dialog");
  await expect(details.getByText(statement, { exact: true })).toBeVisible();
  await expect(
    details.getByText("riverside_team", { exact: true }),
  ).toBeVisible();
  await expect(details.locator("time")).toBeVisible();
  await details
    .getByRole("button", { name: messages.moderation_statement_actions })
    .click();
  await expect(
    page.getByRole("menuitem", { name: messages.participant_statement_report }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: messages.authoring_edit_statement }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(
    row.getByText(messages.authoring_least, { exact: true }),
  ).toBeVisible();
  await row.getByText(messages.authoring_most, { exact: true }).click();
  await expect(row.getByRole("radio", { name: /^Most:/ })).toBeChecked();
});

test("the comparison reader returns focus to View details when the statement fits after a resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  const row = page.getByRole("row").filter({ hasText: "Run a late bus" });
  const more = row.getByRole("button", { name: messages.common_see_more });
  await more.press("Enter");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page
    .getByRole("dialog", { name: messages.authoring_statement, exact: true })
    .getByRole("button", { name: messages.help_dialog_done })
    .press("Enter");

  await expect(
    row.getByRole("button", { name: messages.common_view_details }),
  ).toBeFocused();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
});

test("leaving a completed best–worst set pauses the turn until the participant selects Next", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  const most = page
    .getByRole("radio", { name: new RegExp(`^${messages.authoring_most}:`) })
    .first();
  const least = page
    .getByRole("radio", { name: new RegExp(`^${messages.authoring_least}:`) })
    .nth(1);
  const next = page.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const previous = page.getByRole("button", {
    name: messages.authoring_previous,
    exact: true,
  });
  await most.press("Space");
  await least.press("Space");
  await expect(next).toBeEnabled();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  await page.clock.runFor(1000);
  await page.getByRole("tab", { name: messages.app_nav_participate }).click();
  await expect(previous).toBeDisabled();
  await expect(most).toBeChecked();
  await expect(least).toBeChecked();
  await next.press("Enter");
  await expect(previous).toBeEnabled();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await previous.press("Enter");
  await expect(most).toBeChecked();
  await expect(least).toBeChecked();
});

test("a participant can advance a completed best–worst set immediately without skipping the next set", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  const next = page.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const previous = page.getByRole("button", {
    name: messages.authoring_previous,
    exact: true,
  });
  await expect(next).toBeDisabled();
  await expect(previous).toBeDisabled();
  const most = page.getByRole("radio", { name: /^Most:/ }).first();
  await most.press("Space");
  await expect(next).toBeDisabled();
  await expect(most).toBeChecked();
  const least = page.getByRole("radio", { name: /^Least:/ }).nth(1);
  await least.click();
  await expect(next).toBeEnabled();
  await page.clock.runFor(400);
  await least.click();
  await expect(least).not.toBeChecked();
  await expect(next).toBeDisabled();
  await page.clock.runFor(1000);
  await expect(previous).toBeDisabled();
  await expect(most).toBeChecked();
  await least.press("Space");
  await next.click();
  await expect(previous).toBeEnabled();
  await expect(next).toBeDisabled();
  await page.clock.runFor(1000);
  await previous.click();
  await expect(previous).toBeDisabled();
  await expect(most).toBeChecked();
  await expect(least).toBeChecked();
});

test("pairwise reveals the author only after opening statement details", async ({
  page,
}) => {
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: messages.draft_preview_pairwise, exact: true })
    .click();
  const ballot = page.getByRole("tabpanel", {
    name: messages.app_nav_participate,
  });
  const details = ballot
    .getByRole("button", { name: messages.common_view_details })
    .first();
  await expect(details).toBeVisible();
  await expect(ballot.getByText("riverside_team", { exact: true })).toHaveCount(
    0,
  );
  await expect(ballot.locator("time, img")).toHaveCount(0);
  await details.click();
  const reader = page.getByRole("dialog");
  await expect(
    reader.getByText("riverside_team", { exact: true }),
  ).toBeVisible();
  await expect(reader.locator("time")).toBeVisible();
  await expect(reader.locator("img")).toBeVisible();
});

test("reading comparison help keeps the selected pair in place", async ({
  page,
}) => {
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  const choice = page.getByRole("radiogroup").getByRole("radio").first();
  const help = page.getByRole("button", {
    name: m.analysis_learn_more_about({
      topic: messages.draft_preview_pairwise,
    }),
    exact: true,
  });
  await choice.press("Space");
  await help.press("Enter");
  await expect(
    page
      .getByRole("dialog")
      .getByText(messages.participant_comparison_pairwise_advance),
  ).toBeVisible();
  await page.clock.runFor(2000);
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
  await expect(choice).toBeChecked();
  await expect(
    page.getByRole("button", {
      name: messages.authoring_previous,
      exact: true,
    }),
  ).toBeDisabled();
});

test("reselecting a pending pairwise choice cancels the turn", async ({
  page,
}) => {
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  const next = page.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const choices = page.getByRole("radiogroup").getByRole("radio");
  await expect(next).toBeDisabled();
  await choices.first().click();
  await expect(choices.first()).toBeChecked();
  await page.clock.runFor(400);
  await choices.first().click();
  await expect(choices.first()).not.toBeChecked();
  await expect(next).toBeDisabled();
  await page.clock.runFor(1000);
  await expect(
    page.getByRole("button", {
      name: messages.authoring_previous,
      exact: true,
    }),
  ).toBeDisabled();
  await choices.first().press("Space");
  await expect(choices.first()).toBeChecked();
  await choices.first().press("ArrowRight");
  await expect(choices.last()).toBeFocused();
  await expect(choices.last()).toBeChecked();
  await choices.last().press("Space");
  await expect(choices.last()).not.toBeChecked();
  await expect(next).toBeDisabled();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(choices.last()).toBeChecked();
});

for (const method of ["bws", "pairwise"] as const) {
  test(`switching a pending ${method} vote starts a full new countdown`, async ({
    page,
  }) => {
    await openParticipantProject(page);
    await page
      .getByRole("link", {
        name: new RegExp(messages[`draft_preview_${method}`]),
      })
      .click();
    await unlockComparisonBallot(page);
    await pauseComparisonClock(page);
    const choices =
      method === "pairwise"
        ? page.getByRole("radiogroup").getByRole("radio")
        : page.getByRole("radio", { name: /^Most:/ });
    const previous = page.getByRole("button", {
      name: messages.authoring_previous,
      exact: true,
    });
    if (method === "bws")
      await page
        .getByRole("radio", { name: /^Least:/ })
        .last()
        .click();
    await choices.first().click();
    await page.clock.runFor(800);
    await choices.nth(1).click();
    await expect(choices.first()).not.toBeChecked();
    await expect(choices.nth(1)).toBeChecked();
    await page.clock.runFor(849);
    await expect(previous).toBeDisabled();
    await expect(choices.nth(1)).toBeChecked();
    await page.clock.runFor(1);
    await expect(previous).toBeEnabled();
    await previous.click();
    await expect(choices.nth(1)).toBeChecked();
  });
}

test("pairwise Next requires a choice on each pair and can beat the automatic turn", async ({
  page,
}) => {
  await openParticipantProject(page);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();
  await unlockComparisonBallot(page);
  await pauseComparisonClock(page);
  const next = page.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const choices = page.getByRole("radiogroup").getByRole("radio");
  await expect(next).toBeDisabled();
  await choices.first().press("Space");
  await page.clock.runFor(849);
  await next.dblclick();
  await page.clock.runFor(1);
  await expect(next).toBeDisabled();
  await expect(choices.first()).not.toBeChecked();
  await choices.last().press("Space");
  await expect(next).toBeEnabled();
  await page.clock.runFor(850);
  await expect(next).toBeDisabled();
  await expect(choices.last()).not.toBeChecked();
});

test("withdrawing a survey cannot commit a pending pairwise choice through Next", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const projectUrl = await openParticipantProject(page);
  await page.goto(projectUrl.replace("/participate/", "/project/"));
  await page.getByRole("button", { name: messages.survey_add }).click();
  const survey = page.getByRole("dialog");
  await survey
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await survey
    .getByRole("button", { name: messages.project_survey_create })
    .click();
  await expect(survey).toHaveCount(0);

  await page.goto(projectUrl);
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_pairwise) })
    .click();
  const choice = page.getByRole("radiogroup").getByRole("radio").first();
  await choice.press("Space");
  await survey
    .getByRole("button", { name: messages.authoring_next, exact: true })
    .click();
  await skipComparisonAgeQuestion({ page });
  await expect(survey).toHaveCount(0);
  await expect(choice).not.toBeChecked();

  await pauseComparisonClock(page);
  await choice.press("Space");
  await expect(choice).toBeChecked();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  await page.clock.resume();
  await reviewSurveyAnswers(page);
  const withdraw = survey.getByRole("button", {
    name: messages.participant_survey_withdraw,
  });
  await page
    .getByRole("region", {
      name: messages.participant_survey_project_questions,
    })
    .getByRole("button", {
      name: messages.participant_survey_manage_withdraw_project,
    })
    .click();
  await withdraw.click();
  await closeSurveySummary(page);
  await page
    .getByRole("tab", { name: new RegExp(messages.app_nav_participate) })
    .click();
  await page.clock.runFor(1000);
  await expect(survey).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "0%",
  );
  await expect(
    page.getByRole("button", { name: messages.authoring_next, exact: true }),
  ).toBeDisabled();
});

test("voting opens the survey in place and resumes it without recording a vote", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openParticipantProject(page);
  await page.getByRole("link", { name: mappingTitle }).click();
  const survey = page.getByRole("dialog");
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
    .click();
  await expect(
    page.getByRole("group", { name: messages.polis_controls_timeline }),
  ).toBeVisible();
  await expect(survey).toHaveCount(0);
  await page
    .getByRole("tab", {
      name: messages.prioritization_analysis_statements,
      exact: true,
    })
    .click();
  const disagree = page
    .getByRole("radio", { name: messages.authoring_disagree, exact: true })
    .last();
  await disagree.evaluate((button) => {
    button.scrollIntoView({ block: "center", behavior: "instant" });
  });
  const activity = page.getByRole("main", { includeHidden: true });
  const scrollPosition = () => activity.evaluate((pane) => pane.scrollTop);
  const votingPosition = await scrollPosition();
  expect(votingPosition).toBeGreaterThan(0);
  const activityUrl = page.url();
  await disagree.click();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_welcome_title,
  );
  const intro = survey.getByText(messages.participant_survey_welcome_intro);
  await expect(intro).toBeVisible();
  const foot = survey.getByRole("radio", { name: "On foot or by bike" });
  const next = survey.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const second = survey.getByText("2 of 4", { exact: true });
  const readyNotice = page.getByText(
    messages.participant_onboarding_ready_notice,
    { exact: true },
  );
  await foot.click();
  await expect(foot).toBeChecked();
  await expect(page).toHaveURL(activityUrl);
  expect(await scrollPosition()).toBe(votingPosition);
  await next.click();
  await expect(second).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(survey).toHaveCount(0);
  await expect(readyNotice).toHaveCount(0);
  await expect(disagree).toBeFocused();
  expect(await scrollPosition()).toBe(votingPosition);
  await expect(disagree).not.toBeChecked();
  await disagree.press("Space");
  await expect(second).toBeVisible();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_activity_questions,
  );
  await expect(intro).toHaveCount(0);
  await survey.getByRole("button", { name: "Back", exact: true }).click();
  await expect(foot).toBeChecked();
  await next.click();
  await expect(second).toBeVisible();
  for (let step = 2; step <= 4; step++) await next.click();
  await expect(survey).toHaveCount(0);
  await expect(readyNotice).toBeVisible();
  await expect(disagree).not.toBeChecked();
  await disagree.click();
  await expect(disagree).toBeChecked();
});

test("a project survey started in one activity resumes before another activity’s survey", async ({
  page,
}) => {
  const projectUrl = await openParticipantProject(page);
  await page.goto(projectUrl.replace("/participate/", "/project/"));
  await page.getByRole("button", { name: messages.survey_add }).click();
  const editor = page.getByRole("dialog");
  await editor
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await editor
    .getByRole("button", { name: messages.project_survey_location })
    .click();
  await editor
    .getByRole("button", { name: messages.project_survey_create })
    .click();
  await expect(editor).toHaveCount(0);

  await page.goto(projectUrl);
  const survey = page.getByRole("dialog");
  const age = survey.getByRole("radio", { name: "18–24" });
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await expect(survey).toHaveCount(0);
  const most = page.getByRole("radio", { name: /^Most:/ }).first();
  await most.click();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_welcome_title,
  );
  const intro = survey.getByText(messages.participant_survey_welcome_intro);
  await expect(intro).toBeVisible();
  await expect(survey.getByText("*", { exact: true })).toHaveCount(0);
  await expect(
    survey.getByText(messages.project_survey_choose_up_to_one, { exact: true }),
  ).toBeVisible();
  await age.check();
  await survey
    .getByRole("button", {
      name: messages.participant_activity_back,
      exact: true,
    })
    .click();
  await expect(survey).toHaveCount(0);
  await expect(most).toBeFocused();
  await expect(most).not.toBeChecked();
  const projectLink = page.getByRole("banner").getByRole("link", {
    name: new RegExp(messages.project_mock_default_project),
  });
  await projectLink.click();
  await page.getByRole("link", { name: mappingTitle }).click();
  await expect(page).toHaveURL(/\/activity\/[^/]+$/);
  const activityUrl = page.url();
  await page
    .getByRole("button", {
      name: messages.participant_statement_add,
      exact: true,
    })
    .click();
  await expect(age).toBeChecked();
  const next = survey.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  await next.click();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_project_questions,
  );
  await expect(intro).toHaveCount(0);
  await expect(survey.getByText("*", { exact: true })).toBeVisible();
  await expect(
    survey.getByText(messages.project_survey_choose_one, { exact: true }),
  ).toBeVisible();
  await expect(
    survey.getByRole("group", {
      name: new RegExp(RegExp.escape(messages.gathering_format_required)),
    }),
  ).toBeVisible();
  await next.click();
  await expect(survey.getByRole("alert")).toHaveText(
    messages.project_survey_choose_one,
  );
  await expect(survey.getByRole("radio").first()).toBeFocused();
  await survey
    .getByRole("radio", { name: messages.project_survey_nearby })
    .check();
  await next.click();
  await expect(
    survey.getByRole("radio", { name: "On foot or by bike" }),
  ).toBeVisible();
  await expect(survey.getByText("3 of 6", { exact: true })).toBeVisible();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_activity_questions,
  );
  await expect(intro).toHaveCount(0);
  await survey
    .getByRole("button", {
      name: messages.participant_activity_back,
      exact: true,
    })
    .click();
  await expect(
    survey.getByRole("radio", { name: messages.project_survey_nearby }),
  ).toBeChecked();
  await next.click();
  const readyNotice = page.getByText(
    messages.participant_onboarding_ready_notice,
    { exact: true },
  );
  await expect(readyNotice).toHaveCount(0);
  await page.goBack();
  await expect(survey).toHaveCount(0);
  await expect(page).toHaveURL(activityUrl);
  await page.goBack();
  await expect(page).toHaveURL(projectUrl);
  await page.goForward();
  await expect(page).toHaveURL(activityUrl);
  await expect(survey).toHaveCount(0);
  await page.goForward();
  await expect(
    survey.getByRole("radio", { name: "On foot or by bike" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(survey).toHaveCount(0);
  await projectLink.click();
  await expect(page).toHaveURL(projectUrl);
  await expect(survey).toHaveCount(0);
  // The project response stays usable from any activity; the unfinished
  // activity questions belong only to Mapping.
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await reviewSurveyAnswers(page);
  const projectSummary = page.getByRole("region", {
    name: messages.participant_survey_project_questions,
  });
  await projectSummary
    .getByRole("button", {
      name: messages.participant_survey_manage_edit_answer,
    })
    .first()
    .click();
  await expect(age).toBeChecked();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_project_questions,
  );
  await survey.getByRole("radio", { name: "25–34" }).check();
  await survey
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_my_answers,
  );
  await expect(readyNotice).toHaveCount(0);
  await closeSurveySummary(page);
  await projectLink.click();
  await page.getByRole("link", { name: mappingTitle }).click();
  const add = page.getByRole("button", {
    name: messages.participant_statement_add,
    exact: true,
  });
  await add.click();
  await expect(survey.getByText("1 of 4", { exact: true })).toBeVisible();
  await expect(survey).toHaveAccessibleName(
    messages.participant_survey_activity_questions,
  );
  for (let step = 0; step < 4; step++) await next.click();
  await expect(page.getByRole("textbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(survey).toHaveCount(0);
  await reviewSurveyAnswers(page);
  const activitySummary = page.getByRole("region", {
    name: messages.participant_survey_activity_questions,
  });
  const withdrawActivity = activitySummary.getByRole("button", {
    name: messages.participant_survey_manage_withdraw_activity,
  });
  const withdrawProject = projectSummary.getByRole("button", {
    name: messages.participant_survey_manage_withdraw_project,
  });
  await expect(withdrawProject).toBeVisible();
  await withdrawActivity.click();
  const withdraw = survey.getByRole("button", {
    name: messages.participant_survey_withdraw,
  });
  await expect(survey).toHaveAccessibleDescription(
    messages.participant_survey_withdraw_activity_help,
  );
  await survey
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await withdrawActivity.click();
  await withdraw.click();
  await expect(withdrawActivity).toHaveCount(0);
  await expect(
    projectSummary.getByText("25–34", { exact: true }),
  ).toBeVisible();
  await closeSurveySummary(page);
  await projectLink.click();
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_qv) })
    .click();
  await expect(
    page.getByRole("tab", {
      name: messages.draft_preview_analysis,
      selected: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.polis_analysis_survey, exact: true })
    .click();
  await page
    .getByRole("button", {
      name: messages.participant_survey_review,
      exact: true,
    })
    .click();
  await expect(
    projectSummary.getByRole("button", {
      name: messages.participant_survey_manage_edit_answer,
    }),
  ).toHaveCount(0);
  await withdrawProject.click();
  await expect(survey).toHaveAccessibleDescription(
    messages.participant_survey_withdraw_project_help,
  );
  await withdraw.click();
  await expect(withdrawProject).toHaveCount(0);
  await closeSurveySummary(page);
  await projectLink.click();
  await page
    .getByRole("link", { name: new RegExp(messages.draft_preview_bws) })
    .click();
  await most.click();
  await expect(age).toBeVisible();
  await expect(survey.getByRole("radio", { checked: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(survey).toHaveCount(0);
});
