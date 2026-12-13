import { expect, test } from "@playwright/test";
import { z } from "zod";

import type { PostApiV1ConversationManagementSurveyGetResponse } from "../src/lib/api/generated/types.gen.js";
import messages from "../messages/en.json" with { type: "json" };
import {
  expectBearerToken,
  mockManagedProject,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const conversationSlugId = "qvParks";
const projectManagementSlugId = "mEiwYH9VbYEe31_jj56vvA";
const version = "a".repeat(64);
const original = "Where do you live?";
const correction = "What area do you live in?";
const concurrent = "Which area do you call home?";
const latest = "Which district do you live in?";

test("published QV reviews Settings together and confirms a lost save only by receipt", async ({
  page,
}) => {
  // Keep unrelated workspace requests off the network; an actual 404 on
  // project navigation would revoke this synthetic manager's access.
  await page.route("**/api/v1/**", (route) => route.abort());
  const legacySaves: string[] = [];
  await page.route(
    "**/management/{survey,participation-mode}/save",
    (route) => {
      legacySaves.push(route.request().url());
      return route.abort();
    },
  );
  await provisionSignedInDevice(page);
  await mockManagedProject({ page, projectManagementSlugId });
  await page.route("**/conversation/management/resolve", (route) =>
    route.fulfill({ json: { method: "qv", projectManagementSlugId } }),
  );
  await page.route("**/conversation/management/qv/setup", (route) =>
    route.fulfill({
      json: {
        conversationSlugId,
        projectManagementSlugId,
        sourceVersion: "e6a558a1-656f-4352-bcff-7d37e9d68002",
        conversationTitle: "Park improvements",
        allowOpposition: true,
        isClosed: false,
        itemSet: { revision: 1, editing: { allowed: true }, items: [] },
        surveyConfig: null,
      },
    }),
  );
  let isIndexed = true;
  await page.route("**/management/participation-mode/get", (route) =>
    route.fulfill({
      json: {
        defaults: {
          directoryVisibility: "listed",
          language: {
            additionalLanguageCodes: [],
            dynamicTranslationEnabled: false,
          },
          emailUpdatesEnabled: false,
          hasContactEmail: false,
          canConfigureEmailUpdates: true,
        },
        preferences: {
          language: { languageSettingsSource: "project_inherited" },
          conversationEmailUpdateEnabledOverride: null,
          isIndexed,
        },
        choice: { participationModeSettingsSource: "project_inherited" },
        effectiveParticipationMode: "guest",
        projectParticipationMode: "guest",
        isLocked: false,
      },
    }),
  );

  const writes: string[] = [];
  const checks: string[] = [];
  let current = { questionText: original, version };
  let receiptAvailable = false;
  await page.route("**/management/activity/save", async (route) => {
    const request = route.request();
    expectBearerToken(request);
    const body: unknown = request.postDataJSON();
    expect(body).toMatchObject({
      conversationSlugId,
      method: "qv",
      participation: {
        choice: { participationModeSettingsSource: "project_inherited" },
        preferences: { changes: { isIndexed: false } },
      },
      survey: {
        expectedSurveyConfig: {
          questions: [{ questionSlugId: "area", questionText: concurrent }],
        },
        surveyConfig: {
          questions: [{ questionSlugId: "area", questionText: correction }],
        },
      },
    });
    writes.push(z.object({ saveId: z.uuid() }).parse(body).saveId);
    // The latest definition matches, but the writer's receipt isn't visible yet.
    current = { questionText: correction, version: "b".repeat(64) };
    isIndexed = false;
    await route.abort("connectionreset");
  });
  await page.route("**/management/activity/outcome", async (route) => {
    const request = route.request();
    expectBearerToken(request);
    const { saveId } = z
      .strictObject({
        conversationSlugId: z.literal(conversationSlugId),
        saveId: z.uuid(),
      })
      .parse(request.postDataJSON());
    checks.push(saveId);
    await route.fulfill({
      json: { saved: receiptAvailable && saveId === writes[0] },
    });
  });
  await page.route("**/management/survey/get", async (route) => {
    const request = route.request();
    expectBearerToken(request);
    expect(request.postDataJSON()).toEqual({ conversationSlugId });
    await route.fulfill({
      json: {
        projectManagementSlugId,
        access: "edit",
        version: current.version,
        confirmed: false,
        affectsVotes: true,
        semanticVersions: { area: 3 },
        surveyConfig: {
          questions: [
            {
              questionSlugId: "area",
              questionText: current.questionText,
              questionType: "choice",
              isRequired: true,
              displayOrder: 0,
              choiceDisplay: "list",
              constraints: {
                type: "choice",
                minSelections: 1,
                maxSelections: 1,
              },
              isPublicAggregateSuppressionEnabled: true,
              options: [
                { optionSlugId: "north", optionText: "North", displayOrder: 0 },
                { optionSlugId: "south", optionText: "South", displayOrder: 1 },
              ],
            },
          ],
        },
      } satisfies PostApiV1ConversationManagementSurveyGetResponse,
    });
  });

  const setupPath = `/manage/conversation/${conversationSlugId}`;
  await page.goto(`${setupPath}/analysis?surveyQuestion=area&surveyVersion=3`);
  const survey = page.getByRole("region", {
    name: messages.activity_survey_title,
  });
  const edit = survey.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  const prompt = page.getByRole("textbox", { name: "Question 1" });
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  const done = settings.getByRole("button", {
    name: messages.authoring_done,
    exact: true,
  });
  const openSettings = page.getByRole("link", {
    name: messages.conversation_settings_title,
  });
  const discovery = settings.getByRole("switch", {
    name: messages.conversation_settings_discovery,
  });
  await expect(prompt).toHaveValue(original);
  await prompt.fill(correction);
  await page
    .getByRole("dialog", { name: messages.activity_survey_title })
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await discovery.click();
  await settings
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await done.click();
  await expect(page).toHaveURL(setupPath);
  await expect(openSettings).toBeFocused();
  // Only Done returning from the survey link stays inside this edit visit.
  const discard = page.getByRole("dialog", {
    name: messages.editor_discard_title,
  });
  for (const name of [
    messages.draft_preview_analysis,
    messages.project_draft_back_to_project,
  ]) {
    await page.getByRole("link", { name, exact: true }).click();
    await discard
      .getByRole("button", { name: messages.editor_keep_editing })
      .click();
    await expect(page).toHaveURL(setupPath);
  }
  await openSettings.click();
  await expect(discovery).not.toBeChecked();
  await edit.click();
  await expect(prompt).toHaveValue(correction);
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(openSettings).toBeFocused();
  expect(writes).toHaveLength(0);
  const save = page.getByRole("button", {
    name: messages.project_survey_outer_save,
    exact: true,
  });
  await save.click();
  const review = page.getByRole("dialog", {
    name: messages.activity_edit_review_title,
  });
  await expect(review).toContainText(correction);
  current = { questionText: concurrent, version: "d".repeat(64) };
  await review
    .getByRole("button", {
      name: `${messages.published_activity_review_undo} · ${messages.project_create_authentication}`,
    })
    .click();
  const conflict = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  await expect(conflict).toContainText(concurrent);
  const apply = conflict.getByRole("button", {
    name: messages.editor_conflict_apply,
  });
  await expect(apply).toBeDisabled();
  await conflict
    .getByText(messages.editor_conflict_mine, { exact: true })
    .click();
  await apply.click();
  await expect(review).toContainText(correction);
  await expect(review).toContainText(messages.conversation_settings_discovery);
  await expect(review).not.toContainText(
    messages.project_create_authentication,
  );
  expect(writes).toHaveLength(0);
  await review
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await expect(
    review.getByText(messages.published_comparison_save_unconfirmed),
  ).toBeVisible();
  await expect(
    review.getByRole("button", {
      name: messages.published_activity_review_undo,
    }),
  ).toHaveCount(0);
  expect(checks).toEqual(writes);

  // Another edit has superseded this one by the time the receipt arrives.
  current = { questionText: latest, version: "c".repeat(64) };
  receiptAvailable = true;
  await review.getByRole("button", { name: messages.org_check_again }).click();
  await expect(review).toBeHidden();
  await expect(save).toBeHidden();
  await openSettings.click();
  await edit.click();
  await expect(prompt).toHaveValue(latest);
  expect(legacySaves).toEqual([]);
  expect(writes).toHaveLength(1);
  expect(checks).toEqual([writes[0], writes[0]]);
});
