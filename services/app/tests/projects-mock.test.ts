import {
  expect,
  type Locator,
  type Page,
  type Request,
  test,
} from "@playwright/test";
import { z } from "zod";

import * as m from "#lib/paraglide/messages.js";

import type { ParticipationMode } from "../../shared/src/participationMode.js";
import type { createdProjectConversationSchema } from "../src/lib/api/agora/conversation-setup.js";
import { sampleGatheringSetup } from "../src/lib/api/agora/mock/sample-gathering-activity.js";
import type { ConversationEditorSettings } from "../src/lib/logic/agora/conversation-settings.js";
import messages from "../messages/en.json" with { type: "json" };
import fa from "../messages/fa.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import { signInAsJamie } from "./scenarios/preview-sign-in.js";

const storageKey = "agora:mock-projects:v3";

test("Duplicate opens an independent localized draft from a facilitator activity card", async ({
  page,
}) => {
  await page.goto("/fr/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: fr.project_mock_default_project })
    .click();
  const title = fr.draft_preview_qv;
  const sourceCard = main
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  const sourceHref = await sourceCard
    .getByRole("link")
    .first()
    .getAttribute("href");
  const actionLabel = m.project_conversation_actions_title(
    { title },
    { locale: "fr" },
  );
  const trigger = sourceCard.getByRole("button", { name: actionLabel });
  const menu = page.getByRole("dialog", { name: actionLabel });
  const duplicate = menu.getByRole("button", {
    name: fr.project_workspace_activity_duplicate,
  });
  await expect(trigger).toBeVisible();
  await expect(duplicate).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.press("Enter");
  await expect(menu).toBeInViewport({ ratio: 1 });
  const anchor = await trigger.boundingBox();
  const popup = await menu.boundingBox();
  const badge = await sourceCard
    .getByText(fr.conversation_status_closed, { exact: true })
    .boundingBox();
  if (!anchor || !popup || !badge)
    throw new Error("Missing card action menu, trigger or status");
  expect(
    Math.abs(anchor.y + anchor.height / 2 - (badge.y + badge.height / 2)),
  ).toBeLessThan(1);
  expect(Math.min(anchor.width, anchor.height)).toBeGreaterThanOrEqual(44);
  expect(popup.width).toBeLessThan(390);
  expect(
    Math.abs(popup.x + popup.width - (anchor.x + anchor.width)),
  ).toBeLessThan(16);
  expect(
    Math.min(
      Math.abs(popup.y - (anchor.y + anchor.height)),
      Math.abs(popup.y + popup.height - anchor.y),
    ),
  ).toBeLessThan(16);
  await duplicate.press("Enter");
  const copiedTitle = `${title} (copie)`;
  await expect(
    main.getByRole("heading", { name: copiedTitle, exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/fr\/project\/[^/]+\/draft\/[^/]+$/);
  await expect(
    main.getByRole("button", { name: fr.project_workspace_activity_duplicate }),
  ).toHaveCount(0);
  expect(new URL(page.url()).pathname).not.toBe(sourceHref);
  await page.goBack();
  await page.reload();
  await expect(
    main.getByRole("heading", { name: copiedTitle, exact: true }),
  ).toBeVisible();
  await expect(
    sourceCard.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  const draftLabel = m.project_conversation_actions_title(
    { title: copiedTitle },
    { locale: "fr" },
  );
  const draftTrigger = page.getByRole("button", { name: draftLabel });
  await draftTrigger.click();
  const draftMenu = page.getByRole("dialog", { name: draftLabel });
  await expect(draftMenu.getByRole("link")).toHaveCount(0);
  await expect(
    draftMenu.getByRole("button", {
      name: fr.project_workspace_activity_duplicate,
    }),
  ).toBeEnabled();
  await draftMenu
    .getByRole("button", { name: fr.activity_preview_title })
    .click();
  const preview = page.getByRole("dialog", { name: fr.activity_preview_title });
  await expect(
    preview
      .frameLocator("iframe")
      .getByRole("heading", { name: copiedTitle, exact: true }),
  ).toBeVisible();
  await preview.getByRole("button", { name: fr.activity_preview_exit }).click();
  await expect(draftTrigger).toBeFocused();
});

test("project card confirms status changes and only copies independently usable participant links", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  const title = messages.draft_preview_pairwise;
  const label = m.project_conversation_actions_title(
    { title },
    { locale: "en" },
  );
  const trigger = page.getByRole("button", { name: label });
  const menu = page.getByRole("dialog", { name: label });
  const card = page.getByRole("article").filter({ has: trigger });
  const copy = menu.getByRole("button", {
    name: messages.project_conversation_actions_copy,
  });
  await trigger.press("Enter");
  await copy.click();
  await expect(trigger).toBeFocused();
  const href = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(href).hash).toBe("");
  const participant = await context.newPage();
  await participant.goto(href);
  await expect(
    participant.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await participant.close();
  await trigger.click();
  const close = menu.getByRole("button", {
    name: `${messages.project_conversation_actions_close}…`,
  });
  const confirmation = page.getByRole("dialog", {
    name: messages.project_conversation_actions_close,
    exact: true,
  });
  await close.click();
  await confirmation
    .getByRole("button", { name: messages.project_create_cancel })
    .press("Enter");
  await expect(trigger).toBeFocused();
  await expect(
    card.getByText(messages.conversation_status_open, { exact: true }),
  ).toBeVisible();
  await trigger.click();
  await close.click();
  await confirmation
    .getByRole("button", {
      name: messages.project_conversation_actions_close,
      exact: true,
    })
    .click();
  await expect(
    card.getByText(messages.conversation_status_closed, { exact: true }),
  ).toBeVisible();
  await page.reload();
  await trigger.click();
  await expect(copy).toBeDisabled();
  const popup = page.waitForEvent("popup");
  await menu
    .getByRole("link", { name: messages.project_conversation_actions_view })
    .click();
  const live = await popup;
  await expect(
    live.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(
    live
      .getByText(messages.conversation_status_closed, { exact: true })
      .first(),
  ).toBeVisible();
  await live.close();
  await menu
    .getByRole("button", {
      name: `${messages.project_conversation_actions_reopen}…`,
    })
    .click();
  await page
    .getByRole("dialog", {
      name: messages.project_conversation_actions_reopen,
      exact: true,
    })
    .getByRole("button", {
      name: messages.project_conversation_actions_reopen,
      exact: true,
    })
    .click();
  await expect(
    card.getByText(messages.conversation_status_open, { exact: true }),
  ).toBeVisible();
});

function discardPrompt(page: Page) {
  return page
    .getByRole("dialog", { name: messages.editor_discard_title })
    .or(settingsLeavePrompt(page));
}

function settingsLeavePrompt(page: Page) {
  return page.getByRole("dialog", {
    name: messages.conversation_edit_leave_title,
  });
}

async function confirmActivityEdit(page: Page, locale: "en" | "fr" = "en") {
  const labels = locale === "fr" ? fr : messages;
  await page
    .getByRole("dialog", {
      name: labels.activity_edit_review_title,
      exact: true,
    })
    .getByRole("button", {
      name: labels.conversation_settings_save,
      exact: true,
    })
    .click();
}

async function confirmLinkedSelection(page: Page) {
  await page
    .getByRole("dialog", { name: messages.linked_picker_choose })
    .getByRole("button", { name: messages.linked_picker_apply })
    .click();
}

async function confirmDiscard(page: Page) {
  await discardPrompt(page)
    .getByRole("button", { name: messages.editor_discard_changes, exact: true })
    .click();
}

async function seedMappingDraft({
  page,
  statementCount = 0,
  projectMode = "guest",
  editorSettings,
}: {
  page: Page;
  statementCount?: number;
  projectMode?: ParticipationMode;
  editorSettings?: ConversationEditorSettings;
}) {
  const project = { ...savedProject(0), authentication: projectMode };
  const draft = {
    id: "00000000-0000-4000-a000-000000000000",
    conversationType: "polis",
    projectSlug: project.projectSlug,
    createdAt: project.createdAt,
    editorSettings,
    ...(statementCount > 0 && {
      authoringContent: {
        statements: Array.from({ length: statementCount }, (_, index) => ({
          id: String(index),
          content: `Statement ${String(index + 1)}`,
        })),
        format: [],
        responses: [],
      },
    }),
  };
  await page.addInitScript(
    ({ key, project, draft }) => {
      if (window !== window.top) return;
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project], drafts: [draft] }),
      );
    },
    { key: storageKey, project, draft },
  );
  return `/project/${project.projectSlug}/draft/${draft.id}`;
}

async function openMappingPreview({
  page,
  projectMode,
  editorSettings,
}: {
  page: Page;
  projectMode: ParticipationMode;
  editorSettings: ConversationEditorSettings;
}) {
  const path = await seedMappingDraft({
    page,
    projectMode,
    editorSettings,
    statementCount: 2,
  });
  await page.goto(path);
  const launch = page.getByRole("button", {
    name: messages.activity_preview_title,
    exact: true,
  });
  await launch.click();
  const outer = page.getByRole("dialog", {
    name: messages.activity_preview_title,
  });
  const participant = outer.frameLocator("iframe");
  return {
    outer,
    launch,
    participant,
    agree: participant
      .getByRole("radio", { name: messages.authoring_agree, exact: true })
      .first(),
    verification: participant.getByRole("dialog", {
      name: messages.participant_verification_title,
    }),
    add: participant.getByRole("button", {
      name: messages.participant_statement_add,
    }),
  };
}

test("a failed preview script can be retried without leaving the editor", async ({
  page,
}) => {
  const path = await seedMappingDraft({ page, statementCount: 1 });
  await page.goto(path);
  let interrupted = false;
  await page.route("**/*.js", async (route) => {
    const request = route.request();
    if (
      !interrupted &&
      request.resourceType() === "script" &&
      request.frame().parentFrame()
    ) {
      interrupted = true;
      await route.abort("failed");
    } else await route.continue();
  });
  await page
    .getByRole("button", { name: messages.activity_preview_title, exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: messages.activity_preview_title,
  });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: messages.auth_retry }).click();
  await expect(
    dialog.frameLocator("iframe").getByRole("tab", {
      name: messages.prioritization_analysis_statements,
      selected: true,
    }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: messages.activity_preview_exit })
    .click();
  expect(new URL(page.url()).pathname).toBe(path);
});

for (const { projectMode, override } of [
  {
    projectMode: "email_verification",
    override: "strong_verification",
  },
  {
    projectMode: "guest",
    override: "account_required",
  },
  { projectMode: "strong_verification", override: "guest" },
] as const) {
  test(`preview participation uses the ${override} activity override for a ${projectMode} project`, async ({
    page,
  }) => {
    const { participant, agree, verification, add } = await openMappingPreview({
      page,
      projectMode,
      editorSettings: {
        title: "Access settings",
        description: "",
        participation: {
          kind: "polis",
          display: "deck",
          allowNewOpinions: false,
        },
        settings: { authentication: override },
      },
    });
    await expect(participant.getByRole("radiogroup")).toHaveCount(1);
    await expect(add).toHaveCount(0);
    await agree.click();
    if (override === "guest") {
      await expect(agree).toBeChecked();
      await expect(verification).toHaveCount(0);
      return;
    }
    await expect(verification).toBeVisible();
    if (override === "strong_verification") {
      await expect(
        verification.getByRole("textbox", { name: messages.auth_phone }),
      ).toBeFocused();
      return;
    }
    for (const method of ["email", "phone"] as const) {
      await expect(
        verification.getByRole("button", {
          name: messages[`participant_verification_${method}`],
        }),
      ).toBeVisible();
    }
  });
}

test("preview participation uses inherited email verification before consent and the required survey", async ({
  page,
}) => {
  const { participant, agree, verification, add, outer, launch } =
    await openMappingPreview({
      page,
      projectMode: "email_verification",
      editorSettings: {
        title: "Access settings",
        description: "",
        participation: {
          kind: "polis",
          display: "feed",
          allowNewOpinions: true,
        },
        settings: {
          emailUpdates: "ask",
          activitySurvey: {
            questions: [
              {
                id: crypto.randomUUID(),
                prompt: "How do you travel?",
                required: true,
                multiple: false,
                minSelections: 1,
                isPublicAggregateSuppressionEnabled: true,
                options: ["Walking", "Cycling"].map((label) => ({
                  id: crypto.randomUUID(),
                  label,
                })),
              },
            ],
          },
        },
      },
    });
  await expect(participant.getByRole("radiogroup")).toHaveCount(2);
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/v1/")) apiRequests.push(pathname);
  });
  await agree.click();
  await expect(
    verification.getByRole("button", {
      name: messages.participant_verification_phone,
    }),
  ).toHaveCount(0);
  const email = verification.getByRole("textbox", {
    name: messages.auth_email,
  });
  await expect(email).toBeFocused();
  await email.fill("practice@example.com");
  await verification
    .getByRole("button", { name: messages.authoring_next, exact: true })
    .click();
  await verification
    .getByRole("textbox", { name: messages.auth_code_label })
    .fill("007204");
  await verification
    .getByRole("button", { name: messages.auth_confirm })
    .click();
  const consent = participant.getByRole("dialog", {
    name: messages.participant_email_updates_title,
  });
  await expect(consent).toHaveAccessibleDescription(
    new RegExp(messages.participant_email_conversation),
  );
  await consent
    .getByRole("button", {
      name: messages.participant_email_updates_decline,
    })
    .click();
  const question = participant.getByRole("dialog");
  await question.getByRole("radio", { name: "Walking" }).check();
  await question.getByRole("button", { name: messages.authoring_next }).click();
  await expect(question).toBeHidden();
  await expect(agree).not.toBeChecked();
  await agree.click();
  await expect(agree).toBeChecked();
  await add.click();
  const composer = participant.getByRole("dialog", {
    name: messages.participant_statement_add,
  });
  await composer.getByRole("textbox").fill("A verified participant statement");
  await composer
    .getByRole("button", { name: messages.participant_statement_submit })
    .click();
  const card = participant
    .getByRole("article")
    .filter({ hasText: "A verified participant statement" });
  await expect(
    card.getByText("preview_participant", { exact: true }),
  ).toBeVisible();
  await expect(card.locator("time")).toHaveAttribute(
    "datetime",
    /^\d{4}-\d{2}-\d{2}T/,
  );
  await outer
    .getByRole("button", { name: messages.activity_preview_exit })
    .click();
  await launch.click();
  await agree.click();
  await expect(verification).toBeVisible();
  expect(apiRequests).toEqual([]);
});

test("the translated Setup tab fits its label on mobile and desktop", async ({
  page,
}) => {
  const path = await seedMappingDraft({ page });
  await page.goto(`/fr${path}`);
  const setup = page.getByRole("tab", { name: fr.draft_preview_setup });
  await expect(setup).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(setup).toBeInViewport({ ratio: 1 });
    const fits = await setup.evaluate((tab) => {
      const range = document.createRange();
      range.selectNodeContents(tab);
      const text = range.getBoundingClientRect();
      const button = tab.getBoundingClientRect();
      return (
        text.height <= parseFloat(getComputedStyle(tab).lineHeight) &&
        text.left >= button.left &&
        text.right <= button.right
      );
    });
    expect(fits, `Configuration at ${String(width)}px`).toBe(true);
  }
});

test("reorder stages whole-row drags and keyboard moves until saved, then restores the order on reload", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  const reorder = page.getByRole("button", {
    name: messages.project_order_button,
    exact: true,
  });
  await reorder.click();
  const dialog = page.getByRole("dialog", {
    name: messages.project_order_title,
  });
  const rows = dialog.getByRole("listitem");
  const titles = rows.locator("strong");
  const original = await titles.allTextContents();
  expect(original.length).toBeGreaterThan(2);
  // Drag the title, deliberately outside the six-dot move button.
  await titles.first().dragTo(titles.nth(1));
  await expect(titles.first()).toHaveText(original[1]);
  await dialog
    .getByRole("button", { name: messages.project_create_cancel, exact: true })
    .click();
  await confirmDiscard(page);
  await expect(reorder).toBeFocused();
  await reorder.click();
  await expect(titles.first()).toHaveText(original[0]);
  const movedRow = rows.filter({
    has: page.getByText(original[0], { exact: true }),
  });
  const handle = movedRow.getByRole("button");
  await handle.press("ArrowDown");
  await expect(titles.nth(1)).toHaveText(original[0]);
  await expect(handle).toBeFocused();
  const position = movedRow.getByRole("spinbutton");
  await position.press("ArrowUp");
  await expect(titles.nth(2)).toHaveText(original[0]);
  await expect(position).toBeFocused();
  await position.fill("2");
  await position.press("Enter");
  await expect(position).toBeFocused();
  await position.fill("0");
  await position.press("Enter");
  await expect(position).toHaveValue("2");
  await expect(titles.nth(1)).toHaveText(original[0]);
  const expected = await titles.allTextContents();
  await dialog
    .getByRole("button", { name: messages.project_order_save, exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText(messages.project_order_saved, { exact: true }),
  ).toBeVisible();
  await page.reload();
  await reorder.click();
  await expect(titles).toHaveText(expected);
});

test("reorder identifies linked activities with matching titles after a move", async ({
  page,
}) => {
  const title = "What would make our neighbourhood greener?";
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  const projectUrl = page.url();
  await page
    .getByRole("button", {
      name: messages.project_detail_new_conversation,
      exact: true,
    })
    .click();
  const chooser = page.getByRole("dialog");
  await chooser
    .getByRole("combobox", { name: messages.linked_conversation_project_label })
    .click();
  await page
    .getByRole("option", { name: new RegExp(title.slice(0, -1)) })
    .click();
  await chooser.getByText("Mapping", { exact: true }).click();
  await chooser
    .getByRole("button", { name: messages.project_workspace_activity_create })
    .click();
  const responses = chooser.getByRole("checkbox");
  await expect(responses.first()).toBeChecked();
  const count = await responses.count();
  await responses.first().uncheck();
  await chooser
    .getByRole("button", { name: messages.linked_mapping_generate })
    .click();
  await expect(page).toHaveURL(/\/draft\/[^/?]+$/);
  await expect(
    page.getByRole("button", {
      name: new RegExp(`^${messages.linked_statement_origin}:`),
    }),
  ).toHaveCount(count - 1);
  await page.goto(projectUrl);
  await page
    .getByRole("button", { name: messages.project_order_button })
    .click();

  const rows = page
    .getByRole("dialog")
    .getByRole("listitem")
    .filter({
      has: page.getByRole("spinbutton", {
        name: m.project_order_position({ title }),
      }),
    });
  const gathering = rows.filter({
    has: page.getByText("Gathering", { exact: true }),
  });
  const mapping = rows.filter({
    has: page.getByText("Mapping", { exact: true }),
  });
  const mappingPosition = await mapping.getByRole("spinbutton").inputValue();
  const gatheringPosition = Number(
    await gathering.getByRole("spinbutton").inputValue(),
  );
  await expect(gathering.getByRole("button")).toHaveAccessibleDescription(
    new RegExp(`Before .*#${mappingPosition}.*Mapping`),
  );
  await gathering.getByRole("button").press("ArrowUp");
  await expect(mapping.getByRole("spinbutton")).toHaveAccessibleDescription(
    new RegExp(`After .*#${String(gatheringPosition - 1)}.*Gathering`),
  );
});

test("closed result inputs use the activity settings save and discard flow", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("article")
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_qv })
    .click();
  const dialog = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  const select = dialog.getByRole("combobox", {
    name: messages.result_inputs_title,
  });
  const openSettings = async () => {
    await page
      .getByRole("button", {
        name: messages.conversation_settings_title,
        exact: true,
      })
      .click();
    await dialog
      .getByRole("button", {
        name: messages.draft_preview_analysis,
        exact: true,
      })
      .click();
  };
  await openSettings();
  await expect(select).toHaveText(messages.result_inputs_closing);
  await expect(select).toHaveAccessibleDescription(
    messages.result_inputs_closed_help,
  );
  await select.click();
  await page
    .getByRole("option", { name: new RegExp(messages.result_inputs_live) })
    .click();
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await confirmDiscard(page);
  await expect(dialog).toBeHidden();
  await openSettings();
  await expect(select).toHaveText(messages.result_inputs_closing);
  await select.click();
  await page
    .getByRole("option", { name: new RegExp(messages.result_inputs_live) })
    .click();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save_activity })
    .click();
  await confirmActivityEdit(page);
  await expect(dialog).toBeHidden();
  await page.reload();
  await openSettings();
  await expect(select).toHaveText(messages.result_inputs_live);
});

test("Mapping shows checkpoint counts across report sections and downloads a native export sample", async ({
  page,
}) => {
  const title = "Where do we agree on a greener neighbourhood?";
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("article")
    .getByRole("link")
    .filter({ hasText: title })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  const analysis = page.getByRole("tabpanel", {
    name: messages.draft_preview_analysis,
  });
  const timeline = analysis.getByRole("group", {
    name: messages.polis_controls_timeline,
  });
  const summary = analysis.getByText(
    "312 participants · 2,449 votes · 9 statements",
    {
      exact: true,
    },
  );
  await expect(summary).toBeVisible();
  // Screen-reader-only totals also pass toBeVisible() but leave sighted readers with a dash.
  expect((await summary.boundingBox())?.width ?? 0).toBeGreaterThan(100);
  await expect(
    analysis.getByRole("heading", { name: messages.authoring_responses }),
  ).toHaveCount(0);
  const opening = timeline.getByRole("button", { name: /^Opening/ });
  await opening.click();
  const compactSurvey = analysis.getByRole("region", {
    name: messages.polis_analysis_survey_results,
  });
  await expect(compactSurvey.getByRole("article")).toHaveCount(3);
  await expect(compactSurvey.locator("[data-survey-fade]")).toBeVisible();
  await expect(
    compactSurvey.getByRole("group", {
      name: messages.polis_analysis_survey_map,
    }),
  ).toHaveCount(0);
  await compactSurvey
    .getByRole("button", {
      name: m.polis_analysis_view_section({
        section: messages.polis_analysis_survey,
      }),
    })
    .click();
  await expect(compactSurvey.getByRole("article")).toHaveCount(4);
  await expect(compactSurvey.locator("[data-survey-fade]")).toHaveCount(0);
  await expect(
    compactSurvey.getByRole("heading", {
      name: messages.polis_analysis_all_groups,
    }),
  ).toBeVisible();
  await expect(opening).toHaveAttribute("aria-current", "step");
  await analysis
    .getByRole("navigation", { name: messages.polis_analysis_sections })
    .getByRole("button", { name: messages.polis_analysis_groups, exact: true })
    .click();
  await expect(opening).toHaveAttribute("aria-current", "step");
  await expect(analysis.getByText(/^28 participants ·/)).toBeVisible();
  const exportAction = analysis.getByRole("button", {
    name: messages.conversation_export_title,
  });
  await exportAction.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await expect(dialog.getByRole("radio", { name: /\.xlsx/ })).toBeChecked();
  await dialog.getByRole("radio", { name: /Parquet/ }).click();
  await dialog
    .getByRole("button", { name: messages.conversation_export_request })
    .click();
  const download = dialog.getByRole("link");
  await expect(download).toHaveCount(1, { timeout: 10000 });
  await expect(download).toHaveAttribute("download", "activity-data.zip");
  const ready = page.waitForEvent("download");
  await download.click();
  expect((await ready).suggestedFilename()).toBe("activity-data.zip");
  await dialog
    .getByRole("button", { name: messages.conversation_export_back })
    .click();
  await expect(
    dialog.getByRole("button", { name: messages.conversation_export_request }),
  ).toBeDisabled();
  const previous = dialog.getByRole("button", {
    name: new RegExp(messages.conversation_export_completed),
  });
  await previous.click();
  await expect(dialog.getByRole("link")).toHaveAttribute(
    "download",
    "activity-data.zip",
  );
  await dialog
    .getByRole("button", { name: messages.conversation_export_back })
    .click();
  await expect(previous).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(exportAction).toBeFocused();
});

test("Survey opens with the group caption beside the map and skips it on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await main
    .getByRole("link")
    .filter({ hasText: "Where do we agree on a greener neighbourhood?" })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  await main
    .getByRole("navigation", { name: messages.polis_analysis_sections })
    .getByRole("button", { name: messages.polis_analysis_survey, exact: true })
    .click();

  const survey = main.getByRole("region", {
    name: messages.polis_analysis_survey_results,
  });
  const groupName = "Access champions";
  const title = survey.getByRole("heading", { name: groupName, exact: true });
  const description = survey.getByText(/^For this group, the library crossing/);
  const answers = survey.getByRole("article").first();
  await expect(title).toBeVisible();
  await expect(description).toBeVisible();
  await expect(answers).toContainText(groupName);
  const map = survey.getByRole("group", {
    name: messages.polis_analysis_survey_map,
  });
  const mapBox = await map.boundingBox();
  const captionBox = await description.boundingBox();
  if (!mapBox || !captionBox) throw new Error("Missing survey map or caption");
  expect(captionBox.x).toBeGreaterThanOrEqual(mapBox.x + mapBox.width);
  await expect(
    survey.getByRole("button", { name: /^Statement analysis:/ }),
  ).toHaveCount(0);

  const selectedGroup = map.getByRole("button", { name: /^Access champions,/ });
  await selectedGroup.click();
  await expect(
    survey.getByRole("heading", { name: messages.polis_analysis_all_groups }),
  ).toBeVisible();
  await expect(
    survey.getByText(messages.polis_analysis_survey_all_description),
  ).toBeVisible();
  await expect(answers).toContainText(messages.polis_analysis_all_groups);
  await selectedGroup.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(description).toBeHidden();
  await expect(title).toBeHidden();
  await expect(answers).toBeVisible();
  await expect(answers).toContainText(groupName);
});

test("the linked source chooser fits its Mapping title and icons inside the button", async ({
  page,
}) => {
  const title = "Where do we agree on a greener neighbourhood?";
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  const mappingCard = page
    .getByRole("article")
    .filter({ has: page.getByRole("link").filter({ hasText: title }) });
  await expect(
    mappingCard.getByRole("button", {
      name: messages.linked_conversation_project_create_prioritizing,
    }),
  ).toHaveCount(0);
  await mappingCard.getByRole("link").filter({ hasText: title }).click();
  await page.getByRole("tab", { name: messages.draft_preview_setup }).click();
  await page
    .getByRole("tabpanel", { name: messages.draft_preview_setup })
    .getByRole("button", {
      name: messages.linked_conversation_project_create_prioritizing,
    })
    .click();
  const chooser = page.getByRole("button", {
    name: `${messages.linked_picker_change}: ${title}`,
  });
  await confirmLinkedSelection(page);
  await expect(chooser).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const fits = await chooser.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(button);
      return [...range.getClientRects()].every(
        (rect) => rect.left >= bounds.left && rect.right <= bounds.right,
      );
    });
    expect(fits, `Linked source at ${String(width)}px`).toBe(true);
  }
  await chooser.click();
  const picker = page.getByRole("dialog", {
    name: messages.linked_picker_choose,
  });
  const field = picker.getByRole("combobox", {
    name: messages.linked_picker_title,
  });
  await expect(field).toHaveValue(title);
  if ((await field.getAttribute("aria-expanded")) === "true")
    await field.press("Escape");
  await expect(
    picker.getByRole("img", {
      name: messages.project_detail_polis,
      exact: true,
    }),
  ).toBeVisible();
});

test("Mapping's deck keeps all three full vote labels in one keyboard-accessible row", async ({
  page,
}) => {
  const path = await seedMappingDraft({ page });
  for (const view of [
    { width: 320, locale: "fa", messages: fa, rtl: true, tabbed: true },
    { width: 375, locale: "fr", messages: fr, rtl: false, tabbed: true },
    { width: 960, locale: "fr", messages: fr, rtl: false, tabbed: false },
  ]) {
    await page.setViewportSize({ width: view.width, height: 568 });
    await page.goto(`/${view.locale}${path}`);
    await page
      .getByRole("button", {
        name: view.messages.project_workspace_help_choose,
      })
      .click();
    const guide = page.getByRole("dialog");
    const feed = guide.getByRole("region", {
      name: view.messages.draft_preview_feed,
    });
    const deck = guide.getByRole("region", {
      name: view.messages.draft_preview_deck,
    });
    if (view.tabbed) {
      const listTab = guide.getByRole("tab", {
        name: view.messages.draft_preview_feed,
      });
      const deckTab = guide.getByRole("tab", {
        name: view.messages.draft_preview_deck,
      });
      await expect(listTab).toHaveAttribute("aria-selected", "true");
      await expect(feed).toBeVisible();
      await expect(deck).toBeHidden();
      await listTab.focus();
      await listTab.press(view.rtl ? "ArrowLeft" : "ArrowRight");
      await expect(deckTab).toBeFocused();
      await deckTab.press("Enter");
      await expect(deckTab).toHaveAttribute("aria-selected", "true");
      await expect(feed).toBeHidden();
      expect(
        await guide.evaluate(
          (dialog) => dialog.scrollWidth <= dialog.clientWidth,
        ),
      ).toBe(true);
    } else {
      await expect(guide.getByRole("tablist")).toBeHidden();
      await expect(feed).toBeVisible();
    }
    const choices = deck.getByRole("article").getByRole("radio");
    await expect(choices).toHaveText([
      view.messages.authoring_disagree,
      view.messages.authoring_unsure,
      view.messages.authoring_agree,
    ]);
    const boxes = await choices.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return {
          x,
          y,
          width,
          height,
          fits:
            button.scrollWidth <= button.clientWidth + 1 &&
            button.scrollHeight <= button.clientHeight + 1,
        };
      }),
    );
    for (const [i, box] of boxes.entries()) {
      expect(box.y).toBe(boxes[0].y);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.fits).toBe(true);
      if (i > 0)
        expect(view.rtl ? box.x < boxes[i - 1].x : box.x > boxes[i - 1].x).toBe(
          true,
        );
    }
    await choices.first().click();
    await choices.first().press(view.rtl ? "ArrowLeft" : "ArrowRight");
    await expect(choices.nth(1)).toBeFocused();
    await expect(choices.nth(1)).toBeChecked();
    await expect(
      guide.getByRole("button", { name: view.messages.help_dialog_done }),
    ).toBeInViewport({ ratio: 1 });
  }
});

test("Mapping help keeps example votes and deck position across tabs and layout changes", async ({
  page,
}) => {
  const path = await seedMappingDraft({ page });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(path);
  await page
    .getByRole("button", { name: messages.project_workspace_help_choose })
    .click();
  const guide = page.getByRole("dialog");
  const feed = guide.getByRole("region", { name: messages.draft_preview_feed });
  const deck = guide.getByRole("region", { name: messages.draft_preview_deck });
  const firstVote = feed
    .getByRole("radio", { name: messages.authoring_agree, exact: true })
    .first();
  await firstVote.check();
  await feed.getByRole("radiogroup").last().scrollIntoViewIfNeeded();
  await guide.getByRole("tab", { name: messages.draft_preview_deck }).click();
  await expect(
    deck.getByRole("heading", { name: messages.draft_preview_deck }),
  ).toBeInViewport({ ratio: 1 });
  await deck.getByRole("button", { name: messages.authoring_next }).click();
  const secondStatement = deck.getByRole("radiogroup", {
    name: messages.mapping_demo_transit,
  });
  await expect(secondStatement).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(guide.getByRole("tablist")).toBeHidden();
  await expect(firstVote).toBeChecked();
  await expect(secondStatement).toBeVisible();

  await page.setViewportSize({ width: 375, height: 667 });
  await expect(
    guide.getByRole("tab", { name: messages.draft_preview_deck }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(secondStatement).toBeVisible();
  await guide.getByRole("tab", { name: messages.draft_preview_feed }).click();
  await expect(firstVote).toBeChecked();
});

test("a Mapping deck advances once per response, restores focus, and ends without wrapping", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const path = await seedMappingDraft({ page });
  await page.goto(path);
  const trigger = page.getByRole("button", {
    name: messages.project_workspace_help_choose,
  });
  await trigger.press("Enter");
  const guide = page.getByRole("dialog", {
    name: messages.draft_preview_display,
  });
  const deck = guide.getByRole("region", { name: messages.draft_preview_deck });
  const list = guide.getByRole("region", { name: messages.draft_preview_feed });
  const agree = deck.getByRole("radio", {
    name: messages.authoring_agree,
    exact: true,
  });
  const previous = deck.getByRole("button", {
    name: messages.authoring_previous,
  });
  const next = deck.getByRole("button", { name: messages.authoring_next });
  const position = deck.locator('[aria-live="polite"]');
  await expect(list.getByRole("radiogroup")).toHaveCount(3);
  const saved = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  await list
    .getByRole("radio", { name: messages.authoring_agree, exact: true })
    .first()
    .press("Space");
  await agree.press("Space");
  await expect(agree).toBeChecked();
  await expect(position).toContainText(messages.mapping_preview_next_in_second);
  await page.clock.runFor(650);
  await agree.press("ArrowLeft");
  await expect(
    deck.getByRole("radio", { name: messages.authoring_unsure }),
  ).toBeChecked();
  await page.clock.runFor(400);
  await expect(position).toContainText(
    m.mapping_preview_position({ current: 1, total: 3 }),
  );
  await page.clock.runFor(600);
  await expect(position).toHaveText(
    m.mapping_preview_position({ current: 2, total: 3 }),
  );
  await expect(
    deck.getByRole("group", { name: messages.mapping_demo_transit }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    deck.getByRole("radio", { name: messages.authoring_disagree, exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Space");
  await previous.press("Enter");
  await page.clock.runFor(1500);
  await expect(position).toHaveText(
    m.mapping_preview_position({ current: 1, total: 3 }),
  );
  await expect(
    deck.getByRole("radio", { name: messages.authoring_unsure }),
  ).toBeChecked();
  await next.press("Enter");
  await agree.press("Space");
  await page.clock.runFor(1000);
  await expect(position).toHaveText(
    m.mapping_preview_position({ current: 3, total: 3 }),
  );
  await agree.press("Space");
  await page.clock.runFor(1000);
  await expect(
    deck.getByRole("heading", { name: messages.mapping_preview_complete }),
  ).toBeVisible();
  await expect(deck.getByText(messages.mapping_preview_thanks)).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(previous).toBeFocused();
  await expect(deck.getByRole("radiogroup")).toHaveCount(0);
  await expect(list.getByRole("radiogroup")).toHaveCount(3);
  await expect(
    list
      .getByRole("radio", { name: messages.authoring_agree, exact: true })
      .first(),
  ).toBeChecked();
  await previous.press("Enter");
  await expect(agree).toBeChecked();
  await deck
    .getByRole("radio", { name: messages.authoring_unsure })
    .press("Space");
  await page.keyboard.press("Escape");
  await trigger.press("Enter");
  await page.clock.runFor(1500);
  await expect(position).toHaveText(
    m.mapping_preview_position({ current: 1, total: 3 }),
  );
  await expect(guide.getByRole("radio", { checked: true })).toHaveCount(0);
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(saved);
});

test("reopening a draft during publication keeps the submitted setup; a failed save preserves the pending display edit", async ({
  page,
}) => {
  const path = await seedMappingDraft({ page });
  await page.goto("/project/project-0");
  await page
    .getByRole("article")
    .filter({ hasText: messages.project_detail_polis })
    .getByRole("link", { name: messages.project_workspace_activity_untitled })
    .click();
  const deck = page.getByRole("radio", { name: messages.draft_preview_deck });
  const feed = page.getByRole("radio", { name: messages.draft_preview_feed });
  await deck.check();
  await page
    .getByRole("button", {
      name: messages.authoring_add_statement,
      exact: true,
    })
    .click();
  const editor = page.getByRole("dialog", {
    name: messages.authoring_add_statement,
  });
  await editor
    .getByRole("textbox", { name: messages.authoring_statement })
    .fill("Safer junctions");
  await editor.getByRole("button", { name: messages.authoring_done }).click();
  const seed = page.getByRole("button", {
    name: "Safer junctions",
    exact: true,
  });
  await expect(seed).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.authoring_create })
    .click();
  const submit = page
    .getByRole("dialog")
    .getByRole("button", { name: messages.authoring_create });
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:05Z"));
  await submit.press("Enter");
  await expect(submit).toBeDisabled();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Project 0", exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(deck).toBeChecked();
  await page.clock.resume();
  await expect(
    page
      .getByRole("banner")
      .getByRole("button", { name: messages.project_detail_share }),
  ).toBeVisible();
  await expect(deck).toBeChecked();
  await expect(seed).toBeVisible();

  await page.evaluate((key) => {
    sessionStorage.setItem(key, "{");
  }, storageKey);
  await feed.check();
  await page
    .getByRole("banner")
    .getByRole("button", {
      name: messages.conversation_settings_save,
    })
    .click();
  await confirmActivityEdit(page);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(feed).toBeChecked();
  await page
    .getByRole("banner")
    .getByRole("button", {
      name: messages.editor_discard_changes,
    })
    .click();
  await confirmDiscard(page);
  await expect(deck).toBeChecked();
});

function selectedCardAppearance(radio: Locator) {
  return radio.evaluate((input) => {
    const label = input.closest("label");
    if (!label) throw new Error("The radio must be inside its card label");
    const card = getComputedStyle(label);
    const indicator = getComputedStyle(input);
    return {
      surface: card.backgroundColor,
      border: card.borderColor,
      shadow: card.boxShadow,
      accent: indicator.accentColor,
      indicatorWidth: indicator.width,
      indicatorHeight: indicator.height,
    };
  });
}

async function openProjectCreation(page: Page) {
  await page.goto("/projects");
  await signInAsJamie(page);
  await page
    .getByRole("main")
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .click();
  return page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
}

async function openSettingsForNewProject({
  page,
  name,
}: {
  page: Page;
  name: string;
}) {
  const creation = await openProjectCreation(page);
  await creation
    .getByLabel(messages.project_create_name, { exact: true })
    .fill(name);
  await creation
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\//);
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  return page.getByRole("dialog", {
    name: messages.project_detail_settings,
    exact: true,
  });
}

test("a facilitator can create and reopen a saved activity draft", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const creation = await openProjectCreation(page);
  await creation
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Draft workspace");
  await creation
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  await expect(
    page.getByText(messages.project_detail_first_conversation, { exact: true }),
  ).toBeVisible();

  await page
    .getByRole("button", {
      name: messages.project_detail_new_conversation,
      exact: true,
    })
    .click();
  const picker = page.getByRole("dialog", {
    name: messages.project_detail_new_conversation,
    exact: true,
  });
  const createDraft = picker.getByRole("button", {
    name: messages.project_workspace_activity_create,
    exact: true,
  });
  await expect(createDraft).toBeDisabled();
  const gathering = picker.getByRole("radio", {
    name: messages.project_detail_gathering,
    exact: true,
  });
  const mapping = picker.getByRole("radio", {
    name: messages.project_detail_polis,
    exact: true,
  });
  await picker
    .getByText(messages.project_detail_gathering, { exact: true })
    .click();
  await expect(gathering).toBeChecked();
  await gathering.press("ArrowRight");
  await expect(mapping).toBeChecked();
  await expect(mapping).toBeFocused();
  await expect(gathering).not.toBeChecked();
  const pickerAppearance = await selectedCardAppearance(mapping);
  await page.keyboard.press("Escape");
  await discardPrompt(page)
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(mapping).toBeChecked();
  await createDraft.click();
  await expect(page).toHaveURL(/\/project\/[^/]+\/draft\/[^/]+$/);
  const draftUrl = page.url();
  const header = page.getByRole("banner");
  await expect(
    header.getByRole("link", { name: messages.email_update_create }),
  ).toHaveCount(0);
  const back = header.getByRole("link", {
    name: `${messages.project_draft_back_to_project} Draft workspace`,
    exact: true,
  });
  const icon = header.getByRole("img", {
    name: messages.project_detail_polis,
    exact: true,
  });
  const name = header.getByText(messages.project_workspace_activity_untitled, {
    exact: true,
  });
  const projectLabel = header.getByText("Draft workspace", { exact: true });
  const main = page.getByRole("main");
  await expect(projectLabel).toBeInViewport();
  await expect(name).toBeHidden();
  await main.evaluate((pane) => {
    pane.scrollTo(0, pane.scrollHeight);
  });
  await expect(icon).toBeVisible();
  await expect(name).toBeVisible();
  const desktop = await Promise.all([
    back.boundingBox(),
    icon.boundingBox(),
    name.boundingBox(),
  ]);
  const [backBox, iconBox, nameBox] = desktop;
  expect(
    backBox &&
      iconBox &&
      nameBox &&
      backBox.x + backBox.width <= iconBox.x &&
      iconBox.x + iconBox.width <= nameBox.x,
  ).toBe(true);
  await expect(page.getByRole("tablist")).not.toContainText(
    messages.project_workspace_activity_untitled,
  );
  await main.evaluate((pane) => {
    pane.scrollTo(0, 0);
  });
  await expect(projectLabel).toBeInViewport();
  await page.getByText(messages.draft_preview_deck, { exact: true }).click();
  const deck = page.getByRole("radio", { name: messages.draft_preview_deck });
  await expect(deck).toBeChecked();
  await expect
    .poll(() => selectedCardAppearance(deck))
    .toEqual(pickerAppearance);
  await expect(
    header.getByRole("button", { name: messages.conversation_settings_save }),
  ).toBeHidden();
  await expect(
    header.getByRole("button", { name: messages.editor_discard_changes }),
  ).toBeHidden();
  await page.reload();
  await expect(deck).toBeChecked();
  const beforePreview = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  await page.getByRole("tab", { name: messages.opinion_feed_title }).click();
  const demo = page.getByRole("region", {
    name: messages.authoring_moderation_example,
    exact: true,
  });
  await expect(demo.getByText(messages.demo_crossings)).toBeVisible();
  await demo.getByRole("radio", { name: messages.moderation_history }).click();
  await demo.getByRole("button", { name: messages.moderation_undo }).click();
  await page
    .getByRole("dialog", { name: messages.moderation_undo_confirm_title })
    .getByRole("button", { name: messages.moderation_undo, exact: true })
    .click();
  await expect(demo.getByText(messages.demo_buses)).toHaveCount(0);
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  await expect(
    page.getByText(messages.draft_preview_analysis_unavailable),
  ).toBeVisible();
  await page.getByRole("tab", { name: messages.opinion_feed_title }).click();
  await expect(demo.getByText(messages.demo_buses)).toBeVisible();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(beforePreview);
  await back.click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  await expect(
    page.getByText(messages.project_workspace_activity_draft, { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: messages.project_workspace_activity_untitled })
    .click();
  await expect(page).toHaveURL(draftUrl);
  await expect(deck).toBeChecked();
  await page.getByRole("tab", { name: messages.opinion_feed_title }).click();
  await demo.getByRole("radio", { name: messages.moderation_history }).click();
  await expect(demo.getByText(messages.demo_buses)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("tab", { name: messages.draft_preview_setup }),
  ).toHaveAttribute("aria-selected", "true");
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/fa${new URL(draftUrl).pathname}`);
  const localizedBack = header.getByRole("link", {
    name: `${fa.project_draft_back_to_project} Draft workspace`,
    exact: true,
  });
  const localizedIcon = header.getByRole("img", {
    name: fa.project_detail_polis,
    exact: true,
  });
  const localizedName = header.getByText(
    fa.project_workspace_activity_untitled,
    { exact: true },
  );
  await expect(localizedBack).toBeVisible();
  await expect(projectLabel).toBeInViewport();
  await main.evaluate((pane) => {
    pane.scrollTo(0, pane.scrollHeight);
  });
  await expect(localizedIcon).toBeInViewport({ ratio: 1 });
  await expect(localizedName).toBeInViewport({ ratio: 1 });
  await expect(
    header.getByRole("button", {
      name: fa.project_workspace_activity_untitled,
    }),
  ).toHaveCount(0);
  // The passive title shares its hit area with the banner's scroll-to-top button.
  await localizedName.click({ force: true });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    header.getByRole("button", { name: fa.authoring_create }),
  ).toHaveText(fa.authoring_create_short, { useInnerText: true });
  await expect(page.getByRole("tablist")).not.toContainText(
    fa.project_workspace_activity_untitled,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await localizedBack.click();
  await expect(page).toHaveURL(/\/fa\/project\/[^/]+$/);
});

test("activity settings apply only to the open draft, and cancel restores the opener without leaking edits", async ({
  page,
}) => {
  const project = savedProject(0);
  await page.addInitScript(
    ({ key, project }) => {
      if (!sessionStorage.getItem(key))
        sessionStorage.setItem(
          key,
          JSON.stringify({
            version: 3,
            projects: [project],
            drafts: ["polis", "gathering", "prioritizing"].map(
              (conversationType, index) => ({
                projectSlug: project.projectSlug,
                id: `00000000-0000-4000-a000-00000000000${String(index)}`,
                conversationType,
                createdAt: project.createdAt,
              }),
            ),
          }),
        );
    },
    { key: storageKey, project },
  );
  await page.goto(
    "/project/project-0/draft/00000000-0000-4000-a000-000000000000",
  );
  const header = page.getByRole("banner");
  const settings = header.getByRole("button", {
    name: messages.conversation_settings_title,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  const name = dialog.getByRole("textbox", {
    name: messages.conversation_settings_name,
  });
  const description = dialog.getByRole("textbox", {
    name: messages.conversation_settings_description,
  });
  await expect(settings).toBeVisible();
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  const summaryName = page.getByRole("button", {
    name: messages.conversation_settings_edit_name,
    exact: true,
  });
  await summaryName.press("Enter");
  await expect(name).toBeFocused();
  await name.fill("Discard this");
  await dialog
    .getByRole("button", { name: messages.project_create_cancel, exact: true })
    .click();
  const cancelPrompt = page.getByRole("dialog", {
    name: messages.editor_discard_title,
  });
  await expect(cancelPrompt).toBeVisible();
  await expect(
    cancelPrompt.getByRole("button", {
      name: messages.conversation_settings_save,
    }),
  ).toHaveCount(0);
  await cancelPrompt
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(summaryName).toBeFocused();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(before);
  const summaryDescription = page.getByRole("button", {
    name: messages.conversation_settings_add_description,
  });
  await summaryDescription.click();
  await expect(description).toBeFocused();
  await expect(name).toHaveValue(messages.project_workspace_activity_untitled);
  await name.fill("  River crossing  ");
  await description.fill("Tell us which route needs attention.");
  await dialog
    .getByRole("switch", {
      name: messages.conversation_settings_allow_opinions,
    })
    .click();
  await dialog
    .getByRole("combobox", { name: messages.draft_preview_display })
    .click();
  await page.getByRole("option", { name: messages.draft_preview_deck }).click();
  const projectDefaults = dialog.getByRole("button", {
    name: messages.conversation_settings_defaults,
    exact: true,
  });
  await projectDefaults.click();
  const authentication = dialog.getByRole("combobox", {
    name: messages.project_create_authentication,
  });
  await expect(authentication).toBeInViewport();
  await expect(projectDefaults).toHaveAttribute("aria-current", "location");
  const participationHelp = dialog
    .locator("section")
    .filter({
      has: page.getByRole("heading", {
        name: messages.conversation_settings_defaults,
        exact: true,
      }),
    })
    .getByRole("button", {
      name: messages.project_workspace_help_choose,
      exact: true,
    });
  await participationHelp.click();
  const guide = page.getByRole("dialog", {
    name: messages.project_workspace_help_choose,
    exact: true,
  });
  await expect(guide).toHaveAccessibleDescription(
    messages.participation_mode_help_description,
  );
  await expect(
    guide.getByText(messages.project_workspace_email_help),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(participationHelp).toBeFocused();
  await expect(authentication).toContainText(
    m.conversation_settings_inherit_value({
      value: messages.project_create_guest,
    }),
  );
  // Choosing the same value explicitly must still detach it from the project.
  await authentication.click();
  await page
    .getByRole("option", { name: messages.project_create_guest, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await settingsLeavePrompt(page)
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await confirmActivityEdit(page);
  await expect(
    header.getByRole("button", { name: "River crossing" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "River crossing" }),
  ).toBeVisible();
  const bodyText = page.getByText("Tell us which route needs attention.", {
    exact: true,
  });
  await expect(bodyText).toBeVisible();
  const editDescription = page.getByRole("button", {
    name: messages.conversation_settings_edit_description,
    exact: true,
  });
  await expect(editDescription).toBeFocused();
  // Wait for the closing dialog to release the pointer, then click the displayed
  // words. The overlay, not the text node itself, must receive the real click.
  await editDescription.click({ trial: true });
  await bodyText.click({ force: true });
  await expect(description).toBeFocused();
  await expect(description).toHaveValue("Tell us which route needs attention.");
  await page.keyboard.press("Escape");
  await expect(editDescription).toBeFocused();
  await expect(
    page.getByRole("radio", { name: messages.draft_preview_deck }),
  ).toBeChecked();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  await settings.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("River crossing");
  await expect(
    dialog.getByRole("switch", {
      name: messages.conversation_settings_allow_opinions,
    }),
  ).not.toBeChecked();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_defaults })
    .click();
  await expect(authentication).toHaveText(messages.project_create_guest);
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await settings.click();
  await expect(name).toBeFocused();
  await name.fill("   ");
  const longDescription = "a".repeat(5001);
  await description.fill(longDescription);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect(description).not.toHaveAttribute("aria-invalid", "true");
  await dialog
    .getByRole("button", {
      name: messages.conversation_settings_save_activity,
    })
    .click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(
    messages.conversation_settings_name_required,
  );
  await expect(description).toHaveAccessibleDescription(
    m.conversation_settings_description_too_long({ limit: "5,000" }),
  );
  await name.fill("Corrected name");
  await page.keyboard.press("Escape");
  await settingsLeavePrompt(page)
    .getByRole("button", {
      name: messages.conversation_settings_save,
    })
    .click();
  await expect(description).toBeFocused();
  await expect(description).toHaveValue(longDescription);
  await expect(name).toHaveValue("Corrected name");
  await page.keyboard.press("Escape");
  await settingsLeavePrompt(page)
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await page.reload();
  await page.setViewportSize({ width: 390, height: 640 });
  const switchActivity = header.getByRole("button", {
    name: m.project_workspace_switch_activity({ title: "River crossing" }),
  });
  await switchActivity.press("Enter");
  await page
    .getByText(messages.project_detail_gathering, { exact: true })
    .click();
  await expect(page).toHaveURL(
    /\/draft\/00000000-0000-4000-a000-000000000001$/,
  );
  await settings.click();
  await expect(description).toHaveValue("");
  await expect(
    dialog.getByRole("switch", {
      name: messages.conversation_settings_allow_responses,
    }),
  ).toBeVisible();
  await dialog
    .getByRole("combobox", { name: messages.conversation_settings_visibility })
    .click();
  await page
    .getByRole("option", { name: messages.conversation_settings_facilitators })
    .click();
  await name.fill("Gathering settings only");
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save_activity })
    .click();
  await confirmActivityEdit(page);
  await settings.click();
  await expect(
    dialog.getByRole("combobox", {
      name: messages.conversation_settings_visibility,
    }),
  ).toContainText(messages.conversation_settings_facilitators);
  await page.keyboard.press("Escape");
  await header
    .getByRole("link", { name: messages.project_draft_back_to_project })
    .click();
  await page
    .getByRole("article")
    .filter({ hasText: messages.project_detail_prioritization })
    .getByRole("link", { name: messages.project_workspace_activity_untitled })
    .click();
  await settings.click();
  await expect(name).toHaveValue(messages.project_workspace_activity_untitled);
  await dialog
    .getByRole("combobox", { name: messages.draft_preview_method })
    .click();
  await page
    .getByRole("option", { name: messages.draft_preview_pairwise })
    .click();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save_activity })
    .click();
  await confirmActivityEdit(page);
  await expect(
    page.getByRole("radio", { name: messages.draft_preview_pairwise }),
  ).toBeChecked();
});

test("a long activity list stays bounded and finds words beyond the visible title", async ({
  page,
}) => {
  const project = savedProject(0);
  const commonTitle =
    "Neighbourhood proposals for safer streets and shared public spaces";
  const otherProject = savedProject(1);
  const conversations = [
    ...Array.from({ length: 30 }, (_, index) => ({
      projectSlug: project.projectSlug,
      title: `${commonTitle}: ${index === 29 ? "Café" : String(index)}`,
    })),
    { projectSlug: otherProject.projectSlug, title: "Café in another project" },
  ].map(({ projectSlug, title }, index) => ({
    id: `00000000-0000-4000-a000-${String(index).padStart(12, "0")}`,
    projectSlug,
    createdAt: project.createdAt,
    status: "open",
    revision: 0,
    setup: {
      title,
      conversationType: "polis",
      description: "",
      display: "feed",
      allowNewOpinions: true,
      seedOpinions: [],
    },
  }));
  await page.addInitScript(
    ({ key, projects, conversations }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects, conversations }),
      );
    },
    {
      key: storageKey,
      projects: [project, otherProject],
      conversations,
    },
  );
  const base = `/project/${project.projectSlug}/draft/`;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${base}00000000-0000-4000-a000-000000000000`);
  const trigger = page.getByRole("button", {
    name: m.project_workspace_switch_activity({ title: `${commonTitle}: 0` }),
  });
  await trigger.click();
  const picker = page.getByRole("dialog", {
    name: messages.project_create_conversations,
  });
  const search = picker.getByRole("searchbox");
  await expect(search).toBeInViewport({ ratio: 1 });
  const bounds = await picker.boundingBox();
  if (bounds === null) throw new Error("Missing activity picker");
  expect(bounds.height).toBeLessThanOrEqual(568 / 2);
  expect(bounds.width).toBeLessThan(320);
  const target = picker.getByRole("link", { name: /Café/ });
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect(search).toBeInViewport({ ratio: 1 });
  await search.fill("does not match");
  await expect(page.getByText(messages.selector_no_results)).toBeVisible();
  await search.fill("cafe");
  await expect(picker.getByRole("link")).toHaveCount(1);
  await expect(target).toBeVisible();
  await page.setViewportSize({ width: 640, height: 240 });
  await search.press("ArrowDown");
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await target.press("Enter");
  await expect(page).toHaveURL(`${base}00000000-0000-4000-a000-000000000029`);
  await page
    .getByRole("button", {
      name: m.project_workspace_switch_activity({
        title: `${commonTitle}: Café`,
      }),
    })
    .click();
  await expect(search).toHaveValue("");
});

test("activity cards stay available and open drafts without flashing the updated list", async ({
  page,
}) => {
  const project = savedProject(0);
  await page.addInitScript(
    ({ key, project }) => {
      if (!sessionStorage.getItem(key))
        sessionStorage.setItem(
          key,
          JSON.stringify({ version: 3, projects: [project] }),
        );
    },
    { key: storageKey, project },
  );
  await page.goto(`/project/${project.projectSlug}`);
  const activities = page.getByRole("region", {
    name: messages.project_create_conversations,
    exact: true,
  });
  const handoff = await activities.evaluateHandle((section) => {
    const heading = section.querySelector("h2");
    const initialTitle = heading?.textContent;
    let listUpdatedBeforeLeaving = false;
    const observer = new MutationObserver(() => {
      if (section.isConnected && heading?.textContent !== initialTitle) {
        listUpdatedBeforeLeaving = true;
      }
    });
    observer.observe(section, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return {
      finish() {
        observer.disconnect();
        return listUpdatedBeforeLeaving;
      },
    };
  });

  await page
    .getByRole("button", { name: messages.project_detail_prioritization })
    .click();
  await expect(
    page.getByRole("dialog", {
      name: messages.project_detail_new_conversation,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/\/project\/[^/]+\/draft\/[^/]+$/);
  await expect(
    page.getByRole("heading", { name: messages.draft_preview_method }),
  ).toBeVisible();
  await page
    .getByText(messages.draft_preview_pairwise, { exact: true })
    .click();
  await expect(
    page.getByRole("radio", { name: messages.draft_preview_pairwise }),
  ).toBeChecked();
  await page.getByRole("tab", { name: messages.opinion_feed_title }).click();
  await expect(
    page.getByRole("heading", {
      name: messages.prioritization_submissions_off,
    }),
  ).toBeVisible();
  expect(await handoff.evaluate((probe) => probe.finish())).toBe(false);

  await page
    .getByRole("link", {
      name: messages.project_draft_back_to_project,
    })
    .click();
  await expect(
    page.getByRole("heading", {
      name: m.project_workspace_activity_count({ count: 1 }),
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: messages.project_detail_gathering })
    .click();
  const editFormat = page.getByRole("button", {
    name: messages.gathering_format_edit,
  });
  await editFormat.click();
  const dialog = page.getByRole("dialog", {
    name: messages.gathering_format_edit,
  });
  await dialog
    .getByRole("button", { name: messages.gathering_format_add })
    .click();
  const thirdField = dialog.getByRole("region", {
    name: m.gathering_format_field({ number: 3 }),
  });
  await thirdField
    .getByRole("textbox", { name: messages.gathering_format_label })
    .fill("Local question");
  await thirdField.getByRole("spinbutton").fill("1777");
  await dialog
    .getByRole("button", { name: messages.gathering_format_save })
    .click();
  const summaryField = page
    .getByRole("listitem")
    .filter({ hasText: "Local question" });
  await expect(summaryField).toContainText("1.8K");
  await expect(summaryField).toContainText("1,777");
  await editFormat.click();
  await expect(thirdField.getByRole("spinbutton")).toHaveValue("1777");
  await page.keyboard.press("Escape");
  await page.reload();
  await editFormat.click();
  await expect(
    thirdField.getByRole("textbox", { name: messages.gathering_format_label }),
  ).toHaveValue("Local question");
  await expect(thirdField.getByRole("spinbutton")).toHaveValue("1777");
  await dialog
    .getByRole("button", { name: messages.workspace_dialog_close })
    .click();
  await page
    .getByRole("link", {
      name: messages.project_draft_back_to_project,
    })
    .click();
  await expect(
    page.getByRole("heading", {
      name: m.project_workspace_activity_count({ count: 2 }),
    }),
  ).toBeVisible();
  await page.goto("/projects");
  const card = page.getByRole("article").filter({
    has: page.getByRole("link", { name: project.projectTitle, exact: true }),
  });
  await expect(card.locator("footer")).toContainText("2");
});

async function openNewPrioritizingSetup(page: Page) {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("button", {
      name: messages.project_detail_prioritization,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/draft\//);
}

test("the prioritizing guide lets facilitators try all three ballots and resets on close", async ({
  page,
}) => {
  await openNewPrioritizingSetup(page);
  const trigger = page.getByRole("button", {
    name: messages.project_workspace_help_choose,
  });
  await trigger.click();
  const guide = page.getByRole("dialog");
  const pairwiseRow = guide.getByRole("button", {
    name: messages.draft_preview_pairwise,
  });
  const bestWorstRow = guide.getByRole("button", {
    name: messages.draft_preview_bws,
  });
  const quadraticRow = guide.getByRole("button", {
    name: messages.draft_preview_qv,
  });
  const back = guide.getByRole("button", { name: messages.authoring_methods });
  const pairwise = guide.getByRole("region", {
    name: messages.draft_preview_pairwise,
  });
  const bestWorst = guide.getByRole("table", {
    name: messages.participant_comparison_bws_prompt,
  });
  const most = bestWorst.getByRole("radio", {
    name: m.authoring_most_choice({ text: messages.demo_buses }),
  });
  const least = bestWorst.getByRole("radio", {
    name: m.authoring_least_choice({ text: messages.demo_buses }),
  });
  const ballot = guide.getByRole("region", { name: messages.draft_preview_qv });
  const increase = ballot.getByRole("button", {
    name: m.participant_qv_more({ item: messages.demo_trees }),
  });

  await expect(guide).toHaveAccessibleName(
    messages.authoring_methods_explained,
  );
  await pairwiseRow.press("Enter");
  await expect(
    pairwise.getByRole("heading", {
      name: messages.participant_comparison_pairwise_prompt,
      exact: true,
    }),
  ).toBeVisible();
  await pairwise.getByRole("radio").first().press("Space");
  // One resolved pair out of the six possible pairs of four statements.
  await expect(pairwise.getByText("17%", { exact: true })).toBeVisible();
  await expect(
    pairwise.getByRole("group", {
      name: messages.participant_comparison_pairwise_prompt,
      exact: true,
    }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(pairwise.getByRole("radio", { checked: true })).toHaveCount(0);
  await back.click();
  await expect(pairwiseRow).toBeFocused();
  await bestWorstRow.click();
  await most.check();
  await least.check();
  await expect(most).not.toBeChecked();
  await back.click();
  await quadraticRow.click();
  await increase.click();
  await increase.click();
  await expect(ballot.getByRole("meter")).toHaveAttribute(
    "aria-valuetext",
    m.participant_qv_remaining({ remaining: "96", total: "100" }),
  );
  await ballot
    .getByRole("button", { name: messages.participant_qv_submit })
    .click();
  await expect(
    ballot.getByRole("status", { name: messages.authoring_example_complete }),
  ).toBeFocused();
  await ballot
    .getByRole("button", { name: messages.authoring_back_to_methods })
    .click();
  await expect(quadraticRow).toBeFocused();
  await pairwiseRow.click();
  await expect(pairwise.getByText("17%", { exact: true })).toBeVisible();

  await guide
    .getByRole("button", { name: messages.workspace_dialog_close })
    .click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await pairwiseRow.click();
  await expect(pairwise.getByText("0%", { exact: true })).toBeVisible();
  await expect(guide.getByRole("radio", { checked: true })).toHaveCount(0);
  await back.click();
  await quadraticRow.click();
  await expect(ballot.getByRole("meter")).toHaveAttribute(
    "aria-valuetext",
    m.participant_qv_remaining({ remaining: "100", total: "100" }),
  );
  await expect(increase).toBeEnabled();
});

test("the final keyboard Next in a pairwise example focuses Back to methods", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openNewPrioritizingSetup(page);
  await page
    .getByRole("button", { name: messages.project_workspace_help_choose })
    .press("Enter");
  const guide = page.getByRole("dialog");
  const pairwise = guide.getByRole("button", {
    name: messages.draft_preview_pairwise,
    exact: true,
  });
  await pairwise.press("Enter");
  const next = guide.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const done = guide.getByRole("button", {
    name: messages.authoring_back_to_methods,
  });
  // Only an explicit Next can finish the example while its countdown is paused.
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  while (!(await done.isVisible())) {
    await guide.getByRole("radio").last().press("Space");
    await next.press("Enter");
  }
  await expect(done).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pairwise).toBeFocused();
});

test("the mobile prioritizing guide lets facilitators submit a sample ballot without changing Setup", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openNewPrioritizingSetup(page);
  const bestWorst = page.getByRole("radio", {
    name: messages.draft_preview_bws,
  });
  await bestWorst.click();
  const trigger = page.getByRole("button", {
    name: messages.project_workspace_help_choose,
  });
  const guide = page.getByRole("dialog");
  const previewQuadratic = guide.getByRole("button", {
    name: messages.draft_preview_qv,
  });
  const setupUrl = page.url();
  await trigger.click();
  await expect(
    guide.getByRole("button", { name: messages.draft_preview_bws }),
  ).toHaveAttribute("aria-current", "true");
  await expect(guide.getByRole("meter")).toHaveCount(0);
  await previewQuadratic.click();
  await expect(guide).toHaveAccessibleName(messages.authoring_preview);
  await expect(
    guide.getByRole("button", { name: messages.help_dialog_done }),
  ).toHaveCount(0);
  await guide
    .getByRole("button", {
      name: m.participant_qv_more({ item: messages.demo_crossings }),
    })
    .click();
  const submit = guide.getByRole("button", {
    name: messages.participant_qv_submit,
  });
  await expect(
    guide.getByRole("button", { name: messages.authoring_methods }),
  ).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await submit.click();
  await expect(
    guide.getByText(messages.authoring_example_complete),
  ).toBeVisible();
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(page).toHaveURL(setupUrl);
  await expect(trigger).toBeFocused();
  await page.goForward();
  await expect(guide).toHaveAccessibleName(
    messages.authoring_methods_explained,
  );
  await previewQuadratic.click();
  await expect(guide.getByRole("meter")).toHaveAttribute(
    "aria-valuetext",
    m.participant_qv_remaining({ remaining: "100", total: "100" }),
  );
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(page).toHaveURL(setupUrl);
  await page.reload();
  await expect(bestWorst).toBeChecked();
});

test("browser Back dismisses the prioritizing guide before leaving unsaved Setup edits", async ({
  page,
}) => {
  await openClosedComparisonAtCreationLimit({ page });
  const setupUrl = page.url();
  const policy = page.getByRole("switch", {
    name: messages.conversation_settings_allow_opinions,
  });
  await policy.click();
  const help = page.getByRole("button", {
    name: messages.project_workspace_help_choose,
  });
  await help.click();
  const guide = page.getByRole("dialog");
  await guide.getByRole("button", { name: messages.draft_preview_qv }).click();
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(page).toHaveURL(setupUrl);
  await expect(help).toBeFocused();
  await expect(policy).toBeChecked();
  await expect(
    page.getByRole("banner").getByRole("button", {
      name: messages.conversation_settings_save,
    }),
  ).toBeEnabled();
});

test("reloading a prioritizing guide visit clears practice votes without adding a Back stop", async ({
  page,
}) => {
  await openNewPrioritizingSetup(page);
  await page.getByRole("radio", { name: messages.draft_preview_qv }).check();
  await page
    .getByRole("switch", { name: messages.authoring_opposition })
    .uncheck();
  const setupUrl = page.url();
  await page
    .getByRole("button", { name: messages.project_workspace_help_choose })
    .click();
  const guide = page.getByRole("dialog");
  const quadratic = guide.getByRole("button", {
    name: messages.draft_preview_qv,
  });
  await quadratic.click();
  await guide
    .getByRole("button", {
      name: m.participant_qv_fewer({ item: messages.demo_trees }),
    })
    .click();
  await expect(guide.getByRole("meter")).toHaveAttribute(
    "aria-valuetext",
    m.participant_qv_remaining({ remaining: "99", total: "100" }),
  );
  await page.reload();
  await expect(guide).toHaveAccessibleName(
    messages.authoring_methods_explained,
  );
  await quadratic.click();
  await expect(guide.getByRole("meter")).toHaveAttribute(
    "aria-valuetext",
    m.participant_qv_remaining({ remaining: "100", total: "100" }),
  );
  await page.goBack();
  await expect(guide).toHaveCount(0);
  await expect(page).toHaveURL(setupUrl);
  await page.goBack();
  await expect(
    page.getByRole("button", {
      name: messages.project_detail_prioritization,
      exact: true,
    }),
  ).toBeVisible();
});

test("Create activity explains a missing prioritizing method and enables creation once selected", async ({
  page,
}) => {
  await openNewPrioritizingSetup(page);
  const create = { name: messages.authoring_create, exact: true };
  const openDialog = page.getByRole("banner").getByRole("button", create);
  const dialog = page.getByRole("dialog", create);
  const submit = dialog.getByRole("button", create);
  await openDialog.click();
  await expect(dialog).toHaveAccessibleDescription(
    messages.authoring_choose_method_before_create,
  );
  await expect(
    dialog.getByText(messages.project_detail_prioritization, { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("heading", {
      name: messages.project_workspace_activity_untitled,
    }),
  ).toBeVisible();
  await expect(submit).toBeDisabled();
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await page
    .getByRole("radio", { name: messages.draft_preview_pairwise })
    .click();
  await expect(
    page.getByRole("button", { name: messages.authoring_examples }),
  ).toHaveCount(0);
  await openDialog.click();
  await expect(dialog).toHaveAccessibleDescription(
    messages.authoring_create_help,
  );
  await expect(submit).toBeEnabled();
});

for (const [kind, label] of [
  ["polis", messages.project_detail_polis],
  ["pairwise", messages.draft_preview_pairwise],
  ["bws", messages.draft_preview_bws],
  ["qv", messages.draft_preview_qv],
  ["gathering", messages.project_detail_gathering],
] as const) {
  test(`${kind}: authored content is promoted once and respects published editing rules`, async ({
    page,
  }) => {
    if (kind === "qv") {
      // Exercise the same production bootstrap as supported browsers without
      // a native grapheme segmenter, rather than mocking the character count.
      await page.addInitScript(() => {
        Reflect.deleteProperty(Intl, "Segmenter");
      });
    }
    const project = savedProject(0);
    await page.addInitScript(
      ({ project, key }) => {
        if (!sessionStorage.getItem(key))
          sessionStorage.setItem(
            key,
            JSON.stringify({ version: 3, projects: [project] }),
          );
      },
      { project, key: storageKey },
    );
    await page.goto(`/project/${project.projectSlug}`);
    const isPrioritizing = kind !== "polis" && kind !== "gathering";
    const cardLabel = isPrioritizing
      ? messages.project_detail_prioritization
      : label;
    const card = page.getByRole("button", { name: cardLabel, exact: true });
    await card.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/draft\//);
    const original = page.url();
    const header = page.getByRole("banner");
    async function saveChanges() {
      const save = header.getByRole("button", {
        name: messages.conversation_settings_save,
        exact: true,
      });
      await save.click();
      await confirmActivityEdit(page);
      await expect(save).toBeHidden();
    }
    const editName = page.getByRole("button", {
      name: messages.conversation_settings_edit_name,
      exact: true,
    });
    await editName.click();
    const setting = page.getByRole("dialog", {
      name: messages.conversation_settings_title,
    });
    await setting
      .getByLabel(messages.conversation_settings_name, { exact: true })
      .fill(`${kind} local`);
    await setting
      .getByRole("button", {
        name: messages.conversation_settings_save_activity,
      })
      .click();
    await confirmActivityEdit(page);
    await expect(editName).toBeFocused();
    if (!isPrioritizing) {
      const trigger = page.getByRole("button", {
        name: messages.project_workspace_help_choose,
      });
      await trigger.press("Enter");
      const guide = page.getByRole("dialog");
      if (kind === "polis") {
        await expect(
          guide
            .getByRole("region", { name: messages.draft_preview_feed })
            .getByRole("radiogroup"),
        ).toHaveCount(3);
        const deck = guide.getByRole("region", {
          name: messages.draft_preview_deck,
        });
        await expect(deck.getByRole("radiogroup")).toHaveCount(1);
        await deck
          .getByRole("radio", { name: messages.authoring_agree, exact: true })
          .click();
        await deck
          .getByRole("button", { name: messages.authoring_next })
          .press("Enter");
        await expect(
          deck.getByRole("radiogroup", {
            name: messages.mapping_demo_transit,
          }),
        ).toBeVisible();
        await deck
          .getByRole("button", { name: messages.authoring_previous })
          .press("Enter");
        await expect(
          deck.getByRole("radio", {
            name: messages.authoring_agree,
            exact: true,
          }),
        ).toBeChecked();
      } else {
        await guide
          .getByRole("textbox", { name: messages.authoring_title })
          .fill("Examples are local");
        await expect(
          guide.getByText("Examples are local", { exact: true }),
        ).toBeVisible();
        const amendment = guide.getByRole("region", {
          name: messages.gather_amend,
        });
        await expect(
          amendment.getByText(messages.demo_trees, { exact: true }),
        ).toBeVisible();
        await amendment
          .getByRole("textbox", { name: messages.gather_revised })
          .fill("Plant native shade trees");
        await expect(
          amendment.getByText(messages.demo_trees, { exact: true }),
        ).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      if (kind === "gathering") {
        await trigger.press("Enter");
        await expect(
          guide.getByRole("textbox", { name: messages.gather_revised }),
        ).not.toHaveValue("Plant native shade trees");
        await page.keyboard.press("Escape");
      }
      await expect(
        page.getByRole("main").getByText("Examples are local", { exact: true }),
      ).toHaveCount(0);
    }
    if (isPrioritizing) {
      await page.getByText(label, { exact: true }).click();
      if (kind === "qv") {
        await header
          .getByRole("button", { name: messages.authoring_create })
          .click();
        const confirm = page.getByRole("dialog", {
          name: messages.authoring_create,
        });
        await expect(
          confirm.getByRole("button", { name: messages.authoring_create }),
        ).toBeDisabled();
        await confirm
          .getByRole("button", { name: messages.project_create_cancel })
          .click();
      }
    }
    const add =
      kind === "gathering"
        ? messages.authoring_add_response
        : messages.authoring_add_statement;
    const addButton = page.getByRole("button", { name: add, exact: true });
    if (kind === "gathering") {
      const setup = page.getByRole("tabpanel", {
        name: messages.draft_preview_setup,
      });
      await expect(
        setup.getByRole("heading", {
          name: messages.authoring_responses,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        setup.getByText(messages.authoring_gathering_responses_help),
      ).toBeVisible();
    }
    await addButton.press("Enter");
    const editor = page.getByRole("dialog", { name: add });
    const text =
      kind === "gathering"
        ? messages.authoring_title
        : messages.authoring_statement;
    await editor
      .getByRole("textbox", { name: text, exact: true })
      .fill("Safer streets");
    if (kind === "gathering")
      await editor
        .getByRole("textbox", {
          name: messages.project_create_body,
          exact: true,
        })
        .fill("More crossings.");
    if (isPrioritizing) {
      await expect(editor.getByRole("textbox")).toHaveCount(1);
      await editor.getByRole("textbox").press("End");
      await editor.getByRole("textbox").press("Shift+Enter");
      await page.keyboard.insertText("More crossings.");
      await expect(editor.getByRole("textbox")).toContainText("Safer streets");
      await expect(editor.getByRole("textbox")).toContainText(
        "More crossings.",
      );
    }
    const done = editor.getByRole("button", {
      name: messages.authoring_done,
      exact: true,
    });
    await page.keyboard.press("Tab");
    if (kind === "polis") {
      await expect(
        editor.getByRole("button", {
          name: messages.opinion_writing_tips_short,
        }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
    }
    await expect(
      editor.getByRole("button", { name: messages.project_create_cancel }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(done).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor).toBeHidden();
    await expect(addButton).toBeFocused();
    if (kind === "qv") {
      await page.getByRole("button", { name: add, exact: true }).click();
      const field = editor.getByRole("textbox", { name: text, exact: true });
      await field.fill("SAFER STREETS   more crossings.");
      await done.click();
      await expect(
        editor.getByText(messages.activity_duplicate_seed),
      ).toBeVisible();
      await expect(field).toContainText("SAFER STREETS");
      await page.keyboard.press("Escape");
      await confirmDiscard(page);
    }
    if (kind === "gathering") {
      await expect(
        page.getByText(messages.authoring_gathering_responses_help),
      ).toBeHidden();
      const fresh = page.getByRole("radio", {
        name: messages.authoring_gather_new,
        exact: true,
      });
      const amend = page.getByRole("radio", {
        name: messages.gather_amend,
        exact: true,
      });
      await expect(fresh).toBeChecked();
      const editFormat = page.getByRole("button", {
        name: messages.gathering_format_edit,
      });
      await editFormat.click();
      const format = page.getByRole("dialog", {
        name: messages.gathering_format_edit,
      });
      await format
        .getByRole("textbox", { name: messages.gathering_format_label })
        .last()
        .fill("Crossing details");
      await format
        .getByRole("button", { name: messages.gathering_format_save })
        .click();
      const saved = await page.evaluate(
        (key) => sessionStorage.getItem(key),
        storageKey,
      );
      await fresh.press("ArrowRight");
      await expect(amend).toBeFocused();
      await expect(amend).toBeChecked();
      await expect(
        page.getByRole("heading", {
          name: m.gather_amend_responses_count({ count: 0 }),
        }),
      ).toBeVisible();
      await expect(editFormat).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Safer streets/ }),
      ).toHaveCount(0);
      await expect(
        header.getByRole("button", { name: messages.activity_preview_title }),
      ).toBeDisabled();
      await expect(
        header.getByRole("button", { name: messages.authoring_create }),
      ).toBeDisabled();
      await page.setViewportSize({ width: 360, height: 740 });
      await expect(
        header.getByRole("button", { name: messages.activity_preview_title }),
      ).toBeDisabled();
      await expect(
        header.getByRole("button", { name: messages.authoring_create }),
      ).toBeDisabled();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const cards = page
        .getByRole("group", { name: messages.authoring_gather_format })
        .locator("label");
      const [first, second] = await Promise.all([
        cards.first().boundingBox(),
        cards.last().boundingBox(),
      ]);
      expect(
        first && second && first.y + first.height <= second.y,
      ).toBeTruthy();
      await amend.press("ArrowLeft");
      await expect(fresh).toBeChecked();
      await expect(fresh).toBeFocused();
      await expect(
        page.getByText("Crossing details", { exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
      ).toBe(saved);
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(
        header.getByRole("button", { name: messages.activity_preview_title }),
      ).toBeEnabled();
    }
    await page.getByRole("button", { name: /^Safer streets/ }).click();
    const edit = page.getByRole("dialog", {
      name:
        kind === "gathering"
          ? messages.authoring_edit_response
          : messages.authoring_edit_statement,
    });
    await edit
      .getByRole("textbox", { name: text, exact: true })
      .fill("Safe crossings");
    if (isPrioritizing) {
      const document = edit.getByRole("textbox");
      await document.press("ControlOrMeta+a");
      await document.press("ControlOrMeta+b");
    }
    await edit
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    if (isPrioritizing)
      await expect(
        page
          .getByRole("tabpanel", { name: messages.draft_preview_setup })
          .getByRole("listitem")
          .locator("strong")
          .filter({ hasText: "Safe crossings" }),
      ).toBeVisible();
    if (kind === "polis")
      await page
        .getByRole("radio", { name: messages.draft_preview_deck })
        .check();
    if (kind === "qv")
      await page
        .getByRole("switch", { name: messages.authoring_opposition })
        .uncheck();
    await header
      .getByRole("button", { name: messages.activity_preview_title })
      .click();
    const previewDialog = page.getByRole("dialog", {
      name: messages.activity_preview_title,
      exact: true,
    });
    const preview = previewDialog.frameLocator("iframe");
    if (kind === "qv") {
      await expect(
        preview.getByRole("button", {
          name: m.participant_qv_fewer({ item: "Safe crossings" }),
        }),
      ).toBeDisabled();
      await preview
        .getByRole("button", {
          name: m.participant_qv_more({ item: "Safe crossings" }),
        })
        .click();
      await preview
        .getByRole("button", { name: messages.participant_qv_submit })
        .click();
    }
    if (kind === "gathering") {
      await preview
        .getByRole("textbox", { name: messages.authoring_title, exact: true })
        .fill("A preview-only response");
      await preview
        .getByRole("textbox", { name: "Crossing details" })
        .fill("Near the library.");
      await preview
        .getByRole("button", { name: messages.participant_gather_submit })
        .click();
      await preview
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .click();
      await expect(
        preview.getByRole("button", {
          name: messages.polis_analysis_survey,
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        preview.getByText("A preview-only response", { exact: true }),
      ).toBeVisible();
    }
    await expect(preview.getByText(/Safe crossings/).first()).toBeVisible();
    if (isPrioritizing)
      await expect(
        preview.getByRole("strong").filter({ hasText: "Safe crossings" }),
      ).toBeVisible();
    if (kind === "qv") {
      await preview
        .getByRole("tab", {
          name: messages.draft_preview_analysis,
          exact: true,
        })
        .click();
      const personal = preview.getByRole("region", {
        name: messages.comparison_analysis_personal,
        exact: true,
      });
      await expect(personal.getByRole("listitem")).toContainText(
        "Safe crossings",
      );
      await expect(
        preview
          .getByRole("region", {
            name: messages.comparison_analysis_community,
            exact: true,
          })
          .getByRole("listitem"),
      ).toHaveCount(0);
    }
    if (kind === "polis") {
      const seed = preview
        .getByRole("article")
        .filter({ hasText: "Safe crossings" });
      await expect(
        seed.getByRole("radiogroup", { name: "Safe crossings" }),
      ).toBeVisible();
      await expect(
        seed.getByText(messages.participant_seed_item),
      ).toBeVisible();
      await seed
        .getByRole("radio", { name: messages.authoring_agree, exact: true })
        .press("Space");
      await expect(
        preview.getByText(messages.mapping_preview_next_in_second),
      ).toBeVisible();
      await expect(
        preview.getByRole("heading", {
          name: messages.mapping_preview_complete,
        }),
      ).toBeVisible();
    }
    await previewDialog
      .getByRole("button", { name: messages.activity_preview_exit })
      .click();
    await header
      .getByRole("button", { name: messages.authoring_create })
      .click();
    const submit = page
      .getByRole("dialog", { name: messages.authoring_create })
      .getByRole("button", { name: messages.authoring_create });
    if (kind === "polis") {
      // Simulate a failed read of the tab's mock store, then retry with the original draft.
      const originalStore = await page.evaluate((key) => {
        const saved = sessionStorage.getItem(key);
        sessionStorage.setItem(key, "{");
        return saved;
      }, storageKey);
      await submit.click();
      await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
      if (originalStore === null) throw new Error("Missing mock draft");
      await page.evaluate(
        ({ key, value }) => {
          sessionStorage.setItem(key, value);
        },
        { key: storageKey, value: originalStore },
      );
    }
    await submit.click({ clickCount: 2 });
    const share = page.getByRole("dialog", {
      name: messages.project_detail_share,
      exact: true,
    });
    const accepting = share.getByRole("switch", {
      name: messages.activity_accepting,
    });
    await expect(accepting).toBeChecked();
    for (const label of [
      messages.project_workspace_copy_link,
      messages.project_workspace_show_qr_code,
      messages.project_workspace_share_via,
    ])
      await expect(
        share.getByRole("button", { name: label, exact: true }),
      ).toBeDisabled();
    await expect(
      share.getByRole("link", {
        name: messages.project_workspace_view_live_page,
      }),
    ).toHaveAttribute("target", "_blank");
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", { name: `${kind} local`, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: messages.conversation_settings_edit_name,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      header.getByRole("button", { name: messages.authoring_create }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: add, exact: true }),
    ).toBeEnabled();
    if (kind === "polis") {
      await expect(
        page.getByRole("button", { name: messages.authoring_examples }),
      ).toBeEnabled();
      await page
        .getByRole("tab", { name: messages.opinion_feed_title })
        .click();
      const moderation = page.getByRole("main");
      await expect(moderation.getByText(messages.demo_crossings)).toBeVisible();
      await expect(
        moderation.getByText("Safe crossings", { exact: true }),
      ).toHaveCount(0);
      await page
        .getByRole("tab", { name: messages.draft_preview_setup })
        .click();
      await page
        .getByRole("button", {
          name: m.selector_remove_selection({ name: "Safe crossings" }),
        })
        .click();
      await page
        .getByRole("dialog", { name: messages.authoring_delete_statement })
        .getByRole("button", { name: messages.authoring_delete_statement })
        .click();
      await saveChanges();
      await page.getByRole("button", { name: add, exact: true }).click();
      await editor.getByRole("textbox", { name: text }).fill("Safe crossings");
      await done.click();
      await expect(
        page.getByRole("button", { name: "Safe crossings", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("radio", { name: messages.draft_preview_feed })
        .check();
      const readStorage = () =>
        page.evaluate(() => ({
          session: Object.entries(sessionStorage),
          local: Object.entries(localStorage),
        }));
      const beforePractice = await readStorage();
      const practiceRequests: string[] = [];
      function recordApiRequest(request: Request) {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith("/api/v1/")) practiceRequests.push(pathname);
      }
      page.on("request", recordApiRequest);
      await header
        .getByRole("button", { name: messages.activity_preview_title })
        .click();
      await expect(
        preview.getByRole("radiogroup", { name: "Safe crossings" }),
      ).toBeVisible();
      const addStatement = preview.getByRole("button", {
        name: messages.participant_statement_add,
      });
      await addStatement.click();
      const composer = preview.getByRole("dialog", {
        name: messages.participant_statement_add,
        exact: true,
      });
      await composer.getByRole("textbox").fill("A preview-only statement");
      await page.keyboard.press("Escape");
      await preview
        .getByRole("button", {
          name: messages.participant_statement_draft_save,
        })
        .click();
      await expect(addStatement).toBeFocused();
      expect(await readStorage()).toEqual(beforePractice);
      await preview
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .click();
      await preview
        .getByRole("tab", { name: messages.prioritization_analysis_statements })
        .click();
      await addStatement.click();
      await expect(composer.getByRole("textbox")).toHaveText(
        "A preview-only statement",
      );
      await composer
        .getByRole("button", { name: messages.participant_statement_submit })
        .click();
      const card = preview
        .getByRole("article")
        .filter({ hasText: "A preview-only statement" });
      await expect(
        card.getByText(messages.statement_author_guest, { exact: true }),
      ).toBeVisible();
      await expect(card.locator("time")).toHaveAttribute(
        "datetime",
        /^\d{4}-\d{2}-\d{2}T/,
      );
      await previewDialog
        .getByRole("radio", {
          name: messages.activity_preview_mobile,
          exact: true,
        })
        .click();
      await preview
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .click();
      const report = preview.getByRole("tabpanel", {
        name: messages.draft_preview_analysis,
      });
      await expect(report).toContainText(
        messages.polis_analysis_no_observations,
      );
      await expect(report.getByText("A preview-only statement")).toHaveCount(0);
      await preview
        .getByRole("tab", { name: messages.prioritization_analysis_statements })
        .click();
      await expect(preview.getByText("A preview-only statement")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(previewDialog).toBeHidden();
      page.off("request", recordApiRequest);
      expect(practiceRequests).toEqual([]);
      expect(page.url()).toBe(original);
      expect(await readStorage()).toEqual(beforePractice);
      await page
        .getByRole("radio", { name: messages.draft_preview_deck })
        .check();
      await saveChanges();
      await header
        .getByRole("button", { name: messages.activity_preview_title })
        .click();
      await expect(
        preview.getByRole("radiogroup", { name: "Safe crossings" }),
      ).toBeVisible();
      await expect(preview.getByText("A preview-only statement")).toHaveCount(
        0,
      );
      await expect(preview.locator("body")).toContainText(
        m.mapping_preview_position({ current: 1, total: 1 }),
      );
      await page.keyboard.press("Escape");
      await expect(previewDialog).toBeHidden();
      await page
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .click();
      await expect(
        page
          .getByRole("tabpanel", { name: messages.draft_preview_analysis })
          .getByText(messages.authoring_no_results, { exact: true }),
      ).toBeVisible();
    }
    await header
      .getByRole("link", { name: messages.project_draft_back_to_project })
      .click();
    await expect(
      page.getByRole("heading", {
        name: m.project_workspace_activity_count({ count: 1 }),
      }),
    ).toBeVisible();
    const created = page.getByRole("link", {
      name: new RegExp(`${kind} local`),
    });
    await expect(created).toHaveAccessibleDescription(
      new RegExp(messages.conversation_status_open),
    );
    await created.click();
    await expect(page).toHaveURL(original);
    await expect(
      page.getByRole("tab", { name: messages.draft_preview_setup }),
    ).toHaveAttribute("aria-selected", "true");
    await page.reload();
    await expect(
      header.getByRole("button", { name: messages.project_detail_share }),
    ).toBeVisible();
    if (kind === "pairwise") {
      await page
        .getByRole("tab", { name: messages.draft_preview_setup })
        .press("ArrowRight");
      const moderationTab = page.getByRole("tab", {
        name: messages.opinion_feed_title,
      });
      await expect(moderationTab).toHaveAttribute("aria-selected", "true");
      await moderationTab.press("ArrowRight");
      await expect(
        page.getByRole("tabpanel", { name: messages.draft_preview_analysis }),
      ).toBeVisible();
      await page
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .press("ArrowLeft");
      await expect(moderationTab).toHaveAttribute("aria-selected", "true");
      await moderationTab.press("ArrowLeft");
      await expect(
        page.getByRole("tabpanel", { name: messages.draft_preview_setup }),
      ).toBeVisible();
    }
    if (kind === "gathering") {
      await expect(
        page.getByRole("radio", { name: messages.authoring_gather_new }),
      ).toBeChecked();
      await expect(
        page.getByRole("radio", { name: messages.gather_amend }),
      ).toBeDisabled();
    }
    await header
      .getByRole("button", { name: messages.conversation_settings_title })
      .click();
    await setting
      .getByLabel(messages.conversation_settings_name, { exact: true })
      .fill(`${kind} updated`);
    await setting
      .getByLabel(messages.conversation_settings_description)
      .fill("Changed after creation");
    if (kind === "gathering")
      await expect(
        setting.getByRole("combobox", {
          name: messages.conversation_settings_visibility,
        }),
      ).toBeDisabled();
    if (isPrioritizing)
      await expect(
        setting.getByRole("combobox", { name: messages.draft_preview_method }),
      ).toBeDisabled();
    await setting
      .getByRole("button", {
        name: messages.conversation_settings_save_activity,
      })
      .click();
    await confirmActivityEdit(page);
    await expect(
      page.getByRole("heading", { name: `${kind} updated` }),
    ).toBeVisible();
    if (kind === "polis")
      await page
        .getByRole("radio", { name: messages.draft_preview_feed })
        .check();
    const switchLabel =
      kind === "gathering"
        ? messages.conversation_settings_allow_responses
        : messages.conversation_settings_allow_opinions;
    const contribution = page.getByRole("switch", {
      name: switchLabel,
      exact: true,
    });
    let nextPolicy = false;
    if (kind !== "qv") {
      await expect(contribution).toBeEnabled();
      nextPolicy = !(await contribution.isChecked());
      await contribution.press("Space");
      await expect(contribution).toBeChecked({ checked: nextPolicy });
    } else
      await expect(
        page.getByRole("switch", { name: messages.authoring_opposition }),
      ).toBeDisabled();
    const existing = page.getByRole("button", { name: /^Safe crossings/ });
    await existing.click();
    await edit
      .getByRole("textbox", { name: text, exact: true })
      .fill("After publication");
    await edit
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    const revised = page.getByRole("button", { name: /^After publication/ });
    await expect(revised).toBeFocused();
    await page.getByRole("button", { name: add, exact: true }).click();
    if (kind === "polis") {
      await editor
        .getByRole("textbox", { name: text, exact: true })
        .fill("After publication");
      await editor
        .getByRole("button", { name: messages.authoring_done, exact: true })
        .click();
      await expect(editor.getByRole("alert")).toContainText(
        messages.activity_duplicate_seed,
      );
      await expect(editor.getByRole("textbox", { name: text })).toHaveValue(
        "After publication",
      );
    }
    await editor
      .getByRole("textbox", { name: text, exact: true })
      .fill("Second seed");
    if (kind === "gathering")
      await editor
        .getByRole("textbox", { name: "Crossing details" })
        .fill("Another crossing");
    await editor
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    await page.getByRole("button", { name: /^Second seed/ }).waitFor();
    // Preview the current Setup edits before saving them on the published activity.
    await header
      .getByRole("button", { name: messages.activity_preview_title })
      .click();
    if (kind === "gathering") {
      await expect(
        preview.getByRole("button", {
          name: messages.participant_gather_submit,
        }),
      ).toHaveCount(nextPolicy ? 1 : 0);
      await preview
        .getByRole("tab", { name: messages.draft_preview_analysis })
        .click();
    } else if (kind !== "qv") {
      await expect(
        preview.getByRole("button", {
          name: messages.participant_statement_add,
        }),
      ).toHaveCount(nextPolicy ? 1 : 0);
    }
    await expect(
      preview.getByText("After publication", { exact: true }).first(),
    ).toBeVisible();
    await previewDialog
      .getByRole("button", { name: messages.activity_preview_exit })
      .click();
    await saveChanges();
    await header
      .getByRole("button", { name: messages.project_detail_share })
      .click();
    await accepting.press("Space");
    await expect(accepting).not.toBeChecked();
    await share
      .getByRole("button", { name: messages.activity_visibility_settings })
      .click();
    await expect(
      setting.getByRole("switch", {
        name: messages.conversation_settings_listed,
      }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(
      page.getByText(messages.conversation_status_closed, { exact: true }),
    ).toBeVisible();
    await expect(revised).toBeVisible();
    await expect(
      page.getByRole("heading", { name: `${kind} updated` }),
    ).toBeVisible();
    await expect(
      page.getByText("Changed after creation", { exact: true }),
    ).toBeVisible();
    if (kind !== "qv")
      await expect(contribution).toBeChecked({ checked: nextPolicy });
    const deleteSecond = page.getByRole("button", {
      name: m.selector_remove_selection({ name: "Second seed" }),
    });
    if (kind === "gathering" || kind === "qv") {
      await expect(
        page.getByRole("button", { name: add, exact: true }),
      ).toHaveCount(0);
      await revised.click();
      await expect(
        page
          .getByRole("dialog")
          .getByRole("textbox", { name: text, exact: true }),
      ).not.toBeEditable();
      await page.keyboard.press("Escape");
    } else {
      await expect(
        page.getByRole("button", { name: add, exact: true }),
      ).toBeEnabled();
    }
    if (kind === "qv") await expect(deleteSecond).toHaveCount(0);
    else {
      await deleteSecond.click();
      if (kind !== "gathering")
        await page
          .getByRole("dialog", { name: messages.authoring_delete_statement })
          .getByRole("button", { name: messages.authoring_delete_statement })
          .click();
      await expect(deleteSecond).toHaveCount(0);
      await saveChanges();
    }
    await header
      .getByRole("link", { name: messages.project_draft_back_to_project })
      .click();
    const link = page.getByRole("link", {
      name: new RegExp(`${kind} updated`),
    });
    await expect(link).toHaveAccessibleDescription(
      new RegExp(messages.conversation_status_closed),
    );
    await link.click();
    await expect(page).toHaveURL(original);
    await header
      .getByRole("button", { name: messages.project_detail_share })
      .click();
    await expect(accepting).toBeEnabled();
    await accepting.press("Space");
    await expect(accepting).toBeChecked();
    await page.keyboard.press("Escape");
    if (kind === "qv") {
      await deleteSecond.click();
      await page
        .getByRole("dialog", { name: messages.authoring_delete_statement })
        .getByRole("button", { name: messages.authoring_delete_statement })
        .click();
      await saveChanges();
      await expect(
        page.getByRole("button", {
          name: m.selector_remove_selection({ name: "After publication" }),
        }),
      ).toHaveCount(0);
    }
    await page.reload();
    await expect(
      page.getByText(messages.conversation_status_open, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Second seed/ }),
    ).toHaveCount(0);
  });
}

async function openClosedComparisonAtCreationLimit({
  page,
  locale = "en",
}: {
  page: Page;
  locale?: "en" | "fr";
}) {
  const project = savedProject(0);
  const id = "00000000-0000-4000-a000-000000000001";
  await page.addInitScript(
    ({ project, id, key }) => {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(
        key,
        JSON.stringify({
          version: 3,
          projects: [project],
          conversations: [
            {
              id,
              projectSlug: project.projectSlug,
              createdAt: project.createdAt,
              status: "closed",
              revision: 0,
              setup: {
                title: "Street priorities",
                description: "",
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
                comparisonMethod: "pairwise",
                allowParticipantStatements: false,
                seedOpinions: Array.from(
                  { length: 50 },
                  (_, i) => `Seed ${String(i + 1)}`,
                ),
              },
            },
          ],
        }),
      );
    },
    { project, id, key: storageKey },
  );
  const prefix = locale === "en" ? "" : `/${locale}`;
  await page.goto(`${prefix}/project/${project.projectSlug}/draft/${id}`);
}

test("saving the last allowed statement returns keyboard focus to the new row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const path = await seedMappingDraft({ page, statementCount: 49 });
  await page.goto(path);
  const add = page.getByRole("button", {
    name: messages.authoring_add_statement,
    exact: true,
  });
  await add.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: messages.authoring_add_statement,
  });
  const field = dialog.getByRole("textbox", {
    name: messages.authoring_statement,
  });
  await expect(field).toHaveAttribute(
    "placeholder",
    messages.opinion_placeholder,
  );
  await field.fill("Safer crossings.");
  await field.press("ArrowLeft");
  const tips = dialog.getByRole("button", {
    name: messages.opinion_writing_tips_short,
  });
  await tips.press("Enter");
  const help = page.getByRole("dialog", {
    name: messages.opinion_writing_tips,
  });
  await expect(help.getByText(messages.opinion_writing_example)).toBeInViewport(
    { ratio: 1 },
  );
  const back = help.getByRole("button", {
    name: messages.opinion_back_to_statement,
  });
  await expect(back).toBeInViewport({ ratio: 1 });
  await back.click();
  await expect(field).toBeFocused();
  await page.keyboard.insertText(" near schools");
  await expect(field).toHaveValue("Safer crossings near schools.");
  await dialog
    .getByRole("button", { name: messages.authoring_done })
    .press("Enter");
  await expect(add).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Safer crossings near schools.",
      exact: true,
    }),
  ).toBeFocused();
});

test("a long statement stays editable with its modal actions in reach on a short mobile viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openClosedComparisonAtCreationLimit({ page });
  await page.getByRole("button", { name: "Seed 1", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: messages.authoring_edit_statement,
  });
  const field = dialog.getByRole("textbox", {
    name: messages.authoring_statement,
  });
  await field.fill("");
  await field.pressSequentially("- First point");
  await field.press("Enter");
  await field.pressSequentially("Second point");
  await expect(field.getByRole("listitem")).toHaveText([
    "First point",
    "Second point",
  ]);
  await field.press("Tab");
  const cancel = dialog.getByRole("button", {
    name: messages.project_create_cancel,
  });
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(field).toBeFocused();
  await field.fill("A longer proposal for the neighbourhood. ".repeat(30));
  await page.setViewportSize({ width: 320, height: 320 });
  await field.press("End");
  await field.pressSequentially("More shade.");
  const scrollRegions = await field.evaluate((element) => {
    const dialog = element.closest('[role="dialog"]');
    let vertical = 0;
    for (
      let node: Element | null = element;
      node && node !== dialog?.parentElement;
      node = node.parentElement
    ) {
      if (
        ["auto", "scroll"].includes(getComputedStyle(node).overflowY) &&
        node.scrollHeight > node.clientHeight + 1
      )
        vertical++;
    }
    return {
      vertical,
      horizontal: dialog && dialog.scrollWidth > dialog.clientWidth + 1,
    };
  });
  expect(scrollRegions).toEqual({ vertical: 1, horizontal: false });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  const done = dialog.getByRole("button", { name: messages.authoring_done });
  await expect(done).toBeInViewport({ ratio: 1 });
  await done.click();
  await expect(dialog).toBeHidden();
  await expect(
    page
      .getByRole("button", { name: /More shade\./ })
      .and(page.locator('[aria-haspopup="dialog"]')),
  ).toBeFocused();
});

test("leaving Setup applies or discards the pending changes before navigating", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openClosedComparisonAtCreationLimit({ page, locale: "fr" });
  const policy = page.getByRole("switch", {
    name: fr.conversation_settings_allow_opinions,
  });
  const editBadge = page.getByText(fr.conversation_edit_unpublished, {
    exact: true,
  });
  await policy.press("Space");
  await expect(policy).toBeChecked();
  await expect(editBadge).toBeVisible();
  const header = page.getByRole("banner");
  await expect(
    header.getByRole("button", { name: fr.conversation_settings_save }),
  ).toBeInViewport({ ratio: 1 });
  const back = header.getByRole("link", {
    name: fr.project_draft_back_to_project,
  });
  await back.click();
  const leave = page.getByRole("dialog", {
    name: fr.conversation_edit_leave_title,
  });
  await expect(
    leave.getByRole("button", {
      name: fr.editor_discard_changes,
    }),
  ).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(policy).toBeChecked();
  await back.click();
  await leave.getByRole("button", { name: fr.editor_discard_changes }).click();
  const activity = page.getByRole("link", { name: /Street priorities/ });
  await activity.click();
  await expect(policy).not.toBeChecked();
  await expect(editBadge).toBeHidden();
  await policy.press("Space");
  await page.evaluate(() => {
    history.back();
  });
  const saveAndLeave = leave.getByRole("button", {
    name: fr.conversation_settings_save,
  });
  const published = await page.evaluate((key) => {
    const value = sessionStorage.getItem(key);
    if (value === null) throw new Error("Published activity is missing");
    sessionStorage.setItem(key, "{");
    return value;
  }, storageKey);
  await saveAndLeave.click();
  await confirmActivityEdit(page, "fr");
  await expect(leave.getByRole("alert")).toBeVisible();
  await page.evaluate(
    ({ key, published }) => {
      sessionStorage.setItem(key, published);
    },
    { key: storageKey, published },
  );
  await saveAndLeave.click();
  await confirmActivityEdit(page, "fr");
  await expect(activity).toBeVisible();
  await page.goForward();
  await expect(policy).toBeChecked();
  await expect(editBadge).toBeHidden();
});

test("Settings saves the published activity without publishing or losing pending Setup edits", async ({
  page,
}) => {
  await openClosedComparisonAtCreationLimit({ page });
  const header = page.getByRole("banner");
  const policy = page.getByRole("switch", {
    name: messages.conversation_settings_allow_opinions,
  });
  await policy.click();
  await header
    .getByRole("button", { name: messages.conversation_settings_title })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  await settings
    .getByLabel(messages.conversation_settings_name, { exact: true })
    .fill("Updated priorities");
  await settings
    .getByRole("button", { name: messages.conversation_settings_save_activity })
    .click();
  const review = page.getByRole("dialog", {
    name: messages.activity_edit_review_title,
  });
  await expect(
    review.getByText("Updated priorities", { exact: true }),
  ).toBeVisible();
  await expect(
    review.getByText(messages.conversation_settings_allow_opinions),
  ).toHaveCount(0);
  await confirmActivityEdit(page);
  await expect(settings).toBeHidden();
  await expect(policy).toBeChecked();
  await header
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await confirmDiscard(page);
  await expect(policy).not.toBeChecked();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Updated priorities" }),
  ).toBeVisible();
  await expect(policy).not.toBeChecked();
});

test("closing a comparison activity does not impose the creation seed cap or freeze its contribution policy", async ({
  page,
}) => {
  await openClosedComparisonAtCreationLimit({ page });
  const header = page.getByRole("banner");
  const policy = page.getByRole("switch", {
    name: messages.conversation_settings_allow_opinions,
  });
  await policy.press("Space");
  await expect(policy).toBeChecked();
  await page
    .getByRole("button", {
      name: messages.authoring_add_statement,
      exact: true,
    })
    .click();
  const editor = page.getByRole("dialog", {
    name: messages.authoring_add_statement,
  });
  await expect(
    editor.getByRole("button", { name: messages.opinion_writing_tips_short }),
  ).toHaveCount(0);
  await editor
    .getByRole("textbox", { name: messages.authoring_statement })
    .fill("Seed 51");
  await editor.getByRole("button", { name: messages.authoring_done }).click();
  await expect(
    page.getByRole("button", { name: "Seed 51", exact: true }),
  ).toBeVisible();
  await header
    .getByRole("button", { name: messages.conversation_settings_save })
    .click();
  await confirmActivityEdit(page);
  await expect(
    header.getByRole("button", { name: messages.project_detail_share }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText(messages.conversation_status_closed, { exact: true }),
  ).toBeVisible();
  const moreSeeds = page
    .getByRole("tabpanel", { name: messages.draft_preview_setup })
    .getByRole("button", { name: messages.common_see_more, exact: true });
  const savedSeed = page.getByRole("button", { name: "Seed 51", exact: true });
  await expect(savedSeed).toHaveCount(0);
  await moreSeeds.press("Enter");
  await expect(
    page.getByRole("listitem").filter({
      has: page.getByRole("button", { name: "Seed 25", exact: true }),
    }),
  ).toBeFocused();
  await moreSeeds.press("Enter");
  await expect(savedSeed).toBeVisible();
  await expect(policy).toBeChecked();
  // A failed status write must leave both the persisted status and the switch unchanged.
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.project_detail_share, exact: true })
    .click();
  const share = page.getByRole("dialog", {
    name: messages.project_detail_share,
    exact: true,
  });
  const accepting = share.getByRole("switch", {
    name: messages.activity_accepting,
  });
  const original = await page.evaluate((key) => {
    const saved = sessionStorage.getItem(key);
    sessionStorage.setItem(key, "{");
    return saved;
  }, storageKey);
  if (original === null) throw new Error("Missing published comparison");
  await accepting.press("Space");
  await expect(share.getByRole("alert")).toBeVisible();
  await expect(accepting).not.toBeChecked();
  await page.evaluate(
    ({ key, value }) => {
      sessionStorage.setItem(key, value);
    },
    { key: storageKey, value: original },
  );
  await accepting.press("Space");
  await expect(accepting).toBeChecked();
  await expect(share.getByRole("alert")).toHaveCount(0);
});

test("a facilitator can compare and choose how people join on a small screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const form = await openSettingsForNewProject({
    page,
    name: "Workshop",
  });
  const name = form.getByLabel(messages.project_create_name, { exact: true });
  await name.fill("An unsaved name");
  const sections = form.getByRole("combobox", {
    name: messages.settings_section,
    exact: true,
  });
  await sections.click();
  await page
    .getByRole("option", {
      name: messages.project_workspace_settings_access,
      exact: true,
    })
    .click();
  await expect(sections).toContainText(
    messages.project_workspace_settings_access,
  );
  const select = form.getByRole("combobox", {
    name: messages.project_create_authentication,
    exact: true,
  });
  await select.click();
  await page
    .getByRole("option", { name: messages.project_create_strong, exact: true })
    .click();
  const help = form.getByRole("button", {
    name: messages.project_workspace_help_choose,
    exact: true,
  });
  await help.press("Enter");
  const guide = page.getByRole("dialog", {
    name: messages.project_workspace_help_choose,
    exact: true,
  });
  const done = guide.getByRole("button", { name: messages.help_dialog_done });
  await expect(
    guide.getByRole("heading", {
      name: messages.project_create_strong,
      exact: true,
    }),
  ).toBeInViewport({ ratio: 1 });
  await expect(done).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 430 });
  for (const description of [
    messages.project_workspace_guest_help,
    messages.project_workspace_account_help,
    messages.project_workspace_email_help,
    messages.project_workspace_strong_help,
  ]) {
    const text = guide.getByText(description, { exact: true });
    await text.scrollIntoViewIfNeeded();
    await expect(text).toBeInViewport();
    await expect(done).toBeInViewport();
  }
  await done.click();
  await expect(guide).not.toBeVisible();
  await expect(help).toBeFocused();
  await expect(select).toHaveText(messages.project_create_strong);
  await expect(name).toHaveValue("An unsaved name");
});

test("View live page opens the participant project independently of its Explore listing", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({
    page,
    name: "Explore listing",
  });
  await form
    .getByRole("button", { name: messages.project_create_cancel, exact: true })
    .click();
  await expect(form).toHaveCount(0);
  const share = page.getByRole("button", {
    name: messages.project_detail_share,
    exact: true,
  });
  const panel = page.getByRole("dialog", {
    name: messages.project_workspace_share_title,
    exact: true,
  });
  const horizontalBounds = async () =>
    await panel.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left: Math.round(left), right: Math.round(right) };
    });
  const shareTab = panel.getByRole("tab", {
    name: messages.project_detail_share,
    exact: true,
  });
  const publishTab = panel.getByRole("tab", {
    name: messages.project_workspace_publish_tab,
    exact: true,
  });
  const copy = panel.getByRole("button", {
    name: messages.project_workspace_copy_link,
    exact: true,
  });
  const list = panel.getByRole("button", {
    name: messages.project_workspace_publish,
    exact: true,
  });
  const unlist = panel.getByRole("button", {
    name: messages.project_workspace_unpublish,
    exact: true,
  });
  await expect(
    page.getByRole("button", {
      name: messages.project_workspace_publish,
      exact: true,
    }),
  ).toHaveCount(0);
  await share.click();
  await expect(shareTab).toHaveAttribute("aria-selected", "true");
  for (const name of [
    messages.project_workspace_copy_link,
    messages.project_workspace_show_qr_code,
    messages.project_workspace_share_via,
  ]) {
    await expect(
      panel.getByRole("button", { name, exact: true }),
    ).toBeDisabled();
  }
  const livePage = panel.getByRole("link", {
    name: messages.project_workspace_view_live_page,
  });
  await expect(livePage).toHaveAttribute("target", "_blank");
  const desktopBounds = await horizontalBounds();
  await shareTab.press("ArrowRight");
  await expect(publishTab).toBeFocused();
  await publishTab.press("Enter");
  await expect(publishTab).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText(
    messages.project_workspace_unpublished_description,
  );
  await expect.poll(horizontalBounds).toEqual(desktopBounds);
  await list.press("Enter");
  await expect(unlist).toBeVisible();
  await expect(unlist).toBeFocused();
  await expect(panel).toContainText(
    messages.project_workspace_published_description,
  );
  await expect(livePage).toBeVisible();
  await expect.poll(horizontalBounds).toEqual(desktopBounds);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(share).toBeFocused();

  const mobileWidth = 320;
  await page.setViewportSize({ width: mobileWidth, height: 720 });
  await page.reload();
  await share.click();
  await expect(copy).toBeDisabled();
  const mobileBounds = await horizontalBounds();
  expect(mobileBounds.left).toBeGreaterThanOrEqual(0);
  expect(mobileBounds.right).toBeLessThanOrEqual(mobileWidth);
  await publishTab.click();
  await expect.poll(horizontalBounds).toEqual(mobileBounds);
  await unlist.click();
  await expect(list).toBeVisible();
  await expect.poll(horizontalBounds).toEqual(mobileBounds);
  await shareTab.click();
  await page.evaluate(() => {
    sessionStorage.setItem("test:facilitator-only", "private");
  });
  const popupPromise = page.waitForEvent("popup");
  await livePage.click();
  const popup = await popupPromise;
  await expect(
    popup.getByRole("heading", { name: "Explore listing", exact: true }),
  ).toBeVisible();
  expect(
    await popup.evaluate(() => ({
      hasOpener: window.opener !== null,
      privateValue: sessionStorage.getItem("test:facilitator-only"),
    })),
  ).toEqual({ hasOpener: false, privateValue: null });
  await popup.reload();
  await expect(
    popup.getByRole("heading", { name: "Explore listing", exact: true }),
  ).toBeVisible();
  await popup.close();
  await expect(
    page.getByRole("heading", { name: "Explore listing", exact: true }),
  ).toBeVisible();
});

test("reload and browser Back protect unsaved project settings", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({ page, name: "Original name" });
  const projectUrl = page.url();
  const name = form.getByLabel(messages.project_create_name, { exact: true });
  await name.fill("Unsaved name");
  const unload = page.waitForEvent("dialog");
  const reload = page.evaluate(() => {
    location.reload();
  });
  const prompt = await unload;
  expect(prompt.type()).toBe("beforeunload");
  await prompt.dismiss();
  await reload;
  await expect(name).toHaveValue("Unsaved name");
  await page.evaluate(() => {
    history.back();
  });
  await discardPrompt(page)
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(page).toHaveURL(projectUrl);
  await expect(name).toHaveValue("Unsaved name");
  await page.evaluate(() => {
    history.back();
  });
  await confirmDiscard(page);
  await expect(page).toHaveURL("/projects");
  await page.goForward();
  await expect(page).toHaveURL(projectUrl);
  await expect(
    page.getByRole("heading", { name: "Original name" }),
  ).toBeVisible();
  await expect(form).toHaveCount(0);
});

test("the project summary opens settings and edits details without changing its URL", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({ page, name: "Summary entry" });
  await form
    .getByRole("button", { name: messages.project_create_cancel, exact: true })
    .click();
  const url = page.url();
  await page
    .getByRole("button", {
      name: messages.project_workspace_edit_name,
      exact: true,
    })
    .click();
  const title = form.getByLabel(messages.project_create_name, { exact: true });
  await expect(title).toBeFocused();
  await title.fill("Updated summary");
  await form
    .getByRole("button", {
      name: messages.project_workspace_settings_save,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("heading", { name: "Updated summary", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(url);

  await page
    .getByRole("button", {
      name: messages.project_workspace_add_description,
      exact: true,
    })
    .click();
  await form
    .getByRole("textbox", { name: messages.project_create_body, exact: true })
    .fill("A new description");
  await form
    .getByRole("button", {
      name: messages.project_workspace_settings_save,
      exact: true,
    })
    .click();
  await expect(page.getByRole("main")).toContainText("A new description");
  await expect(page).toHaveURL(url);

  const addCredit = page.getByRole("main").getByRole("button", {
    name: messages.project_create_add_credit,
    exact: true,
  });
  await addCredit.press("Enter");
  await expect(
    form.getByRole("group", {
      name: messages.project_create_credits,
      exact: true,
    }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(addCredit).toBeFocused();
});

test("settings give feedback for a save not visible on the project page", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({
    page,
    name: "Settings feedback",
  });
  await page.clock.install();
  await form
    .getByRole("switch", {
      name: messages.project_create_dynamic_translation,
      exact: true,
    })
    .click();
  await form
    .getByRole("button", {
      name: messages.project_workspace_settings_save,
      exact: true,
    })
    .click();
  await expect(form).toHaveCount(0);
  const toast = page.getByRole("listitem").filter({
    hasText: messages.project_workspace_settings_saved,
  });
  const dismiss = toast.getByRole("button", {
    name: messages.project_workspace_dismiss_notification,
  });
  await expect(dismiss).toBeVisible();
  await dismiss.hover();
  await page.clock.fastForward(10_000);
  await expect(dismiss).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await dismiss.click();
  await expect(toast).toHaveCount(0);
});

test("a project header background can be uploaded, kept across settings edits, and reset", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({
    page,
    name: "Participant background",
  });
  const openSettings = page.getByRole("button", {
    name: messages.project_detail_settings,
    exact: true,
  });
  const save = form.getByRole("button", {
    name: messages.project_workspace_settings_save,
    exact: true,
  });
  const reset = form.getByRole("button", {
    name: messages.project_header_background_reset,
  });
  const picker = form.locator('input[type="file"]');
  // A synthetic one-pixel PNG, with no network or fixture dependency.
  const image =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=";
  const savedImage = form.locator(`img[src="data:image/png;base64,${image}"]`);

  await expect(picker).toHaveAccessibleDescription(/PNG.*up to 1 MB/);
  await picker.setInputFiles({
    name: "header.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
  });
  await expect(picker).toHaveAttribute("aria-invalid", "true");
  await picker.setInputFiles({
    name: "header.png",
    mimeType: "image/png",
    buffer: Buffer.from(image, "base64"),
  });
  await expect(form.locator('img[src^="blob:"]')).toBeVisible();
  await expect(
    form
      .getByRole("region", { name: messages.project_create_details })
      .getByRole("status"),
  ).toHaveText("header.png");
  await save.click();
  await expect(form).toHaveCount(0);
  await expect(
    page.locator(`img[src="data:image/png;base64,${image}"]`),
  ).toHaveCount(0);

  await page.reload();
  await openSettings.click();
  await expect(savedImage).toBeVisible();
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Renamed");
  await save.click();
  await expect(form).toHaveCount(0);
  await openSettings.click();
  await expect(savedImage).toBeVisible();
  await reset.click();
  await save.click();
  await expect(form).toHaveCount(0);

  await page.reload();
  await openSettings.click();
  await expect(
    form.getByRole("img", {
      name: messages.project_header_background_preview,
      exact: true,
    }),
  ).toBeVisible();
  await expect(savedImage).toHaveCount(0);
});

test.describe("touch selector integration", () => {
  test.use({
    viewport: { width: 375, height: 667 },
    isMobile: true,
    hasTouch: true,
  });

  test("a card menu consumes the tap above New activity, not the next tap", async ({
    page,
  }) => {
    await page.goto("/projects");
    await page
      .getByRole("main")
      .getByRole("link", { name: messages.project_mock_default_project })
      .tap();
    const trigger = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: /Actions for/ });
    const create = page.getByRole("button", {
      name: messages.project_detail_new_conversation,
    });
    await trigger.tap();
    const menu = page.getByRole("dialog", { name: /Actions for/ });
    await expect(menu).toBeVisible();
    const url = page.url();
    // Send a real touchscreen tap at the underlying control, without waiting
    // for the overlay to stop intercepting hits as locator.tap normally does.
    await create.tap({ force: true });
    await expect(menu).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(url);
    await expect(trigger).toBeFocused();
    await create.tap();
    await expect(
      page.getByRole("dialog", {
        name: messages.project_detail_new_conversation,
      }),
    ).toBeVisible();
  });

  test("the collection filter consumes a touch dismissal but not a mouse click", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/projects");
    const filter = page.getByRole("combobox", {
      name: messages.collection_filter,
    });
    const list = page.getByRole("radio", { name: messages.collection_list });
    const grid = page.getByRole("radio", { name: messages.collection_grid });
    await filter.tap();
    await expect(page.getByRole("listbox")).toBeVisible();
    await list.tap({ force: true });
    await expect(page.getByRole("listbox")).toBeHidden();
    await expect(grid).toBeChecked();
    await list.tap();
    await expect(list).toBeChecked();
    await filter.click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await grid.click();
    await expect(grid).toBeChecked();
    await expect(page.getByRole("listbox")).toBeHidden();
  });

  test("language search works in an RTL creation dialog without accidental dismissal", async ({
    page,
  }) => {
    await page.goto("/fa/projects");
    await signInAsJamie(page);
    await page
      .getByRole("button", { name: fa.project_create_title, exact: true })
      .tap();
    const dialog = page.getByRole("dialog", {
      name: fa.project_create_title,
      exact: true,
    });
    const language = dialog.getByRole("combobox", {
      name: fa.project_create_additional_languages,
      exact: true,
    });
    await language.tap();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    await expect(list).toHaveCSS("direction", "rtl");
    const menu = await list.boundingBox();
    if (menu) {
      expect(menu.x).toBeGreaterThanOrEqual(8);
      expect(menu.x + menu.width).toBeLessThanOrEqual(367);
    }
    await language.tap();
    await expect(list).toBeVisible();
    await language.pressSequentially("French");
    await page.getByRole("option", { name: "Français", exact: true }).tap();
    await expect(
      dialog.getByRole("list").filter({ hasText: "Français" }),
    ).toBeVisible();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(
      dialog.getByRole("button", {
        name: fa.project_create_submit,
        exact: true,
      }),
    ).toBeEnabled();
  });
});

test("asking for email updates requires confirmation to switch how people join", async ({
  page,
}) => {
  await page.goto("/projects");
  await signInAsJamie(page);
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Optional updates");
  await expect(form).toContainText(
    messages.project_create_email_updates_description,
  );
  await expect(
    form.getByLabel(messages.project_create_contact_email, { exact: true }),
  ).toHaveCount(0);
  await form
    .getByRole("combobox", {
      name: messages.project_create_email_updates,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  const confirmSwitch = page.getByRole("button", {
    name: messages.project_email_updates_switch_confirm,
    exact: true,
  });
  await confirmSwitch.click();
  await expect(
    form.getByLabel(messages.project_create_contact_email, { exact: true }),
  ).toHaveAccessibleDescription(messages.project_create_contact_email_public);
  const updates = form.getByRole("combobox", {
    name: messages.project_create_email_updates,
    exact: true,
  });
  const authentication = form.getByRole("combobox", {
    name: messages.project_create_authentication,
    exact: true,
  });
  await expect(authentication).toHaveText(messages.project_create_email);
  await authentication.click();
  await page
    .getByRole("option", { name: messages.project_create_strong, exact: true })
    .click();
  await expect(updates).toContainText(messages.project_create_email_off);
  await expect(
    form.getByLabel(messages.project_create_contact_email, { exact: true }),
  ).toHaveCount(0);
  await updates.click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  const confirmation = page.getByRole("dialog", {
    name: messages.project_email_updates_switch_title,
  });
  await expect(confirmation).toHaveAccessibleDescription(
    m.project_email_updates_switch_description({
      mode: messages.project_create_strong,
    }),
  );
  await page.keyboard.press("Escape");
  await expect(authentication).toHaveText(messages.project_create_strong);
  await expect(updates).toContainText(messages.project_create_email_off);
  await expect(updates).toBeFocused();
  await updates.click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  await confirmSwitch.click();
  await form
    .getByLabel(messages.project_create_contact_email, { exact: true })
    .last()
    .fill("  TEAM@Example.ORG  ");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\//);
  const saved = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  expect(saved).toContain('"authentication":"email_verification"');
  expect(saved).toContain('"email":"team@example.org"');
});

test("email verification does not replace the organizer contact prerequisite", async ({
  page,
}) => {
  const form = await openProjectCreation(page);
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Contact needed");
  await form
    .getByRole("combobox", {
      name: messages.project_create_authentication,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await form
    .getByRole("combobox", {
      name: messages.project_create_email_updates,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(form).toBeVisible();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(before);
  await form
    .getByLabel(messages.project_create_contact_email, { exact: true })
    .last()
    .fill("   ");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(form).toBeVisible();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(before);
  const email = form.getByLabel(messages.project_create_contact_email, {
    exact: true,
  });
  for (const { value, validInBrowser } of [
    { value: "team@bad-.org", validInBrowser: false },
    { value: "team@example", validInBrowser: true },
  ]) {
    await email.fill(value);
    expect(
      await email.evaluate(
        (input) => input instanceof HTMLInputElement && input.validity.valid,
      ),
    ).toBe(validInBrowser);
    await form
      .getByRole("button", {
        name: messages.project_create_submit,
        exact: true,
      })
      .click();
    await expect(email).toBeFocused();
    await expect(email).toHaveAccessibleDescription(
      `${messages.project_create_contact_email_public} ${messages.project_form_email_invalid}`,
    );
  }
});

test("manual translations follow backend completeness rules and retain drafts across toggles", async ({
  page,
}) => {
  const form = await openProjectCreation(page);
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("English project");
  await form
    .getByLabel(messages.project_create_body, { exact: true })
    .fill("English description");
  const dynamic = form.getByRole("switch", {
    name: messages.project_create_dynamic_translation,
    exact: true,
  });
  await expect(dynamic).not.toBeChecked();
  const languages = form.getByRole("combobox", {
    name: messages.project_create_additional_languages,
    exact: true,
  });
  await languages.click();
  await page.getByRole("option", { name: "Français", exact: true }).click();
  await page.getByRole("option", { name: "Español", exact: true }).click();
  await expect(
    page.getByRole("option", { name: "English", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  const frenchName = form.getByLabel(
    m.project_create_localized_name({ language: "Français" }),
    {
      exact: true,
    },
  );
  const frenchBody = form.getByLabel(
    m.project_create_localized_body({ language: "Français" }),
    { exact: true },
  );
  await expect(frenchName).toHaveAttribute("required", "");
  await dynamic.click();
  await expect(frenchName).not.toHaveAttribute("required", "");
  await expect(frenchBody).not.toHaveAttribute("aria-required", "true");
  await frenchName.fill("Projet français");
  await expect(frenchName).toHaveAttribute("required", "");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(form).toBeVisible();
  await expect(frenchBody).toBeFocused();
  await expect(frenchBody).toHaveAttribute("aria-required", "true");
  await expect(frenchBody).toHaveAccessibleDescription(
    new RegExp(RegExp.escape(messages.project_form_translated_body_required)),
  );
  await frenchName.fill("");
  await expect(frenchBody).not.toHaveAttribute("aria-invalid", "true");
  await expect(frenchBody).not.toHaveAttribute("aria-required", "true");
  await dynamic.click();
  await expect(frenchBody).toHaveAttribute("aria-invalid", "true");
  await frenchName.fill("Projet français");
  await frenchBody.fill("Description française");
  await expect(frenchBody).not.toHaveAttribute("aria-invalid", "true");
  await form
    .getByLabel(m.project_create_localized_name({ language: "Español" }), {
      exact: true,
    })
    .fill("Proyecto español");
  await form
    .getByLabel(m.project_create_localized_body({ language: "Español" }), {
      exact: true,
    })
    .fill("Descripción española");
  await dynamic.click();
  await dynamic.click();
  await expect(frenchName).toHaveValue("Projet français");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\//);
  const saved = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  expect(saved).toContain('"dynamicTranslationEnabled":false');
  expect(saved).toContain('"projectTitle":"Projet français"');
  expect(saved).toContain('"body":"<p>Description française</p>"');
  expect(saved).toContain('"languageCode":"es"');
});

function savedProject(index: number) {
  return {
    projectId: index + 1,
    projectSlug: `project-${String(index)}`,
    projectTitle: `Project ${String(index)}`,
    body: "A project description.",
    ownerOrganizationSlugs: ["example"],
    ownerOrganizations: [
      {
        organizationSlug: "example",
        name: "Example organization",
        initials: "E",
      },
    ],
    authentication: "guest",
    emailUpdates: "off",
    languageSettings: {
      targetLanguageCodes: [],
      dynamicTranslationEnabled: false,
    },
    contentLocalizations: [],
    createdAt: "2026-11-17T12:00:00.000Z",
  };
}

test("projects are newest first even when creation timestamps differ in precision", async ({
  page,
}) => {
  const earlier = {
    ...savedProject(0),
    createdAt: "2026-11-17T12:00:00Z",
  };
  const later = {
    ...savedProject(1),
    createdAt: "2026-11-17T12:00:00.100Z",
  };
  await page.addInitScript(
    ({ key, projects }) => {
      sessionStorage.setItem(key, JSON.stringify({ version: 3, projects }));
    },
    { key: storageKey, projects: [earlier, later] },
  );
  await page.goto("/projects");
  await expect(
    page.getByRole("main").getByRole("link", { name: /^Project \d+$/ }),
  ).toHaveText([later.projectTitle, earlier.projectTitle]);
});

test("browser Back closes the project switcher and restores the previous project", async ({
  page,
}) => {
  const first = savedProject(0);
  const second = savedProject(1);
  await page.addInitScript(
    ({ key, projects }) => {
      sessionStorage.setItem(key, JSON.stringify({ version: 3, projects }));
    },
    { key: storageKey, projects: [first, second] },
  );
  await page.goto(`/project/${first.projectSlug}`);
  const switcher = (title: string) =>
    page.getByRole("button", {
      name: m.project_workspace_switch_project({ title }),
    });
  const menu = page.getByRole("menu");
  await switcher(first.projectTitle).click();
  await menu.getByRole("menuitem", { name: second.projectTitle }).click();
  await switcher(second.projectTitle).click();
  await expect(menu).toBeVisible();
  await page.goBack();
  await expect(switcher(first.projectTitle)).toBeVisible();
  await expect(menu).toBeHidden();
});

test("the workspace keeps separate sidebar preferences in its two desktop layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project: savedProject(0) },
  );
  await page.goto("/projects");

  const sidebar = page.getByRole("complementary", {
    name: messages.app_nav_workspace,
  });
  const expand = sidebar.getByRole("button", { name: messages.app_nav_expand });
  const collapse = sidebar.getByRole("button", {
    name: messages.app_nav_collapse,
  });
  const openDrawer = page.getByRole("button", { name: messages.nav_open_menu });
  const createInContent = page
    .getByRole("main")
    .getByRole("button", { name: messages.project_create_title, exact: true });

  await expect(collapse).toBeVisible();
  await page.setViewportSize({ width: 1023, height: 800 });
  await expect(expand).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(collapse).toBeVisible();
  await collapse.click();
  await expect(expand).toBeVisible();

  await page.setViewportSize({ width: 768, height: 800 });
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(collapse).toBeVisible();

  await page.setViewportSize({ width: 767, height: 800 });
  await expect(sidebar).toBeHidden();
  await expect(openDrawer).toBeVisible();
  await openDrawer.click();
  const drawer = page.getByRole("dialog", { name: messages.app_nav_workspace });
  await expect(drawer).toBeVisible();

  await page.setViewportSize({ width: 768, height: 800 });
  await expect(drawer).toBeHidden();
  await expect(collapse).toBeVisible();
  await expect(createInContent).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(expand).toBeVisible();
});

test("New activity moves to the bottom on mobile without changing its style", async ({
  page,
}) => {
  const project = savedProject(0);
  const height = 800;
  const bottomZoneStart = height - 100;
  await page.setViewportSize({ width: 768, height });
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project },
  );
  await page.goto(`/project/${project.projectSlug}`);

  const newActivity = page.getByRole("button", {
    name: messages.project_detail_new_conversation,
    exact: true,
  });
  await expect(newActivity).toBeVisible();
  const { backgroundColor, backgroundImage, borderRadius } =
    await newActivity.evaluate((button) => {
      const style = getComputedStyle(button);
      return {
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        borderRadius: style.borderRadius,
      };
    });
  const inline = await newActivity.boundingBox();
  expect(inline?.y).toBeLessThan(bottomZoneStart);
  for (const width of [767, 390]) {
    await page.setViewportSize({ width, height });
    await expect(newActivity).toHaveCount(1);
    await expect(newActivity).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => (await newActivity.boundingBox())?.y)
      .toBeGreaterThan(bottomZoneStart);
    await expect(newActivity).toHaveCSS("background-color", backgroundColor);
    await expect(newActivity).toHaveCSS("background-image", backgroundImage);
    await expect(newActivity).toHaveCSS("border-radius", borderRadius);
  }
  await newActivity.click();

  const picker = page.getByRole("dialog", {
    name: messages.project_detail_new_conversation,
    exact: true,
  });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(newActivity).toBeFocused();
});

test("very short mobile drawers keep all navigation reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 400 });
  await page.addInitScript(
    ({ key, projects }) => {
      sessionStorage.setItem(key, JSON.stringify({ version: 3, projects }));
    },
    {
      key: storageKey,
      projects: Array.from({ length: 50 }, (_, index) => savedProject(index)),
    },
  );
  await page.goto("/projects");
  await page
    .getByRole("button", { name: messages.nav_open_menu, exact: true })
    .click();
  const drawer = page.getByRole("dialog", {
    name: messages.app_nav_workspace,
    exact: true,
  });
  const login = drawer.getByRole("button", {
    name: messages.app_account_login,
    exact: true,
  });
  await expect(login).toBeInViewport({ ratio: 1 });
  for (const name of [
    messages.app_nav_history,
    messages.app_nav_explore,
    messages.app_nav_notifications,
  ]) {
    const control = drawer.getByRole("link", { name });
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 1 });
    await expect(login).toBeInViewport({ ratio: 1 });
  }
});

for (const scenario of [
  { width: 1440, height: 600, locale: "en" },
  { width: 375, height: 667, locale: "en" },
  { width: 402, height: 874, locale: "fa" },
]) {
  test(`project list scrolls independently at ${String(scenario.width)}px (${scenario.locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: scenario.width,
      height: scenario.height,
    });
    await page.addInitScript(
      ({ key, projects }) => {
        sessionStorage.setItem(key, JSON.stringify({ version: 3, projects }));
      },
      {
        key: storageKey,
        projects: Array.from({ length: 50 }, (_, index) => savedProject(index)),
      },
    );
    const rtl = scenario.locale === "fa";
    const localized = rtl ? fa : messages;
    const mobile = scenario.width <= 760;
    await page.goto(`${rtl ? "/fa" : ""}/projects`);
    if (mobile) {
      await page
        .getByRole("button", {
          name: localized.nav_open_menu,
          exact: true,
        })
        .click();
    }
    const sidebar = page.getByRole(mobile ? "dialog" : "complementary", {
      name: localized.app_nav_workspace,
      exact: true,
    });
    const list = sidebar.getByRole("region", {
      name: localized.app_nav_projects,
      exact: true,
    });
    const parent = sidebar.getByRole("link", {
      name: localized.app_nav_projects,
      exact: true,
    });
    const first = list.getByRole("link").first();
    const last = list.getByRole("link", { name: "Project 49", exact: true });
    await expect(first).toBeInViewport({ ratio: 1 });
    const lowerControls = [
      sidebar.getByRole("heading", {
        name: localized.app_nav_participate,
        exact: true,
      }),
      sidebar.getByRole("link", {
        name: localized.app_nav_history,
        exact: true,
      }),
      sidebar.getByRole("link", {
        name: localized.app_nav_notifications,
      }),
      sidebar.getByRole("button", {
        name: localized.app_account_login,
        exact: true,
      }),
      sidebar.getByRole("link", {
        name: localized.app_nav_explore,
        exact: true,
      }),
    ];
    const controlsWithPositions = [];
    for (const control of lowerControls) {
      await expect(control).toBeInViewport({ ratio: 1 });
      controlsWithPositions.push({ control, box: await control.boundingBox() });
    }
    if (mobile) {
      const projectRow = await parent.boundingBox();
      const childRow = await first.boundingBox();
      expect(childRow?.height).toBeGreaterThanOrEqual(44);
      if (projectRow && childRow) {
        expect(
          childRow.y - projectRow.y - projectRow.height,
        ).toBeGreaterThanOrEqual(8);
      }
    }
    expect(
      await list.evaluate(
        (element) => element.scrollHeight > element.clientHeight,
      ),
    ).toBe(true);
    await list.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(parent).toBeInViewport({ ratio: 1 });
    for (const { control, box } of controlsWithPositions) {
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(await control.boundingBox()).toEqual(box);
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(
      sidebar.getByRole("button", {
        name: localized.app_nav_new_project,
        exact: true,
      }),
    ).toBeInViewport({ ratio: 1 });
    await first.focus();
    await expect(first).toBeInViewport({ ratio: 1 });
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(page).toHaveURL(`${rtl ? "/fa" : ""}/project/project-49`);
  });
}

for (const sourceStatus of ["draft", "opened after linking", "already open"])
  test(`a linked draft skips empty selection and keeps manual statements when the source is ${sourceStatus}`, async ({
    page,
  }) => {
    const project = savedProject(0);
    const source = {
      id: "41519c42-a6e3-48fb-864e-49d5d165bef7",
      projectSlug: project.projectSlug,
      conversationType: "gathering",
      createdAt: project.createdAt,
      editorSettings: {
        title: "Ideas round",
        description: "",
        participation: {
          kind: "gathering",
          gatheringMode: "new",
          allowNewResponses: true,
          responseVisibility: "everyone",
        },
      },
    };
    await page.addInitScript(
      ({ key, project, source }) => {
        if (!sessionStorage.getItem(key))
          sessionStorage.setItem(
            key,
            JSON.stringify({
              version: 3,
              projects: [project],
              drafts: [source],
            }),
          );
      },
      { key: storageKey, project, source },
    );
    const projectPath = `/project/${project.projectSlug}`;
    const banner = page.getByRole("banner");
    const create = banner.getByRole("button", {
      name: messages.authoring_create,
      exact: true,
    });
    const confirm = page.getByRole("dialog", {
      name: messages.authoring_create,
    });
    async function openSource() {
      await page.goto(`${projectPath}/draft/${source.id}`);
      await create.click();
      await confirm
        .getByRole("button", { name: messages.authoring_create, exact: true })
        .click();
      await expect(confirm).toBeHidden();
    }
    if (sourceStatus === "already open") await openSource();
    await page.goto(projectPath);
    await page
      .getByRole("main")
      .getByRole("button", {
        name: messages.project_detail_new_conversation,
        exact: true,
      })
      .click();
    const chooser = page.getByRole("dialog");
    await chooser
      .getByRole("combobox", {
        name: messages.linked_conversation_project_label,
      })
      .click();
    await page.getByRole("option", { name: /Ideas round/ }).click();
    await chooser.getByText("Mapping", { exact: true }).click();
    await chooser
      .getByRole("button", {
        name: messages.project_workspace_activity_create,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/draft\/[^/?]+$/);
    await expect(create).toBeEnabled();
    await expect(
      page.getByText(messages.linked_mapping_ongoing_help, { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: messages.authoring_examples }),
    ).toHaveCount(0);
    const followupUrl = page.url();
    await page
      .getByRole("button", {
        name: messages.authoring_add_statement,
        exact: true,
      })
      .click();
    const editor = page.getByRole("dialog");
    await editor
      .getByRole("textbox", { name: messages.authoring_statement, exact: true })
      .fill("Keep the market square accessible.");
    await editor
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    await expect(
      banner.getByRole("button", { name: messages.conversation_settings_save }),
    ).toBeHidden();
    if (sourceStatus === "opened after linking") await openSource();
    await page.goto(followupUrl);
    await expect(
      page.getByText("Keep the market square accessible.", { exact: true }),
    ).toBeVisible();
    await expect(create).toBeEnabled();
    await create.click();
    const closeSource = confirm.getByRole("switch", {
      name: m.linked_create_close_source({
        title: source.editorSettings.title,
      }),
    });
    await expect(confirm).toHaveAccessibleDescription(
      messages.authoring_create_help,
    );
    if (sourceStatus !== "draft") {
      await expect(closeSource).toBeChecked();
      await closeSource.click();
      await confirm
        .getByRole("button", {
          name: messages.project_create_cancel,
          exact: true,
        })
        .click();
      await confirmDiscard(page);
      await create.click();
      await expect(closeSource).toBeChecked();
    } else {
      await expect(closeSource).toHaveCount(0);
    }
    await confirm
      .getByRole("button", { name: messages.authoring_create, exact: true })
      .click();
    await expect(confirm).toBeHidden();
    await page.goto(`${projectPath}/draft/${source.id}`);
    if (sourceStatus !== "draft") {
      await banner
        .getByRole("button", { name: messages.project_detail_share })
        .click();
      await expect(
        page.getByRole("switch", { name: messages.activity_accepting }),
      ).not.toBeChecked();
    } else {
      await expect(create).toBeEnabled();
    }
  });

test("standalone Mapping adds and dismisses inline samples and can save an edit from the exit guard", async ({
  page,
}) => {
  const path = await seedMappingDraft({ page });
  await page.goto(path);
  await page.getByRole("button", { name: messages.authoring_examples }).click();
  const samples = page.getByRole("group", {
    name: messages.authoring_examples,
  });
  const rows = samples.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  const firstText = await rows.first().locator("p").innerText();
  await rows
    .first()
    .getByRole("button", { name: messages.authoring_add_suggestion })
    .click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const dismissed = await rows.first().locator("p").innerText();
  await rows
    .first()
    .getByRole("button", { name: messages.authoring_dismiss_suggestion })
    .click();
  await rows
    .first()
    .getByRole("button", { name: messages.authoring_dismiss_suggestion })
    .click();
  await samples
    .getByRole("button", { name: messages.authoring_more_suggestions })
    .click();
  await expect(samples.getByText(dismissed, { exact: true })).toHaveCount(0);
  await expect(samples.getByText(firstText, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: firstText, exact: true }).click();
  const editor = page.getByRole("dialog", {
    name: messages.authoring_edit_statement,
  });
  await editor.getByRole("textbox").fill("Run a trial before deciding.");
  await page.keyboard.press("Escape");
  await settingsLeavePrompt(page)
    .getByRole("button", {
      name: messages.conversation_settings_save,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Run a trial before deciding.",
      exact: true,
    }),
  ).toBeVisible();
});

test("suggested Mapping confirms the responses before creating editable statements and keeps the selection and language", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  const gathering = page.getByRole("article").filter({
    has: page
      .getByRole("link")
      .filter({ hasText: "What would make our neighbourhood greener?" }),
  });
  const gatheringUrl = await gathering
    .getByRole("link")
    .filter({
      hasText: "What would make our neighbourhood greener?",
    })
    .getAttribute("href");
  if (!gatheringUrl) throw new Error("Missing Gathering URL");
  const suggestMapping = gathering.getByRole("button", {
    name: messages.linked_conversation_project_create_mapping,
  });
  await suggestMapping.click();
  const choose = page.getByRole("button", {
    name: new RegExp(messages.linked_mapping_choose_responses),
  });
  const picker = page.getByRole("dialog", {
    name: messages.linked_picker_choose,
  });
  const language = picker.getByRole("combobox", {
    name: messages.linked_mapping_language,
  });
  await expect(language).toHaveValue(
    m.linked_mapping_language_default({ language: "English" }),
  );
  await expect(picker.getByRole("radio")).toHaveCount(0);
  await expect(
    picker.getByText(messages.linked_mapping_ongoing_help),
  ).toBeVisible();
  const responses = picker.getByRole("checkbox");
  await expect(responses.first()).toBeChecked();
  const available = await responses.count();
  await picker
    .getByRole("button", { name: messages.selector_clear, exact: true })
    .click();
  await expect(responses.first()).not.toBeChecked();
  await picker
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await confirmDiscard(page);
  const included = page.getByRole("button", {
    name: new RegExp(`^${messages.linked_statement_origin}:`),
  });
  await expect(included).toHaveCount(0);
  await expect(suggestMapping).toBeVisible();
  await suggestMapping.click();
  await expect(responses.first()).toBeChecked();
  await picker
    .getByRole("button", { name: messages.linked_mapping_generate })
    .click();
  const addSuggestion = page.getByRole("button", {
    name: messages.authoring_add_suggestion,
    exact: true,
  });
  await expect(included).toHaveCount(available);
  await expect(addSuggestion).toHaveCount(0);
  // The long seed list should scroll inside the workspace without adding a second page scrollbar.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollHeight -
          document.documentElement.clientHeight,
      ),
    )
    .toBeLessThanOrEqual(1);
  await expect(
    page.getByRole("button", {
      name: `${messages.linked_statement_origin}: The unused plot at the Riverside Park entrance should become a shared vegetable garden.`,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: `${messages.linked_statement_origin}: Create community garden spaces in local parks.`,
    }),
  ).toHaveCount(0);
  const manualText = "Keep the market entrance accessible.";
  await page
    .getByRole("button", {
      name: messages.authoring_add_statement,
      exact: true,
    })
    .click();
  const addStatement = page.getByRole("dialog");
  await addStatement.getByRole("textbox").fill(manualText);
  await addStatement
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  const manualList = page.getByRole("list", {
    name: messages.linked_seed_added_manually,
  });
  const manual = manualList.getByRole("button", {
    name: manualText,
    exact: true,
  });
  await expect(manual).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: messages.linked_statement_origin })
      .getByRole("listitem"),
  ).toHaveCount(available);
  await choose.click();
  await picker
    .getByRole("button", { name: messages.selector_clear, exact: true })
    .click();
  await picker
    .getByRole("button", {
      name: messages.linked_mapping_select_all,
      exact: true,
    })
    .click();
  await expect(responses.last()).toBeChecked();
  await responses.first().uncheck();
  await language.click();
  await language.fill("French");
  await page.getByRole("option", { name: "French", exact: true }).click();
  await picker
    .getByRole("button", { name: messages.linked_mapping_generate })
    .click();
  await expect(picker).toBeHidden();
  const publish = page.getByRole("banner").getByRole("button", {
    name: messages.authoring_create,
    exact: true,
  });
  await expect(publish).toBeDisabled();
  const preparing = choose.getByText(
    messages.linked_mapping_generation_preparing,
  );
  await expect(preparing).toBeVisible();
  await expect(manual).toBeVisible();
  await expect(included).toHaveCount(0);
  await page.reload();
  await expect(included).toHaveCount(available - 1);
  await expect(
    page.getByRole("button", {
      name: /^From linked activity: La place du marché devrait accueillir un point de collecte/,
    }),
  ).toBeVisible();
  await expect(publish).toBeEnabled();
  await expect(preparing).toHaveCount(0);
  await choose.click();
  await expect(language).toHaveValue("French");
  await expect(responses.first()).not.toBeChecked();
  await responses.first().check();
  await picker
    .getByRole("button", { name: messages.linked_mapping_generate })
    .click();
  await expect(included).toHaveCount(available);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", {
      name: /^From linked activity: Le terrain inutilisé/,
    })
    .click();
  const editor = page.getByRole("dialog", {
    name: messages.authoring_edit_statement,
  });
  await expect(
    editor.getByText(messages.linked_statement_origin, { exact: true }),
  ).toBeVisible();
  const statement = "Réservons un espace du parc au potager partagé.";
  await editor.getByRole("textbox").fill(statement);
  await editor
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await expect(editor).toBeHidden();
  await expect(preparing).toHaveCount(0);
  await expect(publish).toBeEnabled();
  await page
    .getByRole("button", {
      name: m.selector_remove_selection({ name: statement }),
      exact: true,
    })
    .click();
  const confirmation = page.getByRole("dialog", {
    name: messages.authoring_delete_statement,
  });
  await expect(
    confirmation.getByText(messages.linked_statement_origin, { exact: true }),
  ).toBeVisible();
  await confirmation
    .getByRole("button", {
      name: messages.authoring_delete_statement,
      exact: true,
    })
    .click();
  await expect(included).toHaveCount(available - 1);
  await page.reload();
  await expect(included).toHaveCount(available - 1);
  const mappingUrl = page.url();
  await page.goto(gatheringUrl);
  await page
    .getByRole("button", { name: messages.authoring_add_response, exact: true })
    .click();
  const responseEditor = page.getByRole("dialog", {
    name: messages.authoring_add_response,
  });
  await responseEditor
    .getByRole("textbox", { name: "Idea", exact: true })
    .fill("Rainwater");
  await responseEditor
    .getByRole("textbox", { name: "Description", exact: true })
    .fill(manualText.toUpperCase());
  await responseEditor
    .getByRole("button", { name: messages.authoring_done })
    .click();
  const saveGathering = page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_save });
  await saveGathering.click();
  await confirmActivityEdit(page);
  await expect(saveGathering).toBeHidden();
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.project_detail_share })
    .click();
  await page.getByRole("switch", { name: messages.activity_accepting }).click();
  await expect(
    page.getByRole("switch", { name: messages.activity_accepting }),
  ).not.toBeChecked();
  await page.goto(mappingUrl);
  await choose.click();
  await expect(
    picker.getByText(messages.linked_mapping_ongoing_help),
  ).toHaveCount(0);
  await picker
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(included).toHaveCount(available - 1);
  await expect(publish).toBeEnabled();
  await page
    .getByRole("tabpanel", { name: messages.draft_preview_setup })
    .getByRole("button", {
      name: messages.linked_mapping_generate,
      exact: true,
    })
    .click();
  await expect(included).toHaveCount(available);
  await expect(addSuggestion).toHaveCount(0);
  await expect(publish).toBeDisabled();
  await page
    .getByRole("button", {
      name: `${messages.linked_statement_origin}: ${manualText.toUpperCase()}`,
      exact: true,
    })
    .click();
  await editor
    .getByRole("textbox")
    .fill("Install a rain barrel in the community garden.");
  await editor.getByRole("button", { name: messages.authoring_done }).click();
  await expect(included).toHaveCount(available);
  await publish.click();
  const open = page.getByRole("dialog", { name: messages.authoring_create });
  await open
    .getByRole("button", { name: messages.authoring_create, exact: true })
    .click();
  await expect(open).toBeHidden();
  await expect(included).toHaveCount(0);
  await expect(manualList).toHaveCount(0);
  await expect(
    page
      .getByText("La place du marché devrait accueillir un point de collecte", {
        exact: false,
      })
      .first(),
  ).toBeVisible();
});

test("an unlinked Gathering draft offers follow-ups in Setup until one is chosen", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("button", {
      name: messages.project_detail_gathering,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/draft\/[^/?]+$/);
  const sourcePath = new URL(page.url()).pathname;
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  const analysis = page.getByRole("tabpanel", {
    name: messages.draft_preview_analysis,
  });
  const suggestions = page.getByRole("region", {
    name: messages.linked_conversation_project_next,
  });
  await expect(analysis).toBeVisible();
  await expect(suggestions).toHaveCount(0);
  await page.getByRole("tab", { name: messages.draft_preview_setup }).click();
  await expect(
    suggestions.getByRole("button", {
      name: messages.linked_conversation_project_create_prioritizing,
    }),
  ).toBeVisible();
  await suggestions
    .getByRole("button", {
      name: messages.linked_conversation_project_create_mapping,
    })
    .click();
  await expect(page).toHaveURL(
    (url) => url.pathname !== sourcePath && url.pathname.includes("/draft/"),
  );
  await page.goto(sourcePath);
  await expect(
    page.getByRole("tabpanel", { name: messages.draft_preview_setup }),
  ).toBeVisible();
  await expect(suggestions).toHaveCount(0);
});

test("the last draft and last published activity offer alternatives until one is chosen; the linked activity preview shows its source", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  const projectUrl = page.url();
  const next = page.getByRole("region", {
    name: messages.linked_conversation_project_next,
  });
  const sourceTitle = "What would make our neighbourhood greener?";
  const gatherCard = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: sourceTitle }),
  });
  const gatheringUrl = await gatherCard
    .getByRole("link")
    .filter({ hasText: sourceTitle })
    .getAttribute("href");
  if (!gatheringUrl) throw new Error("Missing Gathering activity link");
  const rank = gatherCard.getByRole("button", {
    name: messages.linked_conversation_project_create_prioritizing,
  });
  await expect(next).toHaveCount(1);
  await page
    .getByRole("button", {
      name: messages.project_detail_gathering,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/draft\/[^/?]+$/);
  await page.goto(projectUrl);
  await expect(next).toHaveCount(2);
  await rank.click();
  await confirmLinkedSelection(page);
  await expect(page).toHaveURL(/\/draft\/[^/?]+$/);
  const rankingPath = new URL(page.url()).pathname;
  await page.goto(projectUrl);
  const rankingCard = page.getByRole("article").filter({
    has: page.locator(`a[href="${rankingPath}"]`),
  });
  await expect(
    gatherCard.getByText(messages.linked_conversation_project_none),
  ).toHaveCount(0);
  const sourceButton = rankingCard.getByRole("button", {
    name: m.linked_conversation_credit_from({ title: sourceTitle }),
  });
  await expect(sourceButton).toHaveText(sourceTitle);
  await expect(
    sourceButton.getByRole("img", { name: messages.project_detail_gathering }),
  ).toBeVisible();
  await expect(
    gatherCard.getByRole("region", {
      name: messages.linked_conversation_project_next,
    }),
  ).toHaveCount(0);
  await expect(
    rankingCard.getByRole("button", {
      name: messages.linked_conversation_project_create_amendment,
    }),
  ).toBeVisible();
  await expect(next).toHaveCount(1);
  await sourceButton.click();
  const preview = page.getByRole("dialog", {
    name: m.linked_conversation_preview_title({
      title: messages.project_workspace_activity_untitled,
    }),
    exact: true,
  });
  await expect(
    preview.getByRole("heading", { name: sourceTitle, exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText(messages.project_detail_gathering, { exact: true }),
  ).toBeVisible();
  await expect(
    preview.getByText(
      "Share practical ideas for greener streets and more welcoming public spaces.",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(projectUrl);
  await preview
    .getByRole("button", { name: messages.help_dialog_done })
    .click();
  await expect(preview).toBeHidden();
  await expect(sourceButton).toBeFocused();
  await sourceButton.press("Enter");
  const openSource = preview.getByRole("link");
  await expect(openSource).toHaveAttribute("href", gatheringUrl);
  await openSource.click();
  await expect(page).toHaveURL(new URL(gatheringUrl, projectUrl).href);
  await page.getByRole("tab", { name: messages.draft_preview_setup }).click();
  await expect(
    page.getByRole("tabpanel", { name: messages.draft_preview_setup }),
  ).toBeVisible();
  await expect(next).toHaveCount(0);
});

test("the project’s linked suggestions return to the original Gathering for amendment, then rank the revised responses", async ({
  page,
}) => {
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  const projectUrl = page.url();
  const originalTitle = "What would make our neighbourhood greener?";
  const create = async () => {
    await page
      .getByRole("banner")
      .getByRole("button", { name: messages.authoring_create, exact: true })
      .click();
    const confirmation = page.getByRole("dialog", {
      name: messages.authoring_create,
    });
    await confirmation
      .getByRole("button", { name: messages.authoring_create, exact: true })
      .click();
    await expect(confirmation).toBeHidden();
  };
  const original = main.getByRole("article").filter({
    has: page.getByRole("link", {
      name: new RegExp(originalTitle.slice(0, -1)),
    }),
  });
  await original
    .getByRole("button", {
      name: messages.linked_conversation_project_create_prioritizing,
    })
    .click();
  await confirmLinkedSelection(page);
  const statementsHeading = (count: number) =>
    main.getByRole("heading", {
      name: `${messages.authoring_seed_items} (${String(count)})`,
      exact: true,
    });
  const linkedStatement = (text: string) =>
    main
      .getByRole("listitem")
      .filter({ hasText: text })
      .getByRole("button", { name: messages.linked_statement_origin });
  const gardenStatement = linkedStatement(
    "Create community garden spaces in local parks.",
  );
  await expect(statementsHeading(4)).toBeVisible();
  await expect(
    main.getByText(messages.linked_picker_prioritizing_live),
  ).toBeVisible();
  await gardenStatement.click();
  const editor = page.getByRole("dialog", {
    name: messages.authoring_edit_statement,
  });
  await editor
    .getByRole("textbox", { name: messages.authoring_statement })
    .fill("Start a shared garden.");
  await editor.getByRole("button", { name: messages.authoring_done }).click();
  await main
    .getByRole("button", { name: /Remove .*Lend garden tools/ })
    .click();
  await page
    .getByRole("dialog", { name: messages.authoring_delete_statement })
    .getByRole("button", { name: messages.authoring_delete_statement })
    .click();
  await expect(statementsHeading(3)).toBeVisible();
  await page.reload();
  await expect(statementsHeading(3)).toBeVisible();
  await expect(linkedStatement("Start a shared garden.")).toBeVisible();
  // Re-adding a deleted adaptation picks up the source wording again.
  await main
    .getByRole("button", {
      name: m.selector_remove_selection({ name: "Start a shared garden." }),
    })
    .click();
  await page
    .getByRole("dialog", { name: messages.authoring_delete_statement })
    .getByRole("button", { name: messages.authoring_delete_statement })
    .click();
  await main
    .getByRole("button", {
      name: `${messages.linked_picker_change}: ${originalTitle}`,
    })
    .click();
  const picker = page.getByRole("dialog", {
    name: messages.linked_picker_choose,
  });
  const garden = picker.getByRole("checkbox", {
    name: "Create community garden spaces in local parks.",
  });
  await expect(garden).not.toBeChecked();
  await garden.click();
  await picker
    .getByRole("button", { name: messages.linked_picker_apply })
    .click();
  await expect(statementsHeading(3)).toBeVisible();
  await expect(gardenStatement).toBeVisible();
  await create();
  await page.goto(projectUrl);
  await main
    .getByRole("button", {
      name: messages.linked_conversation_project_create_amendment,
    })
    .click();
  await confirmLinkedSelection(page);
  await expect(
    page.getByRole("radio", { name: messages.gather_amend, exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("heading", {
      name: m.gather_amend_responses_count({ count: 4 }),
    }),
  ).toBeVisible();
  const amendmentPath = new URL(page.url()).pathname;
  await create();
  await page.goto(projectUrl);
  const amendedCard = main
    .getByRole("article")
    .filter({ has: page.locator(`a[href$="${amendmentPath}"]`) });
  await amendedCard
    .getByRole("button", {
      name: messages.linked_conversation_project_create_prioritizing,
    })
    .click();
  await confirmLinkedSelection(page);
  await expect(statementsHeading(4)).toBeVisible();
  await expect(
    linkedStatement("Lend garden tools through the library."),
  ).toBeVisible();
});

test("the Gathering facilitator report keeps participant and response totals across sections", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page
    .getByRole("link", { name: /What would make our neighbourhood greener/ })
    .click();
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  const analysis = page.getByRole("tabpanel", {
    name: messages.draft_preview_analysis,
  });
  const totals = analysis.getByText("3 participants · 4 responses", {
    exact: true,
  });
  const sections = analysis.getByRole("navigation", {
    name: messages.polis_analysis_sections,
  });
  await sections
    .getByRole("button", { name: messages.authoring_responses })
    .click();
  await expect(
    analysis.getByText("Lend garden tools through the library."),
  ).toBeVisible();
  await expect(totals).toBeVisible();
  await sections
    .getByRole("button", { name: messages.polis_analysis_survey })
    .click();
  await expect(
    analysis.getByText(messages.polis_analysis_no_survey),
  ).toBeVisible();
  await expect(totals).toBeVisible();
});

test("private Gathering analysis hides the responses from participants and omits unconfigured surveys", async ({
  page,
}) => {
  const project = savedProject(0);
  const conversation = {
    id: "00000000-0000-4000-a000-000000000057",
    projectSlug: project.projectSlug,
    createdAt: project.createdAt,
    status: "open",
    setup: { ...sampleGatheringSetup, responseVisibility: "facilitators" },
  } satisfies z.input<typeof createdProjectConversationSchema>;
  await page.addInitScript(
    ({ key, project, conversation }) => {
      if (!sessionStorage.getItem(key))
        sessionStorage.setItem(
          key,
          JSON.stringify({
            version: 3,
            projects: [project],
            conversations: [conversation],
          }),
        );
    },
    { key: storageKey, project, conversation },
  );
  const analysis = page.getByRole("tab", {
    name: messages.draft_preview_analysis,
    exact: true,
  });
  const survey = page.getByRole("button", {
    name: messages.polis_analysis_survey,
    exact: true,
  });
  const seed = page.getByText("Lend garden tools through the library.", {
    exact: true,
  });
  await page.goto(`/project/${project.projectSlug}/draft/${conversation.id}`);
  await analysis.click();
  await expect(seed).toBeVisible();
  await expect(
    page.getByText("0 participants · 1 response", { exact: true }),
  ).toBeVisible();
  await expect(survey).toHaveCount(0);
  const yourResponse = page
    .getByRole("navigation", { name: messages.polis_analysis_sections })
    .getByRole("button", {
      name: messages.authoring_response_preview,
      exact: true,
    });
  await expect(yourResponse).toHaveCount(0);
  await page.goto(
    `/participate/${project.projectSlug}/activity/${conversation.id}?tab=analysis`,
  );
  await expect(analysis).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText(messages.participant_gather_private),
  ).toBeVisible();
  await expect(seed).toHaveCount(0);
  await expect(survey).toHaveCount(0);
  await yourResponse.click();
  await expect(seed).toHaveCount(0);
  await page
    .getByRole("tab", { name: messages.authoring_response_preview })
    .click();
  await page
    .getByRole("textbox", { name: /Idea/ })
    .fill("Add shade near the school");
  await page
    .getByRole("textbox", { name: /Description/ })
    .fill("Plant native shade trees.");
  await page
    .getByRole("button", { name: messages.participant_gather_submit })
    .click();
  const ownResponse = page
    .getByRole("definition")
    .filter({ hasText: "Add shade near the school" });
  await expect(ownResponse).toBeVisible();
  await analysis.click();
  await yourResponse.click();
  await expect(ownResponse).toBeVisible();
  await expect(seed).toHaveCount(0);
});

test("Gathering moderation shows only participant responses, including after submissions close", async ({
  page,
}) => {
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await main
    .getByRole("link")
    .filter({ hasText: "What would make our neighbourhood greener?" })
    .click();
  await page.getByRole("tab", { name: messages.draft_preview_setup }).click();
  await page
    .getByRole("switch", {
      name: messages.conversation_settings_allow_responses,
    })
    .click();
  const save = page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_save });
  await save.click();
  await confirmActivityEdit(page);
  await expect(save).toBeHidden();
  await page.getByRole("tab", { name: messages.opinion_feed_title }).click();

  const participants = main.getByRole("region", {
    name: messages.gathering_analysis_participants,
    exact: true,
  });
  const participantIdea = "Create community garden spaces in local parks.";
  const seedIdea = "Lend garden tools through the library.";
  await expect(
    participants.getByText(messages.gathering_moderation_submissions_off),
  ).toBeVisible();
  await expect(participants.getByText(participantIdea)).toBeVisible();
  await expect(main.getByText(seedIdea)).toHaveCount(0);
  await expect(
    main.getByRole("button", {
      name: messages.authoring_add_response,
      exact: true,
    }),
  ).toHaveCount(0);

  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.project_detail_share })
    .click();
  const accepting = page.getByRole("dialog").getByRole("switch", {
    name: messages.activity_accepting,
  });
  await accepting.press("Space");
  await expect(accepting).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(
    participants.getByText(messages.moderation_submissions_closed),
  ).toBeVisible();
  await expect(participants.getByText(participantIdea)).toBeVisible();
});

test("a saved project survey reopens in participant preview after refresh", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page.getByRole("button", { name: messages.survey_add }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  const protection = dialog.getByRole("checkbox", {
    name: m.project_survey_privacy_label({ maxHiddenResponses: "4" }),
  });
  await expect(protection).toBeChecked();
  await protection.click();
  await expect(protection).not.toBeChecked();
  await protection.click();
  await page
    .getByRole("button", {
      name: messages.project_survey_privacy_enable,
      exact: true,
    })
    .click();
  await expect(protection).toBeChecked();
  await dialog
    .getByRole("button", { name: messages.project_survey_create })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await page
    .getByRole("button", { name: messages.authoring_preview, exact: true })
    .click();
  const answer = dialog.getByRole("radio", { name: "18–24" });
  const explanation = page.getByText(
    messages.project_survey_privacy_participant,
    { exact: true },
  );
  const shield = dialog.getByRole("button", {
    name: messages.survey_response_privacy,
  });
  await expect(explanation).toBeHidden();
  await shield.press("Enter");
  await expect(explanation).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shield).toBeFocused();
  await answer.check();
  await dialog.getByRole("button", { name: messages.selector_clear }).click();
  await expect(answer).not.toBeChecked();
  await answer.check();
  await dialog
    .getByRole("button", { name: messages.project_survey_finish_preview })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: messages.authoring_preview, exact: true })
    .click();
  await expect(answer).not.toBeChecked();
});

test("the project survey shows errors on submit and focuses the first invalid field", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page.getByRole("button", { name: messages.survey_add }).click();
  const editor = page.getByRole("dialog");
  const create = editor.getByRole("button", {
    name: messages.project_survey_create,
  });
  const prompt = editor.getByRole("textbox", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  const option = (number: string) =>
    editor.getByRole("textbox", {
      name: m.project_survey_option({ number }),
      exact: true,
    });
  const maximum = editor.getByRole("spinbutton", {
    name: messages.project_survey_limit_max,
  });
  await expect(prompt).not.toHaveAttribute("aria-invalid", "true");
  await create.click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveAccessibleDescription(
    messages.survey_question_text_required,
  );
  await prompt.fill("Where should we plant trees?");
  await option("1").fill("High Street");
  await option("2").fill(" high street ");
  await expect(option("2")).toHaveAccessibleDescription(
    messages.survey_option_duplicate,
  );
  await option("2").fill("Riverside");
  await editor
    .getByRole("button", { name: messages.project_survey_add_option })
    .click();
  await expect(option("3")).toBeFocused();
  await expect(option("3")).not.toHaveAttribute("aria-invalid", "true");
  await editor
    .getByRole("button", { name: messages.authoring_preview })
    .click();
  await expect(option("3")).toBeFocused();
  await expect(option("3")).toHaveAccessibleDescription(
    messages.survey_option_text_required,
  );
  await editor
    .getByRole("button", {
      name: m.project_survey_remove_option({ number: "3" }),
    })
    .click();

  await maximum.fill("3");
  await create.click();
  await expect(maximum).toBeFocused();
  await expect(maximum).toHaveAccessibleDescription(
    new RegExp(RegExp.escape(messages.project_survey_limits_invalid)),
  );
  await maximum.fill("");
  await create.click();
  await expect(editor).toHaveCount(0);

  await page
    .getByRole("button", { name: new RegExp(messages.survey_edit_questions) })
    .click();
  const save = editor.getByRole("button", {
    name: messages.project_survey_save,
    exact: true,
  });
  await maximum.press("-");
  await save.click();
  await expect(maximum).toBeFocused();
  await editor
    .getByRole("button", { name: messages.survey_remove, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(maximum).toHaveAttribute("aria-invalid", "true");
  await maximum.press("Backspace");
  await expect(maximum).not.toHaveAttribute("aria-invalid", "true");
});

test("project survey wording corrections save directly; invalidated answers require confirmation", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page.getByRole("button", { name: messages.survey_add }).click();
  const editor = page.getByRole("dialog");
  await editor
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await editor
    .getByRole("button", { name: messages.project_survey_create })
    .click();
  await expect(editor).toHaveCount(0);
  const edit = page.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  await edit.click();
  const prompt = editor
    .getByRole("textbox", {
      name: m.project_survey_question({ number: "1" }),
      exact: false,
    })
    .first();
  const save = editor.getByRole("button", {
    name: messages.project_survey_save,
    exact: true,
  });
  await prompt.fill("Which age range are you in?");
  await save.click();
  await expect(editor).toHaveCount(0);
  await edit.click();
  await prompt.fill("What is the age range of your oldest child?");
  const invalidate = editor.getByRole("checkbox", {
    name: messages.survey_invalidate_question,
  });
  await expect(invalidate).not.toBeChecked();
  await expect(
    editor.getByRole("checkbox", { name: messages.survey_invalidate_option }),
  ).toHaveCount(0);
  for (const action of [messages.authoring_preview, messages.survey_remove]) {
    const opener = editor.getByRole("button", { name: action, exact: true });
    await opener.click();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
    await expect(prompt).toHaveValue(
      "What is the age range of your oldest child?",
    );
  }
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  await invalidate.check();
  await save.click();
  await expect(
    editor.getByText(messages.project_survey_review_confirm_description),
  ).toBeVisible();
  await editor
    .getByRole("button", { name: messages.project_survey_back, exact: true })
    .click();
  await expect(invalidate).toBeChecked();
  await expect(prompt).toHaveValue(
    "What is the age range of your oldest child?",
  );
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(before);
  await save.click();
  await editor
    .getByRole("button", {
      name: messages.project_survey_review_confirm_save,
      exact: true,
    })
    .click();
  await expect(editor).toHaveCount(0);
  await page.reload();
  await edit.click();
  await expect(prompt).toHaveValue(
    "What is the age range of your oldest child?",
  );
  await expect(invalidate).toHaveCount(0);
});

test("activity settings links to the project survey and protects nested activity survey edits", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  const activityLink = page
    .getByRole("link")
    .filter({ hasText: "Where do we agree on a greener neighbourhood?" });
  await activityLink.click();
  const openSettings = page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_title });
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
    exact: true,
  });
  const activityName = settings.getByRole("textbox", {
    name: messages.conversation_settings_name,
  });
  await openSettings.click();
  const activityUrl = page.url();
  const projectSurvey = settings.getByRole("region", {
    name: messages.project_survey_heading,
  });
  const projectLink = projectSurvey.getByRole("link");
  const previewProject = projectSurvey.getByRole("button", {
    name: messages.authoring_preview,
  });
  await expect(projectLink).toContainText(messages.survey_empty);
  await expect(previewProject).toHaveCount(0);
  await projectLink.click();
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(/\/project\/[^/#?]+#project-survey$/);
  await page.getByRole("button", { name: messages.survey_add }).click();
  const editor = page.getByRole("dialog").last();
  await editor
    .getByRole("button", { name: messages.project_survey_age, exact: true })
    .click();
  await editor
    .getByRole("button", { name: messages.project_survey_create, exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await activityLink.click();
  await openSettings.click();
  await expect(
    settings.getByText(messages.project_survey_age_prompt, { exact: true }),
  ).toHaveCount(0);
  await expect(projectLink).toContainText(
    m.project_survey_one_question({ count: "1" }),
  );
  await activityName.fill("Saved before leaving");
  await projectLink.click();
  const leave = settingsLeavePrompt(page);
  const saveAndLeave = leave.getByRole("button", {
    name: messages.conversation_settings_save,
  });
  const savedProjectState = await page.evaluate((key) => {
    const saved = sessionStorage.getItem(key);
    if (saved === null) throw new Error("Missing project");
    sessionStorage.setItem(key, "{");
    return saved;
  }, storageKey);
  await saveAndLeave.click();
  await confirmActivityEdit(page);
  await expect(leave.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(activityUrl);
  await page.evaluate(
    ({ key, saved }) => {
      sessionStorage.setItem(key, saved);
    },
    { key: storageKey, saved: savedProjectState },
  );
  await saveAndLeave.click();
  await confirmActivityEdit(page);
  await expect(page).toHaveURL(/\/project\/[^/#?]+#project-survey$/);
  await expect(
    page.getByRole("heading", { name: messages.project_survey_heading }),
  ).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(activityUrl);
  await openSettings.click();
  await expect(activityName).toHaveValue("Saved before leaving");
  await activityName.fill("Unsaved activity name");
  await projectLink.click();
  await leave
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(activityName).toHaveValue("Unsaved activity name");
  await previewProject.click();
  const preview = page.getByRole("dialog").filter({
    hasText: messages.project_survey_preview_help,
  });
  await expect(
    preview.getByText(messages.project_survey_age_prompt),
  ).toBeVisible();
  await expect(page).toHaveURL(activityUrl);
  await page.keyboard.press("Escape");
  await expect(previewProject).toBeFocused();
  await expect(activityName).toHaveValue("Unsaved activity name");
  await projectLink.click();
  await leave
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(page).toHaveURL(/#project-survey$/);
  await page.goBack();
  await openSettings.click();
  await expect(activityName).toHaveValue("Saved before leaving");
  const editActivity = settings.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  await expect(editActivity).toHaveCount(1);
  await activityName.fill("Unsaved activity name");
  await editActivity.click();
  const surveyEditor = page.getByRole("dialog", {
    name: messages.activity_survey_title,
    exact: true,
  });
  const question = surveyEditor.getByRole("textbox", {
    name: m.project_survey_question({ number: "1" }),
  });
  await expect(question).toHaveValue(
    "How do you usually reach the high street?",
  );
  await question.fill("Unsaved survey question");
  await page.evaluate(() => {
    history.back();
  });
  await confirmDiscard(page);
  await expect(surveyEditor).toHaveCount(0);
  await leave
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(activityName).toHaveValue("Unsaved activity name");
  await expect(page).toHaveURL(activityUrl);
});

test("the stored four-ballot Riverside capture serves all saved rankings to both audiences", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/projects");
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: messages.project_mock_default_project }),
  ).toBeVisible();
  const saved = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  if (!saved) throw new Error("Missing local workspace");
  const stored = z
    .looseObject({
      defaultProjectSlug: z.string(),
      projects: z.array(z.looseObject({ projectSlug: z.string() })),
      polisExampleConversationId: z.uuid(),
      conversations: z.array(
        z.looseObject({
          id: z.uuid(),
          sampleQvSeedIds: z.array(z.string()).optional(),
          setup: z.looseObject({ title: z.string() }),
        }),
      ),
    })
    .parse(JSON.parse(saved));
  const qv = stored.conversations.find((row) => row.sampleQvSeedIds);
  if (!qv) throw new Error("Missing Riverside QV");
  const projectQuestions = [
    "a school",
    "a park",
    "the library",
    "the weekend market",
    "the station",
    "the river crossing",
  ].map((destination) => ({
    id: crypto.randomUUID(),
    multiple: false,
    required: false,
    prompt: `When travelling through Riverside to reach ${destination}, which kind of route works best for you or the people you travel with?`,
    options: ["The most direct route", "The quietest route"].map((label) => ({
      id: crypto.randomUUID(),
      label,
    })),
  }));
  const mapping = stored.conversations.find(
    (row) => row.id === stored.polisExampleConversationId,
  );
  if (!mapping) throw new Error("Missing Riverside Mapping");
  const options = [
    {
      id: crypto.randomUUID(),
      label: "Mapping groups",
      sources: [
        { kind: "mapping", conversationId: stored.polisExampleConversationId },
        {
          kind: "activitySurvey",
          questionId: "eb3ec506-3efa-4af8-ae0c-78bb90f42394",
          version: 1,
        },
        ...projectQuestions.map((q) => ({
          kind: "projectSurvey",
          questionId: q.id,
          version: 1,
        })),
      ],
    },
    {
      id: crypto.randomUUID(),
      label: "Former source",
      sources: [{ kind: "mapping", conversationId: crypto.randomUUID() }],
    },
    {
      id: crypto.randomUUID(),
      label: "Travel survey",
      sources: [
        {
          kind: "linkedMappingSurvey",
          conversationId: mapping.id,
          questionId: "8A014982-FD90-4F67-9ED1-8044D271F0EA",
          version: 1,
        },
      ],
    },
    {
      id: crypto.randomUUID(),
      label: "Mapping only",
      sources: [{ kind: "mapping", conversationId: mapping.id }],
    },
  ];
  await page.evaluate(
    ({ key, value }) => {
      sessionStorage.setItem(key, value);
    },
    {
      key: storageKey,
      value: JSON.stringify({
        ...stored,
        projects: stored.projects.map((row) =>
          row.projectSlug === stored.defaultProjectSlug
            ? { ...row, survey: { questions: projectQuestions } }
            : row,
        ),
        qvMappingCaptureIdentified: undefined,
        conversations: stored.conversations.map((row) =>
          row !== qv
            ? row
            : {
                ...qv,
                sampleQvCapture: undefined,
                sampleQvMappingId: mapping.id,
                linkedConversation: {
                  sourceId: mapping.id,
                  selection: "all",
                  selectedIds: [],
                  reviews: [],
                  closeSourceOnPublish: false,
                },
                linkedSourceAtPublish: {
                  id: mapping.id,
                  title: mapping.setup.title,
                  conversationType: "polis",
                  status: "open",
                  contributions: [],
                },
                setup: {
                  ...qv.setup,
                  rankingConfig: {
                    enabled: true,
                    options,
                    defaultOptionId: options[1].id,
                  },
                },
              },
        ),
      }),
    },
  );
  const community = page.getByRole("region", {
    name: messages.comparison_analysis_community,
    exact: true,
  });
  const select = community.getByRole("combobox");
  const project = stored.defaultProjectSlug;
  const travel = "How do you usually reach the high street?";
  for (const audience of ["facilitator", "participant"]) {
    await page.setViewportSize(
      audience === "facilitator"
        ? { width: 1280, height: 800 }
        : { width: 360, height: 640 },
    );
    if (audience === "participant")
      await page.goto(`/participate/${project}/activity/${qv.id}?from=history`);
    else {
      await page.goto(`/project/${project}/draft/${qv.id}?tab=analysis`);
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
        .getByRole("button", { name: `${messages.plural_edit}: Travel survey` })
        .click();
      const edit = page.getByRole("dialog", {
        name: messages.plural_edit,
        exact: true,
      });
      const linkedStep = edit.getByRole("button", {
        name: messages.plural_linked_survey,
        exact: true,
      });
      await linkedStep.click();
      const picker = page.getByRole("dialog", {
        name: messages.plural_linked_survey,
        exact: true,
      });
      await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(
        1,
      );
      await picker
        .getByRole("button", { name: messages.plural_clear_whole_survey })
        .click();
      await page.keyboard.press("Escape");
      await linkedStep.click();
      await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(
        0,
      );
      await picker.getByRole("checkbox", { name: travel }).check();
      await page.keyboard.press("Escape");
      await edit
        .getByRole("button", {
          name: messages.conversation_settings_save,
          exact: true,
        })
        .click();
      await settings
        .getByRole("button", {
          name: messages.conversation_settings_save_activity,
        })
        .click();
      await page
        .getByRole("switch", {
          name: m.linked_create_close_source({ title: mapping.setup.title }),
        })
        .uncheck();
      await confirmActivityEdit(page);
      await expect(settings).toHaveCount(0);
      await expect(
        page.getByText(
          m.qv_analysis_totals({ participants: "4", statements: "5" }),
        ),
      ).toBeVisible();
    }
    await page
      .getByRole("button", {
        name: messages.comparison_analysis_community,
        exact: true,
      })
      .click();
    await expect(select).toHaveText("Former source");
    const mixed = community
      .getByRole("listitem")
      .filter({ hasText: "Add a shaded play area" });
    const empty = community
      .getByRole("listitem")
      .filter({ hasText: "Make the riverside footpath" });
    async function checkUnadjustedVotes() {
      await expect(mixed).toContainText(m.qv_analysis_support({ count: "1" }));
      await expect(mixed).toContainText(
        m.qv_analysis_opposition({ count: "1" }),
      );
      await expect(empty).toContainText(m.qv_analysis_support({ count: "0" }));
      await expect(empty).toContainText(
        m.qv_analysis_opposition({ count: "0" }),
      );
    }
    await checkUnadjustedVotes();
    const first = community.getByRole("listitem").first();
    await expect(first).toContainText(m.plural_score({ score: "+3.61" }));
    await expect(
      community.getByText(messages.plural_score_heading, { exact: true }),
    ).toHaveCount(0);
    await expect(first.getByText("+3.61", { exact: true })).toBeVisible();
    await expect(first).toContainText(m.qv_analysis_support({ count: "7" }));
    await expect(first).toContainText(m.qv_analysis_opposition({ count: "0" }));
    const sources = community.getByRole("button", {
      name: messages.plural_ranking_sources,
      exact: true,
    });
    const details = page.getByRole("dialog", {
      name: messages.plural_ranking_sources,
      exact: true,
    });
    await sources.press("Enter");
    await expect(
      details.getByText(messages.plural_source_unavailable),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sources).toBeFocused();
    await select.click();
    await page.getByRole("option", { name: /Mapping groups/ }).click();
    await expect(first).toContainText(m.plural_score({ score: "+6.08" }));
    await checkUnadjustedVotes();
    await expect(first).toContainText(m.qv_analysis_support({ count: "7" }));
    await expect(first).toContainText(m.qv_analysis_opposition({ count: "0" }));
    await expect(community).not.toContainText(projectQuestions[0].prompt);
    await sources.click();
    for (const heading of [
      messages.plural_project_questions,
      messages.plural_this_survey,
      messages.plural_opinion_groups,
    ])
      await expect(
        details.getByRole("heading", { name: heading, exact: true }),
      ).toBeVisible();
    await expect(
      details.getByText(messages.project_survey_location_prompt, {
        exact: true,
      }),
    ).toBeVisible();
    for (const q of projectQuestions)
      await expect(details.getByText(q.prompt, { exact: true })).toHaveCount(1);
    await expect(details).toBeInViewport({ ratio: 0.99 });
    const scrollBody = details.locator("[data-dialog-scroll-body]");
    expect(
      await scrollBody.evaluate((el) =>
        Array.from(el.querySelectorAll("*"))
          .filter(
            (child) =>
              child.getBoundingClientRect().right >
              el.getBoundingClientRect().right + 1,
          )
          .map((child) => child.tagName)
          .slice(0, 8),
      ),
    ).toEqual([]);
    const filter = details.getByRole("searchbox");
    await filter.fill("weekend market");
    await expect(details.getByRole("listitem")).toHaveCount(1);
    await filter.press("Tab");
    const projectQuestion = projectQuestions[3];
    if (audience === "participant") {
      const read = details.getByRole("button", {
        name: projectQuestion.prompt,
      });
      await expect(read).toBeFocused();
      await read.press("Enter");
      await expect(
        details.getByText(messages.participant_survey_manage_unanswered),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(read).toBeFocused();
    } else {
      const link = details.getByRole("link", { name: projectQuestion.prompt });
      await expect(link).toBeFocused();
      await link.press("Enter");
      const editor = page.getByRole("dialog", {
        name: messages.project_survey_heading,
      });
      await expect(editor).toBeVisible();
      await expect(page.locator(":focus")).toHaveValue(projectQuestion.prompt);
      await page.goBack();
      await select.click();
      await page.getByRole("option", { name: /Mapping groups/ }).click();
      await sources.click();
      const local = details.getByRole("link", {
        name: messages.project_survey_location_prompt,
      });
      await local.click();
      await expect(
        page
          .getByRole("dialog", { name: messages.authoring_preview })
          .getByText(messages.project_survey_location_prompt),
      ).toBeVisible();
      await page.goBack();
      await select.click();
      await page.getByRole("option", { name: /Mapping groups/ }).click();
      await sources.click();
    }
    await filter.fill("");
    const mappingPage =
      audience === "participant"
        ? `/participate/${project}/activity/${mapping.id}`
        : `/project/${project}/draft/${mapping.id}`;
    const mappingRow = details.getByRole("button", {
      name: mapping.setup.title,
      exact: true,
    });
    await mappingRow.press("Enter");
    await expect(
      details.getByRole("heading", { name: mapping.setup.title }),
    ).toBeFocused();
    await expect(
      details.getByText("Practical planners", { exact: true }),
    ).toBeVisible();
    await expect(details.getByText("60 (38%)", { exact: true })).toHaveCount(2);
    await expect(
      details.getByText(/this source identified a group/i),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(mappingRow).toBeFocused();
    await mappingRow.click();
    const toMapping = details.getByRole("link", {
      name: messages.plural_open_mapping,
    });
    const originUrl = page.url();
    await expect(toMapping).toHaveAttribute(
      "href",
      `${mappingPage}?tab=analysis`,
    );
    await toMapping.click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === mappingPage &&
        url.searchParams.get("tab") === "analysis",
    );
    await expect(
      page.getByRole("tab", {
        name: messages.draft_preview_analysis,
        exact: true,
      }),
    ).toHaveAttribute("aria-selected", "true");
    if (audience === "participant") {
      await page
        .getByRole("button", {
          name: messages.polis_analysis_survey,
          exact: true,
        })
        .click();
      await page
        .getByRole("button", {
          name: messages.participant_survey_complete,
          exact: true,
        })
        .click();
      const survey = page.getByRole("dialog");
      const next = survey.getByRole("button", {
        name: messages.authoring_next,
        exact: true,
      });
      for (const q of projectQuestions) {
        await expect(
          survey.getByRole("group", { name: q.prompt }),
        ).toBeVisible();
        await next.click(); // Submit explicit skips, not synthetic memberships.
      }
      await survey.getByRole("radio", { name: "By public transport" }).check();
      await next.click();
      for (let i = 0; i < 3; i++) await next.click();
      await expect(survey).toHaveCount(0);
    }
    {
      await page
        .getByRole("banner")
        .getByRole("link", {
          name: messages.participant_activity_back,
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(originUrl);
      await expect(select).toHaveText("Mapping groups");
      await page.goForward();
      await expect(page).toHaveURL(new RegExp(mapping.id));
      await expect(
        page.getByRole("tab", {
          name: messages.draft_preview_analysis,
          exact: true,
        }),
      ).toHaveAttribute("aria-selected", "true");
    }
    await page.goBack();
    await expect(page).toHaveURL(originUrl);
    await expect(select).toHaveText("Mapping groups");
    await select.click();
    await page.getByRole("option", { name: "Travel survey" }).click();
    await expect(first).toContainText(m.plural_score({ score: "+4.93" }));
    await sources.click();
    await expect(
      details.getByRole("heading", { name: messages.plural_linked_survey }),
    ).toBeVisible();
    if (audience === "facilitator") {
      await details.getByRole("link", { name: travel }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === mappingPage &&
          url.searchParams.has("surveyQuestion"),
      );
      await expect(
        page.getByRole("dialog", {
          name: messages.activity_survey_title,
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator(":focus")).toHaveValue(travel);
      await page.goBack();
    } else {
      await details.getByRole("button", { name: travel }).click();
      await expect(
        details.getByText("By public transport", { exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(sources).toBeFocused();
      await select.click();
      await page.getByRole("option", { name: /Mapping groups/ }).click();
      await sources.click();
      await details
        .getByRole("button", { name: projectQuestions[3].prompt })
        .click();
      await expect(
        details.getByText(messages.participant_survey_manage_skipped, {
          exact: true,
        }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
    await page
      .getByRole("button", {
        name: messages.comparison_analysis_community,
        exact: true,
      })
      .click();
    await select.click();
    await page.getByRole("option", { name: messages.plural_raw }).click();
    await expect(first).not.toContainText("+6.08");
    await expect(first).toContainText(m.qv_analysis_support({ count: "7" }));
    await expect(first).toContainText(m.qv_analysis_opposition({ count: "0" }));
    await expect(sources).toHaveCount(0);
    await checkUnadjustedVotes();
    await community
      .getByRole("button", {
        name: m.analysis_learn_more_about({ topic: messages.plural_voting }),
      })
      .press("Enter");
    const help = page.getByRole("dialog", {
      name: messages.plural_voting,
      exact: true,
    });
    await expect(help.getByText(messages.plural_help_intro)).toBeVisible();
    await help
      .getByRole("button", { name: messages.comparison_analysis_scoring })
      .press("Space");
    await expect(help.getByText(messages.plural_help_score)).toBeVisible();
    await page.keyboard.press("Escape");
  }
  // Repeat on the larger capture. Changing the served preference alone must
  // not relabel Closing's Workshop groups with the latest frame's members.
  const liveTravelScores: string[] = [];
  for (const { mode, listed } of [
    { mode: "closing", listed: true },
    { mode: "live", listed: true },
    { mode: "closing", listed: false },
    { mode: "live", listed: false },
  ] as const) {
    const state = z
      .looseObject({
        conversations: z.array(
          z.looseObject({
            id: z.uuid(),
            settings: z.looseObject({}).optional(),
          }),
        ),
      })
      .parse(
        JSON.parse(
          (await page.evaluate(
            (key) => sessionStorage.getItem(key),
            storageKey,
          )) ?? "{}",
        ),
      );
    const value = JSON.stringify({
      ...state,
      conversations: state.conversations.map((row) =>
        row.id === qv.id
          ? {
              ...row,
              sampleQvCapture: "riverside-groups",
              closedResultInputMode: mode,
            }
          : row.id === mapping.id
            ? {
                ...row,
                settings: {
                  ...row.settings,
                  preferredOpinionGroupCount: 2,
                  isIndexed: listed,
                },
              }
            : row,
      ),
    });
    await page.evaluate(
      ({ key, value }) => {
        sessionStorage.setItem(key, value);
      },
      { key: storageKey, value },
    );
    await page.goto(`/participate/${project}/activity/${qv.id}?tab=analysis`);
    await select.click();
    await page.getByRole("option", { name: "Mapping only" }).click();
    if (!listed) {
      for (const label of ["Mapping only", "Travel survey"]) {
        await select.click();
        await page.getByRole("option", { name: label }).click();
        // Redacting source details must not recalculate a different ranking.
        if (mode === "live" && label === "Travel survey")
          await expect(community.getByRole("listitem")).toHaveText(
            liveTravelScores,
          );
        await expect(
          community.getByRole("heading", {
            name: messages.plural_group_coverage,
          }),
        ).toHaveCount(0);
        await community
          .getByRole("button", {
            name: messages.plural_ranking_sources,
            exact: true,
          })
          .click();
        const dialog = page.getByRole("dialog", {
          name: messages.plural_ranking_sources,
        });
        await expect(
          dialog.getByText(messages.plural_source_unavailable),
        ).toBeVisible();
        await expect(dialog.getByRole("link")).toHaveCount(0);
        await expect(dialog).not.toContainText(
          /this source identified a group|Green advocates|reach the high street/i,
        );
        await page.keyboard.press("Escape");
      }
      continue;
    }
    await expect(community).toContainText(
      m.plural_overlap_single({ count: "6", total: "12" }),
    );
    await community
      .getByRole("button", {
        name: messages.plural_ranking_sources,
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: messages.plural_ranking_sources,
    });
    await dialog.getByRole("button", { name: mapping.setup.title }).click();
    await expect(
      dialog.getByText(m.plural_source_overlap({ count: "6", total: "12" })),
    ).toBeVisible();
    await expect(
      dialog.getByText(
        mode === "closing"
          ? "Practical planners"
          : "Access and trial supporters",
      ),
    ).toBeVisible();
    await expect(
      dialog.getByText(mode === "closing" ? "40 (25%)" : "180 (58%)", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText(
        m.polis_controls_checkpoint_status({
          checkpoint: mode === "closing" ? "Workshop" : "Latest",
        }),
      ),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await select.click();
    await page.getByRole("option", { name: "Travel survey" }).click();
    await expect(community).toContainText(
      m.plural_overlap_single({ count: "7", total: "12" }),
    );
    if (mode === "live")
      liveTravelScores.push(
        ...(await community.getByRole("listitem").allTextContents()),
      );
  }
  // A copied analysis URL has no trusted origin entry. Its native Back
  // affordance leads to this Mapping's own project, not the last ranking.
  await page.goto(
    `/participate/${project}/activity/${mapping.id}?tab=analysis`,
  );
  const parent = page
    .getByRole("banner")
    .getByRole("link", { name: new RegExp(messages.app_nav_back_project) });
  await expect(parent).toHaveAttribute("href", `/participate/${project}`);
  await parent.click();
  await expect(page).toHaveURL(
    (url) => url.pathname === `/participate/${project}`,
  );
  // The portable public demo must use its own capture and source catalog,
  // even in a tab with a customized private Riverside workspace.
  await page.goto("/participate/riverside-demo");
  await page
    .getByRole("link", { name: messages.draft_preview_qv, exact: true })
    .click();
  await expect(select).toHaveText(messages.project_survey_age);
  await expect(community).toContainText(
    m.plural_overlap_single({ count: "5", total: "12" }),
  );
  await community
    .getByRole("button", { name: messages.plural_ranking_sources, exact: true })
    .click();
  const publicSources = page.getByRole("dialog", {
    name: messages.plural_ranking_sources,
  });
  await expect(publicSources.getByRole("listitem")).toHaveCount(1);
  await publicSources
    .getByRole("button", { name: messages.project_survey_age_prompt })
    .click();
  await expect(
    publicSources.getByText(messages.participant_survey_manage_unanswered),
  ).toBeVisible();
  await expect(
    publicSources.getByText(
      m.plural_source_overlap({ count: "5", total: "12" }),
    ),
  ).toBeVisible();
});

test("closed QV edits change the community default without changing the ballot settings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1337, height: 839 });
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await main
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_qv })
    .click();
  await expect(page).toHaveURL(/\/draft\/[^/]+$/);
  const facilitator = new URL(page.url());
  const participant = facilitator.pathname
    .replace("/project/", "/participate/")
    .replace("/draft/", "/activity/");
  await page.goto(participant);
  const community = page.getByRole("region", {
    name: messages.comparison_analysis_community,
    exact: true,
  });
  const personal = page.getByRole("region", {
    name: messages.comparison_analysis_personal,
    exact: true,
  });
  const select = community.getByRole("combobox", {
    name: messages.comparison_analysis_community,
  });
  await expect(select).toHaveText(messages.project_survey_age);
  const pluralHelp = page.getByRole("dialog", {
    name: messages.plural_voting,
    exact: true,
  });
  const helpName = m.analysis_learn_more_about({
    topic: messages.plural_voting,
  });
  await community.getByRole("button", { name: helpName }).click();
  await expect(pluralHelp.getByText(messages.plural_help_intro)).toBeVisible();
  const example = pluralHelp.getByRole("table", {
    name: messages.plural_example_groups,
  });
  await expect(example.getByRole("row").nth(1).getByRole("cell")).toHaveText([
    "+2",
    "+1.41",
  ]);
  await expect(example.getByRole("row").nth(2).getByRole("cell")).toHaveText([
    "+2",
    "+2.00",
  ]);
  const scoring = pluralHelp.getByRole("button", {
    name: messages.comparison_analysis_scoring,
  });
  await expect(scoring).toHaveAttribute("aria-expanded", "false");
  await scoring.press("Enter");
  await expect(pluralHelp.getByText(messages.plural_help_score)).toBeVisible();
  await expect(
    pluralHelp.getByRole("link", { name: messages.plural_research_paper }),
  ).toHaveAttribute("href", "https://doi.org/10.2139/ssrn.4311507");
  await expect(
    pluralHelp.getByRole("link", { name: messages.plural_reference_code }),
  ).toHaveAttribute(
    "href",
    "https://github.com/Jmiller4/plural-qf/blob/d88292d/pluralqf.py#L7-L32",
  );
  await pluralHelp
    .getByRole("button", { name: messages.plural_sources })
    .press("Space");
  await expect(
    pluralHelp.getByText(messages.plural_help_memberships),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(community).toContainText(
    m.plural_overlap_single({ count: "5", total: "12" }),
  );
  await expect(community.getByRole("listitem").first()).toContainText(
    "Keep the public library open on Sundays.",
  );
  const personalBefore = await personal.innerText();
  await select.click();
  const publishedOption = page.getByRole("option", {
    name: new RegExp(messages.project_survey_age),
  });
  await expect(publishedOption).not.toContainText(
    messages.project_survey_age_prompt,
  );
  await expect(
    publishedOption.getByRole("img", { name: messages.plural_default }),
  ).toBeVisible();
  await page.getByRole("option", { name: messages.plural_raw }).click();
  await expect(community.getByRole("listitem").first()).toContainText(
    "Build a protected cycle lane",
  );
  await expect(personal).toHaveText(personalBefore);
  await page.goto(facilitator.href);
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_title })
    .click();
  const dialog = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  await expect(
    dialog.getByRole("switch", { name: messages.authoring_opposition }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: helpName }).click();
  await pluralHelp
    .getByRole("button", { name: messages.plural_sources })
    .click();
  await expect(
    pluralHelp.getByText(messages.plural_closing_groups_help),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await dialog
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  const name = "Location only";
  const addRanking = page.getByRole("dialog", {
    name: messages.plural_add,
    exact: true,
  });
  const rankingName = addRanking.getByRole("textbox", {
    name: messages.plural_option_name,
  });
  const makeDefault = addRanking.getByRole("button", {
    name: messages.plural_make_default,
  });
  await expect(rankingName).toBeFocused();
  await expect(makeDefault).toBeInViewport({ ratio: 1 });
  await expect(makeDefault).toHaveAttribute("aria-pressed", "true");
  await rankingName.fill(name);
  const activityQuestions = page.getByRole("dialog", {
    name: messages.plural_this_survey,
    exact: true,
  });
  await expect(
    addRanking.getByRole("button", {
      name: messages.participant_survey_project_questions,
    }),
  ).toHaveAccessibleDescription(messages.plural_no_survey);
  const activityStep = addRanking.getByRole("button", {
    name: messages.plural_this_survey,
  });
  const editorHelp = addRanking.getByRole("button", { name: helpName });
  const openOverlays = page.locator("[data-dialog-overlay][data-state=open]");
  const editorDepth = await openOverlays.count();
  await activityStep.click();
  await expect(
    activityQuestions.getByRole("button", { name: helpName }),
  ).toHaveCount(0);
  const age = activityQuestions.getByRole("checkbox", {
    name: messages.project_survey_age_prompt,
  });
  const location = activityQuestions.getByRole("checkbox", {
    name: messages.project_survey_location_prompt,
  });
  await expect(age).toBeChecked();
  await expect(location).toBeChecked();
  const selectSurvey = activityQuestions.getByRole("button", {
    name: messages.plural_select_whole_survey,
  });
  const clearSurvey = activityQuestions.getByRole("button", {
    name: messages.plural_clear_whole_survey,
  });
  await expect(selectSurvey).toBeDisabled();
  await location.uncheck();
  await expect(selectSurvey).toBeEnabled();
  await clearSurvey.click();
  await page.keyboard.press("Escape");
  await activityStep.click();
  await expect(age).not.toBeChecked();
  await expect(location).not.toBeChecked();
  await expect(clearSurvey).toBeDisabled();
  await activityQuestions
    .getByRole("searchbox")
    .fill(messages.project_survey_age_prompt);
  await selectSurvey.click();
  await expect(selectSurvey).toBeDisabled();
  await expect(clearSurvey).toBeEnabled();
  await activityQuestions
    .getByRole("button", { name: messages.plural_clear_search })
    .click();
  await expect(age).toBeChecked();
  await expect(location).toBeChecked();
  await location.uncheck();
  const conflict = activityQuestions.getByText(
    m.plural_source_conflict({ name: messages.project_survey_age }),
  );
  await expect(conflict).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(activityStep).toBeFocused();
  for (const dismiss of [
    () => page.keyboard.press("Escape"),
    () =>
      pluralHelp
        .getByRole("button", { name: messages.help_dialog_done })
        .press("Enter"),
    () =>
      pluralHelp
        .getByRole("button", { name: messages.workspace_dialog_close })
        .click(),
    () => openOverlays.last().click({ position: { x: 2, y: 2 } }),
  ]) {
    await editorHelp.press("Enter");
    await expect(example).toBeVisible();
    await expect(openOverlays).toHaveCount(editorDepth);
    await expect(
      pluralHelp.getByRole("button", { name: messages.plural_back_to_ranking }),
    ).toBeFocused();
    await dismiss();
    await expect(editorHelp).toBeFocused();
    await expect(rankingName).toHaveValue(name);
    await expect(addRanking.getByRole("status")).toHaveText(
      m.plural_source_conflict({ name: messages.project_survey_age }),
    );
  }
  await addRanking
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  await expect(rankingName).toHaveValue(name);
  await expect(makeDefault).toHaveAttribute("aria-pressed", "true");
  await activityStep.click();
  await location.focus();
  await page.keyboard.press("Space");
  await expect(location).toBeChecked();
  await expect(conflict).toHaveCount(0);
  await age.uncheck();
  await expect(
    activityQuestions.getByRole("checkbox", { checked: true }),
  ).toHaveCount(1);
  await activityQuestions
    .getByRole("button", { name: messages.plural_back_to_ranking })
    .click();
  await addRanking
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  await expect(addRanking).toHaveCount(0);
  const defaultRanking = dialog.getByRole("button", {
    pressed: true,
    name: `${messages.plural_default}: ${name}`,
  });
  await expect(defaultRanking).toBeVisible();
  await dialog
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  await expect(makeDefault).toHaveAttribute("aria-pressed", "true");
  await makeDefault.click();
  await addRanking
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(defaultRanking).toBeVisible();
  await dialog
    .getByRole("button", {
      name: m.selector_remove_selection({ name: messages.project_survey_age }),
    })
    .click();
  await expect(defaultRanking).toBeFocused();
  await dialog
    .getByRole("button", { name: messages.conversation_settings_save_activity })
    .click();
  await confirmActivityEdit(page);
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const edit = main.getByRole("button", {
    name: `${messages.plural_edit}: ${name}`,
  });
  await edit.click();
  const editor = page.getByRole("dialog", {
    name: messages.plural_edit,
    exact: true,
  });
  const editActivityStep = editor.getByRole("button", {
    name: messages.plural_this_survey,
  });
  await expect(
    editor.getByRole("button", { name: messages.plural_make_default }),
  ).toHaveAttribute("aria-pressed", "true");
  await editActivityStep.click();
  await expect(location).toBeChecked();
  await expect(age).not.toBeChecked();
  await age.check();
  await page.keyboard.press("Escape");
  await expect(editActivityStep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await page.goto(participant);
  await expect(select).toHaveText(name);
  await select.click();
  const configuredRanking = page.getByRole("option", {
    name: new RegExp(name),
  });
  await expect(configuredRanking).toBeEnabled();
  await expect(
    configuredRanking.getByRole("img", { name: messages.plural_default }),
  ).toBeVisible();
  await page.goto(facilitator.href);
  const toggle = main.getByRole("switch", { name: messages.plural_voting });
  await expect(toggle).toBeChecked();
  await toggle.click();
  const save = page.getByRole("button", {
    name: messages.conversation_settings_save,
    exact: true,
  });
  await save.click();
  await confirmActivityEdit(page);
  await expect(save).toHaveCount(0);
  await page.goto(participant);
  await expect(community.getByRole("listitem").first()).toContainText(
    "Build a protected cycle lane",
  );
  await expect(select).toHaveCount(0);
  await page.goto(facilitator.href);
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(
    main.getByRole("button", {
      name: `${messages.plural_default}: ${name}`,
      pressed: true,
    }),
  ).toBeVisible();
  await save.click();
  await confirmActivityEdit(page);
  await expect(save).toHaveCount(0);
  await page.goto(participant);
  await expect(select).toHaveText(name);
});

test("saving Plural Voting settings lets the facilitator review and confirm Mapping closure", async ({
  page,
}) => {
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  const projectUrl = page.url();
  await main
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_qv })
    .click();
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_title })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
    exact: true,
  });
  await settings
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  const editor = page.getByRole("dialog", {
    name: messages.plural_add,
    exact: true,
  });
  await editor
    .getByRole("textbox", { name: messages.plural_option_name })
    .fill("Mapping groups");
  await editor
    .getByRole("button", { name: messages.plural_opinion_groups })
    .click();
  const mappings = page.getByRole("dialog", {
    name: messages.plural_opinion_groups,
    exact: true,
  });
  const title = "Where do we agree on a greener neighbourhood?";
  await mappings.getByRole("checkbox", { name: title }).check();
  await mappings
    .getByRole("button", { name: messages.plural_back_to_ranking })
    .click();
  await editor
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();

  const save = settings.getByRole("button", {
    name: messages.conversation_settings_save_activity,
  });
  await save.click();
  const closeMapping = page.getByRole("switch", {
    name: m.linked_create_close_source({ title }),
  });
  const confirm = page.getByRole("dialog", {
    name: messages.activity_edit_review_title,
    exact: true,
  });
  await expect(
    confirm.getByText(m.activity_edit_added({ items: "Mapping groups" }), {
      exact: true,
    }),
  ).toBeVisible();
  await expect(closeMapping).toBeChecked();
  await confirm
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(save).toBeVisible();
  await save.click();
  await expect(closeMapping).toBeChecked();
  await confirm
    .getByRole("button", {
      name: messages.conversation_settings_save,
      exact: true,
    })
    .click();
  await expect(settings).toBeHidden();
  await page.goto(projectUrl);
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: title }) });
  await expect(
    card.getByText(messages.conversation_status_closed, { exact: true }),
  ).toBeVisible();
});

test("the first added ranking offers to become default but can leave Raw selected", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 500 });
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await main
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_qv })
    .click();
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_title })
    .click();
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  await settings
    .getByRole("button", {
      name: m.selector_remove_selection({ name: messages.project_survey_age }),
    })
    .click();
  await settings
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  const editor = page.getByRole("dialog", {
    name: messages.plural_add,
    exact: true,
  });
  const makeDefault = editor.getByRole("button", {
    name: messages.plural_make_default,
  });
  await expect(
    editor.getByRole("textbox", { name: messages.plural_option_name }),
  ).toBeFocused();
  await expect(makeDefault).toBeInViewport({ ratio: 1 });
  await expect(makeDefault).toHaveAttribute("aria-pressed", "true");
  await makeDefault.click();
  const name = "Combined questions";
  await editor
    .getByRole("textbox", { name: messages.plural_option_name })
    .fill(name);
  await editor
    .getByRole("button", {
      name: messages.plural_this_survey,
    })
    .click();
  await page
    .getByRole("button", { name: messages.plural_back_to_ranking })
    .click();
  await expect(makeDefault).toHaveAttribute("aria-pressed", "false");
  await editor
    .getByRole("button", { name: messages.plural_add, exact: true })
    .click();
  const selectedStar = (label: string) =>
    settings.getByRole("button", {
      name: `${messages.plural_default}: ${label}`,
      pressed: true,
    });
  const setStar = (label: string) =>
    settings.getByRole("button", {
      name: `${messages.plural_make_default}: ${label}`,
      pressed: false,
    });
  await expect(selectedStar(messages.plural_raw)).toBeVisible();
  await setStar(name).press("Enter");
  await expect(selectedStar(name)).toBeVisible();
  await setStar(messages.plural_raw).click();
  const edit = settings.getByRole("button", {
    name: `${messages.plural_edit}: ${name}`,
  });
  const editDialog = page.getByRole("dialog", {
    name: messages.plural_edit,
    exact: true,
  });
  const editDefault = editDialog.getByRole("button", {
    name: messages.plural_make_default,
  });
  const save = editDialog.getByRole("button", {
    name: messages.conversation_settings_save,
    exact: true,
  });
  await edit.click();
  await expect(editDefault).toHaveAttribute("aria-pressed", "false");
  await editDefault.click();
  await save.click();
  await expect(selectedStar(name)).toBeVisible();
  await edit.click();
  await expect(editDefault).toHaveAttribute("aria-pressed", "true");
  await editDefault.click();
  await save.click();
  await expect(selectedStar(messages.plural_raw)).toBeVisible();
});

test("a closed activity survey opens for viewing without exposing an editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await main
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_qv })
    .click();
  await page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_title })
    .click();
  const activitySurvey = page.getByRole("region", {
    name: messages.activity_survey_title,
  });
  const view = activitySurvey.getByRole("button", {
    name: messages.survey_view,
  });
  await expect(
    activitySurvey.getByText(messages.project_survey_age_prompt),
  ).toHaveCount(0);
  await expect(activitySurvey.getByRole("button")).toHaveCount(1);
  await view.press("Enter");
  const preview = page.getByRole("dialog", {
    name: messages.authoring_preview,
    exact: true,
  });
  await expect(
    preview.getByText(messages.project_survey_age_prompt),
  ).toBeVisible();
  await expect(preview.getByRole("radio", { name: "18–24" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
});

test("activity survey wording changes are staged against the saved questions until Settings is saved", async ({
  page,
}) => {
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await main
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_pairwise })
    .click();
  const openSettings = page
    .getByRole("banner")
    .getByRole("button", { name: messages.conversation_settings_title });
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
    exact: true,
  });
  const editor = page.getByRole("dialog", {
    name: messages.activity_survey_title,
    exact: true,
  });
  const done = editor.getByRole("button", {
    name: messages.authoring_done,
    exact: true,
  });
  const save = settings.getByRole("button", {
    name: messages.conversation_settings_save_activity,
  });
  const edit = settings.getByRole("button", {
    name: new RegExp(messages.survey_edit_questions),
  });
  const firstOption = editor.getByRole("textbox", {
    name: m.project_survey_option({ number: "1" }),
    exact: true,
  });
  const invalidate = editor.getByRole("checkbox", {
    name: messages.survey_invalidate_option,
    exact: true,
  });

  // This scenario starts by adding a new survey, not editing the starter's
  // published question. Remove it through Settings so reload also starts clean.
  await openSettings.click();
  await edit.click();
  const remove = editor.getByRole("button", { name: messages.survey_remove });
  await remove.click();
  await remove.click();
  await save.click();
  await confirmActivityEdit(page);
  await openSettings.click();
  await settings.getByRole("button", { name: messages.survey_add }).click();
  await expect(editor).toHaveAccessibleDescription(
    messages.activity_survey_edit_help,
  );
  await editor
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await expect(invalidate).toHaveCount(0);
  await done.click();
  await save.click();
  await confirmActivityEdit(page);
  await openSettings.click();
  await edit.click();
  const original = await firstOption.inputValue();
  await firstOption.fill("");
  await done.click();
  await expect(firstOption).toBeFocused();
  await expect(firstOption).toHaveAccessibleDescription(
    messages.survey_option_text_required,
  );
  await firstOption.fill("Under 16");
  await expect(invalidate).not.toBeChecked();
  await invalidate.check();
  await firstOption.fill(original);
  await expect(invalidate).toHaveCount(0);
  await firstOption.fill("Under 16");
  await expect(invalidate).not.toBeChecked();
  await invalidate.check();
  await done.click();
  await edit.click();
  await expect(invalidate).toBeChecked();
  await done.click();
  await save.click();
  await confirmActivityEdit(page);
  await expect(settings).toHaveCount(0);
  await openSettings.click();
  await edit.click();
  await expect(firstOption).toHaveValue("Under 16");
  await expect(invalidate).toHaveCount(0);
  await firstOption.fill("Under 18");
  await done.click();
  await settings
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await page
    .getByRole("dialog", { name: messages.editor_discard_title })
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(settings).toHaveCount(0);
  await page.reload();
  await openSettings.click();
  await edit.click();
  await expect(firstOption).toHaveValue("Under 16");
});

test("the project survey automatically switches from inline choices to search at nine options", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page.getByRole("button", { name: messages.survey_add }).click();
  const dialog = page.getByRole("dialog");
  const customQuestion = dialog.getByRole("group", {
    name: m.project_survey_question({ number: "1" }),
    exact: true,
  });
  const required = customQuestion.getByRole("checkbox", {
    name: messages.survey_participant_answer_required,
  });
  await required.check();
  await dialog
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await expect(required).toBeChecked();
  await customQuestion
    .getByRole("button", {
      name: m.project_survey_remove_question({ number: "1" }),
    })
    .click();
  const preview = dialog.getByRole("button", {
    name: messages.authoring_preview,
    exact: true,
  });
  await preview.click();
  await expect(dialog.getByRole("radio")).toHaveCount(8);
  await dialog
    .getByRole("button", { name: messages.project_survey_finish_preview })
    .click();
  await dialog
    .getByRole("button", { name: messages.project_survey_add_option })
    .click();
  await dialog
    .getByRole("textbox", { name: m.project_survey_option({ number: "9" }) })
    .fill("Not listed");
  await required.check();
  await preview.click();
  const search = dialog.getByRole("combobox");
  await dialog
    .getByRole("button", { name: messages.project_survey_finish_preview })
    .click();
  await expect(search).toBeFocused();
  await expect(search).toHaveAccessibleDescription(
    messages.project_survey_choose_one,
  );
  await search.fill("listed");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: "Not listed" }).click();
  await expect(search).toHaveValue("Not listed");
});

for (const device of ["desktop", "mobile"] as const) {
  test(`closed QV preview opens on the participant ballot with the ${device} layout`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/projects");
    const project = page
      .getByRole("main")
      .getByRole("link", { name: messages.project_mock_default_project });
    const href = await project.getAttribute("href");
    if (!href?.startsWith("/project/")) throw new Error("Missing project link");
    await project.click();
    await page
      .getByRole("main")
      .getByRole("link")
      .filter({ hasText: messages.draft_preview_qv })
      .click();
    await page
      .getByRole("banner")
      .getByRole("button", { name: messages.activity_preview_title })
      .click();
    const dialog = page.getByRole("dialog", {
      name: messages.activity_preview_title,
    });
    await dialog
      .getByRole("radio", { name: messages[`activity_preview_${device}`] })
      .click();
    const frame = dialog.locator("iframe");
    const preview = frame.contentFrame().locator("body");

    async function ballotLayout(root: Locator) {
      await expect(
        root.getByRole("tab", { name: messages.app_nav_participate }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        root.getByRole("button", { name: messages.project_create_credits }),
      ).toBeVisible();
      const ballot = root.getByRole("region", {
        name: messages.draft_preview_qv,
      });
      await expect(
        ballot.getByRole("button", { name: messages.participant_qv_submit }),
      ).toBeDisabled();
      const heading = root.getByRole("heading", {
        name: messages.draft_preview_qv,
        level: 1,
      });
      const coverAndBadgesHeight = await heading.evaluate(async (element) => {
        await document.fonts.ready;
        const header = element.closest("header");
        if (!header) throw new Error("Missing participant header");
        return (
          element.getBoundingClientRect().top -
          header.getBoundingClientRect().top
        );
      });
      const [titleBox, ballotBox] = await Promise.all([
        heading.boundingBox(),
        ballot.boundingBox(),
      ]);
      if (!titleBox || !ballotBox)
        throw new Error("Missing participant ballot");
      // The outer toolbars differ. Within the page, the header and the ballot
      // should use the same available width, insets, and vertical spacing.
      return {
        coverAndBadgesHeight,
        titleWidth: titleBox.width,
        ballotWidth: ballotBox.width,
        titleToBallot: ballotBox.y - titleBox.y,
      };
    }

    const practice = await ballotLayout(preview);
    const credits = preview.getByRole("button", {
      name: messages.project_create_credits,
    });
    await credits.click();
    const creditsDialog = preview.getByRole("dialog");
    await expect(
      creditsDialog.getByText("Neighbourhood Greening Fund"),
    ).toBeVisible();
    await expect(creditsDialog.getByRole("link")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(credits).toBeFocused();
    const width = await frame.evaluate(
      (el: HTMLIFrameElement) => el.clientWidth,
    );
    await preview
      .getByRole("tab", { name: messages.draft_preview_analysis, exact: true })
      .click();
    await expect(
      preview.getByRole("heading", {
        name: messages.comparison_analysis_personal,
      }),
    ).toBeVisible();
    const community = preview.getByRole("region", {
      name: messages.comparison_analysis_community,
    });
    await expect(community).toBeVisible();
    await expect(community.getByRole("listitem")).toHaveCount(0);
    await dialog
      .getByRole("button", { name: messages.activity_preview_exit })
      .click();

    await page.setViewportSize({ width, height: 900 });
    await page.goto(href.replace("/project/", "/participate/"));
    await page.getByRole("link", { name: messages.draft_preview_qv }).click();
    const live = page.getByRole("main");
    await expect(
      live.getByRole("tab", {
        name: messages.draft_preview_analysis,
        exact: true,
      }),
    ).toHaveAttribute("aria-selected", "true");
    await live.getByRole("tab", { name: messages.app_nav_participate }).click();
    const actual = await ballotLayout(live);
    expect(
      Math.abs(practice.coverAndBadgesHeight - actual.coverAndBadgesHeight),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(practice.titleWidth - actual.titleWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(practice.ballotWidth - actual.ballotWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(practice.titleToBallot - actual.titleToBallot),
    ).toBeLessThanOrEqual(1);
  });
}

test("activity preview gates participation on its own surveys and forgets completion on exit", async ({
  page,
}) => {
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  await page.getByRole("button", { name: messages.survey_add }).click();
  const surveyEditor = page.getByRole("dialog");
  await surveyEditor
    .getByRole("button", { name: messages.project_survey_age })
    .click();
  await surveyEditor
    .getByRole("combobox", { name: messages.gathering_format_preset })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_survey_multiple,
      exact: true,
    })
    .click();
  await surveyEditor
    .getByRole("spinbutton", { name: messages.project_survey_limit_min })
    .fill("2");
  await surveyEditor
    .getByRole("spinbutton", { name: messages.project_survey_limit_max })
    .fill("2");
  await surveyEditor
    .getByRole("button", { name: messages.project_survey_gender })
    .click();
  await surveyEditor
    .getByRole("button", { name: messages.project_survey_create })
    .click();
  await expect(surveyEditor).toHaveCount(0);
  const projectUrl = page.url();
  const preview = page.getByRole("banner").getByRole("button", {
    name: messages.activity_preview_title,
    exact: true,
  });
  // Viewing a closed activity doesn't collect either its historical questions
  // or the project's current survey, and doesn't complete project onboarding.
  await main
    .getByRole("link")
    .filter({ hasText: messages.draft_preview_qv })
    .click();
  await preview.click();
  const toolbar = page.getByRole("dialog", {
    name: messages.activity_preview_title,
    exact: true,
  });
  const viewport = toolbar.locator("iframe");
  const practice = viewport.contentFrame();
  await expect(
    practice.getByText(messages.conversation_status_closed, { exact: true }),
  ).toBeVisible();
  await expect(practice.getByRole("checkbox")).toHaveCount(0);
  await page.goto(projectUrl);
  await main
    .getByRole("link")
    .filter({ hasText: "Where do we agree on a greener neighbourhood?" })
    .click();
  await preview.click();
  const mobile = toolbar.getByRole("radio", {
    name: messages.activity_preview_mobile,
  });
  const desktop = toolbar.getByRole("radio", {
    name: messages.activity_preview_desktop,
  });
  await mobile.click();
  const vote = practice
    .getByRole("radio", { name: messages.authoring_agree, exact: true })
    .first();
  await vote.click();
  const dialog = practice.getByRole("dialog");
  // A mobile sheet must end at the preview frame, even on a desktop browser.
  await expect
    .poll(async () => {
      const [frame, sheet] = await Promise.all([
        viewport.boundingBox(),
        dialog.boundingBox(),
      ]);
      return (
        !!frame &&
        !!sheet &&
        frame.width <= 392 &&
        Math.abs(sheet.width - frame.width) <= 2 &&
        Math.abs(frame.y + frame.height - sheet.y - sheet.height) <= 2
      );
    })
    .toBe(true);
  const next = dialog.getByRole("button", {
    name: messages.authoring_next,
    exact: true,
  });
  const firstOption = dialog.getByRole("checkbox", { name: "18–24" });
  await expect(
    dialog.getByText(messages.participant_survey_welcome_intro),
  ).toBeVisible();
  await expect(dialog.getByRole("group")).toHaveCount(1);
  await expect(
    dialog.getByText(
      m.project_survey_optional_bounds({
        instruction: m.project_survey_choose_exact({ count: "2" }),
      }),
      { exact: true },
    ),
  ).toBeVisible();
  await firstOption.check();
  await desktop.click();
  await expect(desktop).toBeChecked();
  await expect
    .poll(async () => (await dialog.boundingBox())?.width ?? 0)
    .toBeGreaterThan(390);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(desktop).toBeDisabled();
  await expect(mobile).toBeChecked();
  await expect(firstOption).toBeChecked();
  await next.click();
  await expect(dialog.getByRole("alert")).toHaveText(
    m.project_survey_optional_bounds({
      instruction: m.project_survey_choose_exact({ count: "2" }),
    }),
  );
  await expect(dialog.getByRole("checkbox").first()).toBeFocused();
  await expect(firstOption).toBeChecked();
  await dialog.getByRole("checkbox", { name: "25–34" }).check();
  await expect(dialog.getByRole("checkbox", { name: "35–44" })).toBeDisabled();
  await next.click();
  await expect(dialog.getByText("2 of 6", { exact: true })).toBeVisible();
  await next.click();
  await expect(dialog.getByText("3 of 6", { exact: true })).toBeVisible();
  for (const prompt of [
    "How do you usually reach the high street?",
    "How often do you visit the shops on Market Street?",
    "Which improvement would you try first?",
    "When do you find the street hardest to use?",
  ]) {
    await expect(dialog.getByText(prompt)).toBeVisible();
    await next.click();
  }
  await expect(vote).toBeVisible();
  await page.keyboard.press("Escape");
  await preview.click();
  await vote.click();
  await expect(firstOption).not.toBeChecked();
  await expect(dialog.getByText("1 of 6", { exact: true })).toBeVisible();
});

for (const method of ["pairwise", "bws"] as const) {
  test(`facilitator ${method} ranking and survey follow the selected checkpoint`, async ({
    page,
  }) => {
    await page.goto("/projects");
    const main = page.getByRole("main");
    await main
      .getByRole("link", { name: messages.project_mock_default_project })
      .click();
    await main
      .getByRole("link")
      .filter({ hasText: messages[`draft_preview_${method}`] })
      .click();
    await page
      .getByRole("tab", { name: messages.draft_preview_analysis })
      .click();
    const report = main.getByRole("tabpanel", {
      name: messages.draft_preview_analysis,
    });
    const sections = report.getByRole("navigation", {
      name: messages.polis_analysis_sections,
    });
    const timeline = report.getByRole("group", {
      name: messages.polis_controls_timeline,
    });
    const ranking = report.getByRole("region", {
      name: messages.comparison_analysis_community,
    });
    await expect(sections.getByRole("button")).toHaveText([
      messages.comparison_analysis_summary,
      messages.comparison_analysis_community,
      messages.polis_analysis_survey,
    ]);
    await expect(ranking.getByRole("listitem")).toHaveCount(3);
    const compactSurvey = report.getByRole("region", {
      name: messages.polis_analysis_survey_results,
    });
    await expect(
      compactSurvey.getByText("48 answers · All participants"),
    ).toBeVisible();
    await expect(compactSurvey.locator("[data-survey-fade]")).toBeVisible();
    await timeline
      .getByRole("button", { name: messages.polis_controls_previous })
      .click();
    await expect(compactSurvey).toContainText(
      messages.participant_activity_survey_suppressed,
    );
    await expect(compactSurvey.getByRole("term")).toHaveCount(0);
    await timeline
      .getByRole("button", { name: messages.polis_controls_now, exact: true })
      .click();
    await sections
      .getByRole("button", { name: messages.comparison_analysis_community })
      .click();
    await expect(ranking.getByRole("listitem")).toHaveCount(5);
    await timeline.getByRole("button", { name: /^Open ·/ }).click();
    await expect(
      report.getByText("0 participants · 0 comparisons · 2 statements"),
    ).toBeVisible();
    await expect(ranking.getByRole("listitem")).toHaveCount(0);
    await sections
      .getByRole("button", { name: messages.polis_analysis_survey })
      .click();
    await expect(
      report.getByText("0 answers · All participants"),
    ).toBeVisible();
    await timeline
      .getByRole("button", { name: messages.polis_controls_now, exact: true })
      .click();
    await expect(
      report.getByRole("heading", { name: messages.project_survey_age_prompt }),
    ).toBeVisible();
    await expect(
      report.getByText("48 answers · All participants"),
    ).toBeVisible();
    await expect(
      report.getByText(messages.polis_analysis_all_groups, { exact: true }),
    ).toHaveCount(0);
  });
}

test("open quadratic voting shows a submitted personal ranking but no community tally to either audience", async ({
  page,
}) => {
  const project = savedProject(0);
  const activity = {
    id: "00000000-0000-4000-a000-000000000057",
    projectSlug: project.projectSlug,
    createdAt: project.createdAt,
    status: "open",
    setup: {
      conversationType: "prioritizing",
      prioritizationType: "qv",
      title: "Budget priorities",
      description: "",
      allowOpposition: true,
      seedStatements: [
        { content: "Extend bus hours" },
        { content: "Build a library" },
      ],
    },
  };
  await page.addInitScript(
    ({ key, project, activity }) => {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(
          key,
          JSON.stringify({
            version: 3,
            projects: [project],
            conversations: [activity],
          }),
        );
      }
    },
    { key: storageKey, project, activity },
  );

  const analysis = page.getByRole("tab", {
    name: messages.draft_preview_analysis,
    exact: true,
  });
  const community = page.getByRole("region", {
    name: messages.comparison_analysis_community,
    exact: true,
  });
  const personal = page.getByRole("region", {
    name: messages.comparison_analysis_personal,
    exact: true,
  });
  await page.goto(`/project/${project.projectSlug}/draft/${activity.id}`);
  await analysis.click();
  await expect(community).toContainText(messages.qv_analysis_open);
  await expect(community.getByRole("listitem")).toHaveCount(0);
  await expect(personal).toHaveCount(0);
  await community
    .getByRole("button", {
      name: m.polis_analysis_view_section({
        section: messages.comparison_analysis_community,
      }),
    })
    .click();
  await community
    .getByRole("button", {
      name: m.analysis_learn_more_about({
        topic: messages.comparison_analysis_community,
      }),
    })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    messages.qv_analysis_opposition_help,
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("group", { name: messages.polis_controls_timeline }),
  ).toHaveCount(0);

  await page.goto(`/participate/${project.projectSlug}`);
  await page.getByRole("link", { name: activity.setup.title }).click();
  const add = page.getByRole("button", {
    name: m.participant_qv_more({ item: "Extend bus hours" }),
  });
  await add.click();
  await add.click();
  await page
    .getByRole("button", {
      name: m.participant_qv_fewer({ item: "Build a library" }),
    })
    .click();
  await page
    .getByRole("button", { name: messages.participant_qv_submit })
    .click();
  await analysis.click();
  await expect(community).toContainText(messages.qv_analysis_open);
  await expect(community.getByRole("listitem")).toHaveCount(0);
  const rows = personal.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Extend bus hours");
  await expect(rows.first()).toContainText(
    m.qv_analysis_votes({ count: "+2" }),
  );
  await expect(rows.last()).toContainText(m.qv_analysis_votes({ count: "-1" }));
  await personal
    .getByRole("button", {
      name: m.polis_analysis_view_section({
        section: messages.comparison_analysis_personal,
      }),
    })
    .click();
  await personal
    .getByRole("button", {
      name: m.analysis_learn_more_about({
        topic: messages.comparison_analysis_personal,
      }),
    })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    messages.qv_analysis_cost_help,
  );
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: messages.app_nav_participate }).click();
  const withdraw = { name: messages.participant_qv_withdraw, exact: true };
  await page.getByRole("button", withdraw).click();
  await page.getByRole("dialog").getByRole("button", withdraw).click();
  await analysis.click();
  await expect(personal).toContainText(messages.qv_analysis_no_ballot);
  await expect(rows).toHaveCount(0);
});

test("the project row shows the private backing owner and the facilitator header keeps only public credits", async ({
  page,
}) => {
  // An owner can also be explicitly credited without a second copy in
  // referencedOrganizations. The credit must still use the saved public name.
  const owner = {
    organizationSlug: "personal-organization",
    name: "Community organiser",
    initials: "CO",
  };
  const project = {
    ...savedProject(0),
    ownerOrganizations: [owner],
    ownerOrganizationSlugs: [owner.organizationSlug],
    attributions: [
      {
        source: "organization",
        role: "partner",
        organizationSlug: owner.organizationSlug,
      },
    ],
  };
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project },
  );
  await page.goto("/projects");
  await signInAsJamie(page);
  await page.getByRole("radio", { name: messages.collection_list }).click();
  const row = page.getByRole("row").filter({
    has: page.getByRole("link", {
      name: project.projectTitle,
    }),
  });
  const personalName = m.project_personal_organization_name({
    username: "jamie",
  });
  await expect(row.getByText(personalName, { exact: true })).toBeVisible();
  await expect(row.getByRole("link", { name: personalName })).toHaveCount(0);

  await row.click({ position: { x: 4, y: 4 } });
  await expect(
    page.getByRole("heading", {
      name: project.projectTitle,
      exact: true,
    }),
  ).toBeVisible();
  const header = page.getByRole("main").locator("header").first();
  await expect(header.getByText(personalName, { exact: true })).toHaveCount(0);
  const credits = header.getByRole("button", {
    name: `${messages.project_create_credits}: ${owner.name}`,
    exact: true,
  });
  await expect(credits.getByText(owner.name, { exact: true })).toBeVisible();
  await expect(credits.getByText(personalName, { exact: true })).toHaveCount(0);
  await expect(header.getByRole("link", { name: owner.name })).toHaveCount(0);
  await credits.click();
  const settings = page.getByRole("dialog", {
    name: messages.project_detail_settings,
    exact: true,
  });
  const ownerPicker = settings.getByRole("combobox", {
    name: m.project_create_organization_label({ number: "1" }),
    exact: true,
  });
  await expect(ownerPicker).toBeEnabled();
  await expect(ownerPicker).toHaveValue(personalName);
  await expect(
    settings.getByRole("link", {
      name: m.project_workspace_manage_organization({ name: personalName }),
    }),
  ).toHaveCount(0);
  const creditEditor = settings.getByRole("group", {
    name: messages.project_create_credits,
    exact: true,
  });
  await expect(
    creditEditor.getByRole("combobox", {
      name: messages.project_create_credit_existing,
      exact: true,
    }),
  ).toHaveValue(owner.name);
  const role = creditEditor.getByLabel(messages.project_create_credit_role, {
    exact: true,
  });
  await role.click();
  await page
    .getByRole("option", { name: messages.project_create_credit_sponsor })
    .click();
  await settings
    .getByRole("button", { name: messages.project_workspace_settings_save })
    .click();
  await expect(credits).toBeFocused();
  await credits.click();
  await expect(role).toHaveText(messages.project_create_credit_sponsor);
});

test("the project list shows co-hosts on mobile and links only to available organisations", async ({
  page,
}) => {
  const firstOwnerName =
    "Association for the preservation of the Riverside community garden";
  const ownerOrganizations = [
    { organizationSlug: "garden", name: firstOwnerName, initials: "RG" },
    {
      organizationSlug: "town-market",
      name: "Town Market Council",
      initials: "TM",
    },
  ];
  const project = {
    ...savedProject(0),
    ownerOrganizations,
    ownerOrganizationSlugs: ownerOrganizations.map(
      (owner) => owner.organizationSlug,
    ),
  };
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project },
  );
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/projects");
  await page.getByRole("radio", { name: messages.collection_list }).click();
  const row = page.getByRole("row").filter({
    has: page.getByRole("link", { name: project.projectTitle }),
  });
  const hosts = row.getByRole("button", {
    name: `${firstOwnerName} + 1`,
    exact: true,
  });
  const name = hosts
    .getByText(firstOwnerName, { exact: true })
    .filter({ visible: true });
  await expect(name).toBeVisible();
  expect(
    await name.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
    ),
  ).toBe(true);
  await hosts.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(firstOwnerName, { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(dialog.getByRole("link", { name: firstOwnerName })).toHaveCount(
    0,
  );
  await expect(
    dialog.getByRole("button", { name: firstOwnerName }),
  ).toHaveCount(0);
  const publicOrg = dialog.getByRole("link", { name: "Town Market Council" });
  await expect(publicOrg).toHaveAttribute(
    "href",
    "/explore/organizations/town-market",
  );
  await dialog.press("Escape");
  await expect(page).toHaveURL("/projects");
  await expect(hosts).toBeFocused();
  await hosts.press("Enter");
  await publicOrg.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Town Market Council", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page).toHaveURL("/projects");
});

test("facilitators open public credits in settings and follow the private managing organisation link", async ({
  page,
  context,
}) => {
  const owner = {
    organizationSlug: "civic-tomorrow",
    name: "Civic Tomorrow Collective",
    initials: "CTC",
  };
  const creditedName = "Former civic association";
  const project = {
    ...savedProject(0),
    ownerOrganizations: [{ ...owner, name: creditedName }],
    ownerOrganizationSlugs: [owner.organizationSlug],
    attributions: [
      {
        source: "organization",
        role: "partner",
        organizationSlug: owner.organizationSlug,
      },
      {
        source: "external",
        role: "sponsor",
        displayName: owner.name,
        defaultLanguageCode: "en",
      },
    ],
  };
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project },
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/fr/projects");
  await signInAsJamie(page);
  await page.getByRole("searchbox").fill(owner.name);
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: project.projectTitle }) });
  const privateHref = "/fr/organizations/civic-tomorrow";
  const cardOwner = card.getByRole("link", { name: owner.name });
  await expect(card.getByText(fr.collection_unlisted)).toBeVisible();
  await expect(cardOwner).toHaveAttribute("href", privateHref);
  const [newTab] = await Promise.all([
    context.waitForEvent("page"),
    cardOwner.click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await expect(newTab).toHaveURL(privateHref);
  await newTab.close();
  await expect(page).toHaveURL("/fr/projects");
  await card.getByRole("link", { name: project.projectTitle }).click();
  const projectPath = "/fr/project/project-0";
  await expect(page).toHaveURL(projectPath);
  const header = page.getByRole("main").locator("header").first();
  await expect(header.locator('a[href*="/organizations/"]')).toHaveCount(0);
  const editCredits = header.getByRole("button", {
    name: `${fr.project_create_credits}: ${m.project_workspace_organizations_summary(
      { name: creditedName, count: "1" },
      { locale: "fr" },
    )}`,
    exact: true,
  });
  await expect(editCredits).toHaveAccessibleDescription(
    fr.project_workspace_edit_public_credits,
  );
  await editCredits.click();
  const settings = page.getByRole("dialog", {
    name: fr.project_detail_settings,
    exact: true,
  });
  const credits = settings.getByRole("group", {
    name: fr.project_create_credits,
    exact: true,
  });
  await expect(credits).toBeFocused();
  await expect(
    credits.getByRole("combobox", {
      name: fr.project_create_credit_existing,
      exact: true,
    }),
  ).toHaveValue(creditedName);
  const externalCredit = credits.getByRole("textbox", {
    name: fr.project_create_credit_name,
    exact: true,
  });
  await expect(externalCredit).toHaveValue(owner.name);
  await externalCredit.fill("Community fund");
  await settings
    .getByRole("button", { name: fr.project_workspace_settings_save })
    .click();
  await expect(settings).toHaveCount(0);
  await expect(editCredits).toBeFocused();
  await expect(page).toHaveURL(projectPath);
  await page
    .getByRole("button", { name: fr.project_detail_settings, exact: true })
    .click();
  const manageOrganization = settings.getByRole("link", {
    name: m.project_workspace_manage_organization(
      { name: owner.name },
      { locale: "fr" },
    ),
    exact: true,
  });
  await expect(manageOrganization).toHaveAttribute("href", privateHref);
  await expect(
    settings.getByRole("link", { name: fr.org_mine }),
  ).toHaveAttribute("href", "/fr/organizations");
  await manageOrganization.press("Enter");
  await expect(page).toHaveURL(privateHref);
  const back = page
    .getByRole("banner")
    .getByRole("link", { name: fr.app_nav_back_project, exact: true });
  await back.click();
  await expect(page).toHaveURL(projectPath);
});

test("the starter project's organisation shortcut preserves edits and leads through preview sign-in", async ({
  page,
}) => {
  await page.goto("/projects");
  await page
    .getByRole("main")
    .getByRole("link", {
      name: messages.project_mock_default_project,
    })
    .click();
  await expect(page).toHaveURL(/\/project\/[^/]+$/);
  const projectUrl = page.url();
  const settings = page.getByRole("dialog", {
    name: messages.project_detail_settings,
  });
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  await expect(
    settings
      .getByText(messages.project_mock_personal_organization, { exact: true })
      .first(),
  ).toBeVisible();
  const organizations = settings.getByRole("link", { name: messages.org_mine });
  await expect(organizations).toHaveAttribute("href", "/organizations");
  await expect(settings.locator('a[href*="/organizations/"]')).toHaveCount(0);
  const title = settings.getByLabel(messages.project_create_name, {
    exact: true,
  });
  await title.fill("Unsaved project name");
  await organizations.press("Enter");
  await settingsLeavePrompt(page)
    .getByRole("button", { name: messages.editor_keep_editing })
    .click();
  await expect(title).toHaveValue("Unsaved project name");
  await organizations.press("Enter");
  await confirmDiscard(page);
  await expect(page).toHaveURL("/organizations");
  await expect(
    page.getByRole("heading", { name: messages.auth_login_required }),
  ).toBeVisible();
  await signInAsJamie(page);
  await expect(
    page.getByRole("tab", { name: messages.org_memberships }),
  ).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: messages.app_nav_back_project })
    .click();
  await expect(page).toHaveURL(projectUrl);
  await expect(
    page.getByRole("heading", {
      name: messages.project_mock_default_project,
      exact: true,
    }),
  ).toBeVisible();
});

test("the mock default project appears as a normal project and survives reload", async ({
  page,
}) => {
  await page.goto("/home");
  await expect(page).toHaveURL("/projects");
  const main = page.getByRole("main");
  const project = main.getByRole("link", {
    name: messages.project_mock_default_project,
  });
  await expect(project).toHaveCount(1);
  const href = await project.getAttribute("href");
  await page.reload();
  await expect(project).toHaveCount(1);
  await expect(project).toHaveAttribute("href", href ?? "");
  await project.click();
  await expect(
    main.getByRole("heading", {
      name: messages.project_mock_default_project,
      exact: true,
    }),
  ).toBeVisible();
  await main
    .getByRole("link")
    .filter({ hasText: "Where do we agree on a greener neighbourhood?" })
    .click();
  await expect(
    page.getByRole("tab", { name: messages.draft_preview_setup }),
  ).toHaveAttribute("aria-selected", "true");
  await page
    .getByRole("tab", { name: messages.draft_preview_analysis })
    .click();
  await expect(
    main.getByText(messages.polis_analysis_stance_agree, { exact: true }),
  ).toBeVisible();
  const pause = main.getByRole("button", {
    name: messages.polis_controls_pause_label,
  });
  await pause.click();
  await expect(
    main.getByText("Auto: 2 → 3 groups", { exact: true }),
  ).toBeVisible();
  await main
    .getByRole("button", { name: messages.polis_controls_live_label })
    .click();
  await expect(pause).toBeVisible();
  await page
    .getByRole("link", {
      name: messages.project_draft_back_to_project,
    })
    .click();

  const libraryStatement = "Keep the public library open on Sundays.";
  for (const method of [
    messages.draft_preview_pairwise,
    messages.draft_preview_bws,
    messages.draft_preview_qv,
  ]) {
    await main.getByRole("link").filter({ hasText: method }).click();
    await page
      .getByRole("tab", { name: messages.draft_preview_analysis })
      .click();
    if (method === messages.draft_preview_qv) {
      await main
        .getByRole("button", {
          name: messages.comparison_analysis_community,
          exact: true,
        })
        .click();
      await expect(
        main.getByRole("button", {
          name: messages.comparison_analysis_personal,
          exact: true,
        }),
      ).toHaveCount(0);
      const playArea = main.getByRole("listitem").filter({
        hasText: "Add a shaded play area to Riverside Park.",
      });
      await expect(playArea).toContainText(m.plural_score({ score: "0" }));
      await main
        .getByRole("combobox", { name: messages.comparison_analysis_community })
        .click();
      await page.getByRole("option", { name: messages.plural_raw }).click();
      const footpath = main.getByRole("listitem").filter({
        hasText: "Make the riverside footpath accessible to wheelchair users.",
      });
      await expect(playArea).toContainText(m.qv_analysis_net({ count: "0" }));
      await expect(playArea).toContainText(
        m.qv_analysis_opposition({ count: "1" }),
      );
      await expect(playArea).toHaveAttribute("value", "3");
      await expect(footpath).toHaveAttribute("value", "3");
    }
    await expect(
      main.getByRole("listitem").filter({ hasText: libraryStatement }),
    ).toBeVisible();
    await page.getByRole("tab", { name: messages.opinion_feed_title }).click();
    await expect(
      main.getByRole("heading", {
        name: messages.prioritization_participant_statements,
        exact: true,
      }),
    ).toBeVisible();
    await expect(main.getByText(libraryStatement, { exact: true })).toHaveCount(
      0,
    );
    if (method === messages.draft_preview_pairwise) {
      await expect(
        main.getByRole("heading", {
          name: messages.prioritization_no_submissions_yet,
        }),
      ).toBeVisible();
      await expect(
        main
          .getByRole("region", { name: messages.authoring_moderation_example })
          .getByRole("button", {
            name: messages.moderation_moderate,
            exact: true,
          })
          .first(),
      ).toBeVisible();
    } else if (method === messages.draft_preview_bws) {
      await expect(
        main.getByText(messages.prioritization_moderation_empty_help),
      ).toBeVisible();
    } else {
      await expect(
        main.getByText(messages.qv_moderation_empty_help),
      ).toBeVisible();
    }
    await page
      .getByRole("link", {
        name: messages.project_draft_back_to_project,
      })
      .click();
  }
});

for (const locale of ["en", "fa"]) {
  test(`populated desktop ${locale} overview uses a compact heading action, not a project-sized tile`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript(
      ({ key, project }) => {
        sessionStorage.setItem(
          key,
          JSON.stringify({ version: 3, projects: [project] }),
        );
      },
      { key: storageKey, project: savedProject(0) },
    );
    await page.goto(`${locale === "fa" ? "/fa" : ""}/projects`);
    await signInAsJamie(page);
    const main = page.getByRole("main");
    const title = (locale === "fa" ? fa : messages).project_create_title;
    const create = main.getByRole("button", { name: title, exact: true });
    await expect(create).toHaveCount(1);
    await expect(create).toBeInViewport({ ratio: 1 });
    const action = await create.boundingBox();
    const heading = await main.getByRole("heading", { level: 1 }).boundingBox();
    expect(action).not.toBeNull();
    expect(heading).not.toBeNull();
    if (action && heading) {
      expect(action.height).toBeLessThanOrEqual(56);
      expect(action.width).toBeLessThan(240);
      expect(
        Math.abs(action.y + action.height / 2 - heading.y - heading.height / 2),
      ).toBeLessThanOrEqual(4);
      if (locale === "fa") {
        expect(action.x + action.width).toBeLessThan(heading.x);
      } else {
        expect(action.x).toBeGreaterThan(heading.x + heading.width);
      }
    }
    await create.click();
    await expect(
      page.getByRole("dialog", { name: title, exact: true }),
    ).toBeVisible();
  });
}

test("detail uses a fixed header back anchor, not a content pill or browser history", async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project: savedProject(0) },
  );
  await page.goto("/project/project-0");
  await expect(
    page.getByRole("heading", { name: "Project 0", exact: true }),
  ).toBeVisible();
  const back = page.getByRole("link", {
    name: messages.project_create_back,
    exact: true,
  });
  await expect(back).toHaveAttribute("href", "/projects");
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: messages.project_create_back }),
  ).toHaveCount(0);
  await expect(back).toHaveText(messages.app_nav_projects);
  await expect(back).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "About Agora" })).toHaveCount(0);
  await expect(
    page.getByRole("banner").getByRole("button", {
      name: messages.project_create_title,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: messages.project_workspace_share_title,
      exact: true,
    }),
  ).toHaveCount(0);
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) documents.push(request.url());
  });
  await back.click();
  await expect(page).toHaveURL("/projects");
  await expect(page.getByRole("main")).toContainText("Project 0");
  expect(documents).toEqual([]);
});

test("the activity header follows scroll jumps past a heading below the fold", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 640 });
  await page.goto("/projects");
  const main = page.getByRole("main");
  await main
    .getByRole("link", { name: messages.project_mock_default_project })
    .click();
  const activity = /Where do we agree on a greener neighbourhood/;
  await main.getByRole("link", { name: activity }).click();
  const heading = main.getByRole("heading", { name: activity });
  await expect(heading).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 200%; }" });

  const header = page.getByRole("banner");
  const back = header.getByRole("link", {
    name: `${messages.project_draft_back_to_project} ${messages.project_mock_default_project}`,
    exact: true,
  });
  const compactTitle = header.getByText(activity);
  await expect(heading).not.toBeInViewport();
  await expect(back).toHaveText(messages.project_mock_default_project);
  await expect(compactTitle).toBeHidden();

  await main.evaluate((pane) => {
    pane.scrollTo({ top: pane.scrollHeight, behavior: "instant" });
  });
  await expect(compactTitle).toBeInViewport({ ratio: 1 });
  await main.evaluate((pane) => {
    pane.scrollTo({ top: 0, behavior: "instant" });
  });
  await expect(back).toHaveText(messages.project_mock_default_project);
  await expect(compactTitle).toBeHidden();
});

test("nested content scroll resets on navigation and restores on browser back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.addInitScript(
    ({ key, projects }) => {
      sessionStorage.setItem(key, JSON.stringify({ version: 3, projects }));
    },
    {
      key: storageKey,
      projects: Array.from({ length: 30 }, (_, index) => savedProject(index)),
    },
  );
  await page.goto("/projects");
  const main = page.getByRole("main");
  const project = main.getByRole("link", { name: "Project 29", exact: true });
  await project.scrollIntoViewIfNeeded();
  const header = page.getByRole("banner");
  const projectsTitle = header.getByText(
    messages.project_create_projects_heading,
    { exact: true },
  );
  await expect(projectsTitle).toBeInViewport();
  const scroll = await main.evaluate((element) => element.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await project.click();
  await expect(page).toHaveURL("/project/project-29");
  await expect
    .poll(async () => main.evaluate((element) => element.scrollTop))
    .toBe(0);
  const destination = header.getByText(messages.app_nav_projects, {
    exact: true,
  });
  const title = header.getByText("Project 29", { exact: true });
  await expect(destination).toBeInViewport();
  await expect(title).toBeHidden();
  await main.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(title).toBeInViewport();
  await expect(destination).toBeHidden();
  await expect(
    page.getByRole("link", { name: messages.project_create_back, exact: true }),
  ).toBeVisible();
  await main.evaluate((pane) => {
    pane.scrollTo(0, 0);
  });
  await expect(destination).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL("/projects");
  await expect
    .poll(async () => main.evaluate((element) => element.scrollTop))
    .toBe(scroll);
  await expect(projectsTitle).toBeInViewport();
  await page
    .getByRole("link", { name: messages.nav_skip_to_content })
    .press("Enter");
  await expect(main).toBeFocused();
  await expect
    .poll(() => main.evaluate((element) => element.scrollTop))
    .toBe(0);
});

test("localized mobile detail keeps the back anchor RTL-aware", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project: savedProject(0) },
  );
  await page.goto("/fa/project/project-0");
  const back = page.getByRole("link", {
    name: fa.project_create_back,
    exact: true,
  });
  await expect(back).toHaveAttribute("href", "/fa/projects");
  await expect(
    page.getByRole("heading", { name: "Project 0", exact: true }),
  ).toBeVisible();
  await expect(back).toHaveText(fa.app_nav_projects);
  await expect(back.locator('[aria-hidden="true"]')).toHaveCSS("scale", "-1 1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await back.click();
  await expect(page).toHaveURL("/fa/projects");
});

test("mobile project detail has only the compact back/actions header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project: savedProject(0) },
  );
  await page.goto("/project/project-0");
  await expect(
    page.getByRole("heading", { name: "Project 0", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.nav_open_menu, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: messages.app_account_login, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("banner").getByRole("img", { name: "Agora", exact: true }),
  ).toHaveCount(0);
  const header = await page.getByRole("banner").boundingBox();
  const back = await page
    .getByRole("link", { name: messages.project_create_back, exact: true })
    .boundingBox();
  const settings = await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .boundingBox();
  expect(header?.height).toBeLessThanOrEqual(62);
  if (!back || !settings) throw new Error("Missing project header controls");
  expect(back.y + back.height / 2).toBeCloseTo(
    settings.y + settings.height / 2,
  );
  await page
    .getByRole("link", { name: messages.project_create_back, exact: true })
    .click();
  await expect(page).toHaveURL("/projects");
  await expect(
    page.getByRole("button", { name: messages.nav_open_menu, exact: true }),
  ).toBeVisible();
});

for (const locale of ["en", "fa"]) {
  test(`mobile ${locale} project creation stays reachable while the list scrolls`, async ({
    page,
  }) => {
    const viewport = { width: locale === "fa" ? 320 : 402, height: 874 };
    await page.setViewportSize(viewport);
    await page.addInitScript(
      ({ key, projects }) => {
        sessionStorage.setItem(key, JSON.stringify({ version: 3, projects }));
      },
      {
        key: storageKey,
        projects: Array.from({ length: 12 }, (_, index) => savedProject(index)),
      },
    );
    const prefix = locale === "en" ? "" : "/fa";
    await page.goto(`${prefix}/projects`);
    await signInAsJamie(page);
    const title = (locale === "en" ? messages : fa).project_create_title;
    const main = page.getByRole("main");
    const createProject = page.getByRole("button", {
      name: title,
      exact: true,
    });
    await expect(createProject).toHaveCount(1);
    await expect(createProject).toBeEnabled();
    await expect(createProject).toBeInViewport({ ratio: 1 });
    const header = page.getByRole("banner");
    await expect(
      header.getByRole("button", { name: title, exact: true }),
    ).toHaveCount(0);
    expect((await header.boundingBox())?.height).toBe(56);
    const initialPosition = await createProject.boundingBox();
    if (initialPosition === null) throw new Error("Missing creation button");
    expect(initialPosition.y).toBeGreaterThan(viewport.height - 100);
    const buttonCenter = initialPosition.x + initialPosition.width / 2;
    if (locale === "en") {
      expect(buttonCenter).toBeGreaterThan(viewport.width / 2);
    } else {
      expect(buttonCenter).toBeLessThan(viewport.width / 2);
    }
    const lastCard = main.getByRole("article").filter({
      has: page.getByRole("link", { name: "Project 11", exact: true }),
    });
    await main.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(lastCard).toBeInViewport({ ratio: 1 });
    const lastPosition = await lastCard.boundingBox();
    if (lastPosition === null) throw new Error("Missing last project card");
    expect(lastPosition.y + lastPosition.height).toBeLessThanOrEqual(
      initialPosition.y,
    );
    expect(await createProject.boundingBox()).toEqual(initialPosition);
    await createProject.click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", {
        name: (locale === "en" ? messages : fa).project_create_cancel,
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(createProject).toBeFocused();
  });
}

test("search misses are not presented as having no projects", async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, project }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({ version: 3, projects: [project] }),
      );
    },
    { key: storageKey, project: savedProject(0) },
  );
  await page.goto("/projects");
  const main = page.getByRole("main");
  await expect(main).toContainText("Project 0");
  await main
    .getByRole("searchbox", {
      name: messages.project_create_search,
      exact: true,
    })
    .fill("not a matching project");
  await expect(
    main.getByText(messages.project_create_search_empty, { exact: true }),
  ).toBeVisible();
  await expect(
    main.getByText(messages.project_create_empty, { exact: true }),
  ).toHaveCount(0);
  await main
    .getByRole("searchbox", {
      name: messages.project_create_search,
      exact: true,
    })
    .clear();
  await expect(main).toContainText("Project 0");
});

test("creates a project through the shared form and preserves it on refresh", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") writes.push(request.url());
  });
  await page.goto("/projects");
  await signInAsJamie(page);
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
    exact: true,
  });
  await expect(form).toBeVisible();
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Our new project");
  await form
    .getByLabel(messages.project_create_body, { exact: true })
    .fill("Created in this tab, not on the backend.");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(form).toHaveCount(0);
  await expect(page).toHaveURL(/\/project\/our-new-project-[a-z0-9]+$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Our new project" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "Created in this tab, not on the backend.",
  );
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(
    page.getByRole("heading", { level: 1, name: "Our new project" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.app_nav_toggle_projects }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(
    page
      .getByRole("complementary")
      .getByRole("link", { name: "Our new project", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("complementary")
    .getByRole("link", { name: messages.app_nav_projects, exact: true })
    .click();
  await expect(page).toHaveURL("/projects");
  await expect(page.getByRole("main")).toContainText("Our new project");
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("cancel and required-field validation never create a project", async ({
  page,
}) => {
  await page.goto("/projects");
  await signInAsJamie(page);
  const open = page
    .getByRole("main")
    .getByRole("button", { name: messages.project_create_title, exact: true });
  await open.click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(form).toBeVisible();
  await expect(page).toHaveURL("/projects");
  const name = form.getByLabel(messages.project_create_name, { exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(
    messages.project_form_name_required,
  );
  await name.fill("   ");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  const cancel = form.getByRole("button", {
    name: messages.project_create_cancel,
    exact: true,
  });
  await name.fill("Not saved");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await cancel.click();
  await expect(
    discardPrompt(page).getByRole("button", {
      name: messages.editor_keep_editing,
    }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name).toHaveValue("Not saved");
  await page.keyboard.press("Escape");
  await confirmDiscard(page);
  await expect(form).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await expect(name).toHaveValue("");
  await name.fill("Temporary");
  await name.fill("");
  await cancel.click();
  await expect(form).toHaveCount(0);
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe(before);
});

test("browser-only projects do not leak between independently opened tabs", async ({
  page,
  context,
}) => {
  await page.goto("/projects");
  await signInAsJamie(page);
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Only this tab");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\//);
  const second = await context.newPage();
  await second.goto("/projects");
  await expect(
    second.getByRole("heading", {
      name: messages.project_create_projects_heading,
      level: 1,
    }),
  ).toBeVisible();
  await expect(second.getByRole("main")).not.toContainText("Only this tab");
  await expect(
    second
      .getByRole("main")
      .getByRole("link", { name: messages.project_mock_default_project }),
  ).toHaveCount(1);
});

test("the mobile form stays usable without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/projects");
  await signInAsJamie(page);
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Mobile project");
  expect(
    await form.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Mobile project" }),
  ).toBeVisible();
});

test("mock project text is escaped, not interpreted as HTML", async ({
  page,
}) => {
  await page.goto("/projects");
  await signInAsJamie(page);
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  const text = "<img src=x onerror=alert(1)>";
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill(text);
  await form
    .getByLabel(messages.project_create_body, { exact: true })
    .fill(text);
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: text, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("paragraph").filter({ hasText: text }),
  ).toBeVisible();
  await expect(page.locator("img[onerror]")).toHaveCount(0);
});

test("project descriptions keep over-limit pastes editable and preserve formatting after reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const form = await openProjectCreation(page);
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Formatting");
  const description = form.getByRole("textbox", {
    name: messages.project_create_body,
    exact: true,
  });
  await description.focus();
  const longPaste = "x".repeat(5001);
  await description.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  }, longPaste);
  await expect(description).toHaveText(longPaste);
  await expect(form.getByText(messages.project_body_too_long)).toBeVisible();

  const submit = form.getByRole("button", {
    name: messages.project_create_submit,
    exact: true,
  });
  await submit.click();
  await expect(form).toBeVisible();
  await expect(description).toBeFocused();

  await description.fill("Read https://example.org");
  await description.press("ControlOrMeta+a");
  await form
    .getByRole("button", { name: messages.rich_text_bold, exact: true })
    .click();
  await submit.click();
  const renderedLink = page.getByRole("link", { name: "https://example.org" });
  await expect(renderedLink).toBeVisible();
  // The settings hit target must not intercept interaction with rich-text links.
  await renderedLink.click({ trial: true });
  await page.reload();
  await expect(renderedLink).toHaveAttribute("href", "https://example.org");
  await expect(
    page.locator("strong").filter({ has: renderedLink }),
  ).toBeVisible();
});

test("compact descriptions can start a list and format a selection without an inline toolbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  const form = await openProjectCreation(page);
  const description = form.getByRole("textbox", {
    name: messages.project_create_body,
    exact: true,
  });
  const bold = form.getByRole("button", {
    name: messages.rich_text_bold,
    exact: true,
  });
  await description.click();
  await expect(bold).toBeHidden();
  await description.pressSequentially("- First item");
  await expect(description.getByRole("listitem")).toHaveText("First item");
  await description.press("ControlOrMeta+a");
  await expect(bold).toBeVisible();
  await bold.click();
  await expect(description.locator("strong")).toHaveText("First item");
});

test("reset clears mock projects without clearing other session data", async ({
  page,
}) => {
  await page.goto("/projects");
  await signInAsJamie(page);
  await page.evaluate(() => {
    sessionStorage.setItem("unrelated-setting", "keep");
  });
  await page
    .getByRole("button", { name: messages.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", {
    name: messages.project_create_title,
  });
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Reset this project");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\//);
  await page
    .getByRole("button", { name: messages.project_create_mock_reset })
    .click();
  await expect(page).toHaveURL("/projects");
  await expect(page.getByRole("main")).not.toContainText("Reset this project");
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: messages.project_mock_default_project }),
  ).toHaveCount(1);
  expect(
    await page.evaluate(() => sessionStorage.getItem("unrelated-setting")),
  ).toBe("keep");
});

test("corrupt saved mock data is visible and recoverable through reset", async ({
  page,
}) => {
  await page.addInitScript((key) => {
    sessionStorage.setItem(key, "{not valid json");
  }, storageKey);
  await page.goto("/projects");
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page
    .getByRole("button", { name: messages.project_create_mock_reset })
    .click();
  await expect(
    page
      .getByRole("button", { name: messages.project_create_title, exact: true })
      .first(),
  ).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("uses the workspace owner and saves participation defaults during creation", async ({
  page,
}) => {
  const form = await openProjectCreation(page);
  await form
    .getByLabel(messages.project_create_name, { exact: true })
    .fill("Selected defaults");
  await expect(
    form.getByRole("button", {
      name: messages.project_create_add_organization,
      exact: true,
    }),
  ).toHaveCount(0);
  await form
    .getByRole("combobox", {
      name: messages.project_create_authentication,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await form
    .getByRole("combobox", {
      name: messages.project_create_email_updates,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  await form
    .getByLabel(messages.project_create_contact_email, { exact: true })
    .last()
    .fill("contact@example.org");
  await form
    .getByRole("switch", {
      name: messages.project_create_dynamic_translation,
      exact: true,
    })
    .click();
  await form
    .getByLabel(messages.project_create_additional_languages, { exact: true })
    .click();
  await page.getByRole("option", { name: "Français", exact: true }).click();
  await page.keyboard.press("Escape");
  await form
    .getByRole("button", { name: messages.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/project\//);
  const saved = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  expect(saved).toContain('"ownerOrganizationSlugs":["civic-tomorrow"]');
  expect(saved).toContain('"authentication":"email_verification"');
  expect(saved).toContain('"emailUpdates":"ask"');
  expect(saved).toContain('"email":"contact@example.org"');
  expect(saved).not.toContain('"organizationSlug":"civic-tomorrow","email"');
  expect(saved).toContain('"targetLanguageCodes":["fr"]');
  expect(saved).toContain('"dynamicTranslationEnabled":true');
});

test("owner and credit errors follow their rows when rows are added or removed", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({ page, name: "Row focus" });
  const owner = (number: number) =>
    form.getByRole("combobox", {
      name: m.project_create_organization_label({ number }),
      exact: true,
    });
  const save = form.getByRole("button", {
    name: messages.project_workspace_settings_save,
    exact: true,
  });
  await form
    .getByRole("button", { name: messages.project_create_add_organization })
    .click();
  await expect(owner(2)).toBeFocused();
  await save.click();
  await expect(owner(2)).toBeFocused();
  await expect(owner(2)).toHaveAccessibleDescription(
    messages.project_create_choose_organization,
  );
  await form
    .getByRole("button", {
      name: m.project_create_remove_organization({ number: 2 }),
    })
    .click();
  await expect(owner(1)).toBeFocused();
  await expect(owner(1)).not.toHaveAttribute("aria-invalid", "true");

  const add = form.getByRole("button", {
    name: messages.project_create_add_credit,
  });
  const names = form.getByRole("textbox", {
    name: messages.project_create_credit_name,
    exact: true,
  });
  await add.click();
  await expect(names.first()).toBeFocused();
  await names.first().fill("Partner");
  await add.click();
  await expect(names.nth(1)).toBeFocused();
  await save.click();
  await expect(names.nth(1)).toBeFocused();
  const removeFirst = form.getByRole("button", {
    name: m.project_create_remove_credit({ number: 1 }),
  });
  await removeFirst.click();
  await expect(names.first()).toBeFocused();
  await expect(names.first()).toHaveAccessibleDescription(
    messages.project_form_credit_name_required,
  );
  await removeFirst.click();
  await expect(add).toBeFocused();
  await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
});

test("settings links invalid sections and reveals an invalid collapsed credit field", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({
    page,
    name: "Credit details",
  });
  const name = form.getByLabel(messages.project_create_name, { exact: true });
  await name.fill(" ");
  await form
    .getByRole("button", { name: messages.project_create_add_credit })
    .click();
  await form
    .getByLabel(messages.project_create_credit_name, { exact: true })
    .fill("Partner");
  const disclosure = form.getByRole("button", {
    name: messages.project_create_credit_additional_details,
  });
  await disclosure.click();
  const website = form.getByLabel(messages.project_create_credit_website, {
    exact: true,
  });
  await website.fill("http://example.org");
  await disclosure.click();
  const save = form.getByRole("button", {
    name: messages.project_workspace_settings_save,
    exact: true,
  });
  await save.click();
  await expect(name).toBeFocused();
  const link = form.getByRole("link", {
    name: messages.project_create_organizations,
    exact: true,
  });
  await link.click();
  await expect(website).toBeFocused();
  await expect(website).toHaveAccessibleDescription(
    messages.project_form_https_url,
  );
  await website.fill("https://example.org");
  await expect(link).toHaveCount(0);
  await expect(website).not.toHaveAttribute("aria-invalid", "true");
  await name.fill("Credit details");
  await save.click();
  await expect(form).toHaveCount(0);
});

test("project settings save credits separately from ownership", async ({
  page,
}) => {
  const form = await openSettingsForNewProject({ page, name: "Rich project" });
  await form
    .getByRole("button", {
      name: messages.project_create_add_credit,
      exact: true,
    })
    .click();
  const first = form.getByRole("group", {
    name: m.project_create_credit_label({ number: 1 }),
    exact: true,
  });
  await first
    .getByLabel(messages.project_create_credit_source, { exact: true })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_credit_existing,
      exact: true,
    })
    .click();
  await first
    .getByLabel(messages.project_create_credit_existing, { exact: true })
    .click();
  await page
    .getByRole("option", { name: "Riverside Trust", exact: true })
    .click();
  await first
    .getByLabel(messages.project_create_credit_role, { exact: true })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_credit_project_owner,
      exact: true,
    })
    .click();

  await form
    .getByRole("button", {
      name: messages.project_create_add_credit,
      exact: true,
    })
    .click();
  const second = form.getByRole("group", {
    name: m.project_create_credit_label({ number: 2 }),
    exact: true,
  });
  await second
    .getByLabel(messages.project_create_credit_name, { exact: true })
    .fill("Green Foundation");
  await second
    .getByText(messages.project_create_credit_additional_details, {
      exact: true,
    })
    .click();
  await second
    .getByLabel(messages.project_create_credit_description, { exact: true })
    .fill("Local project funding");
  await second
    .getByLabel(messages.project_create_credit_website, { exact: true })
    .fill("https://example.org/foundation");
  await second
    .getByLabel(messages.project_create_credit_role, { exact: true })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_credit_sponsor,
      exact: true,
    })
    .click();
  await form
    .getByRole("button", {
      name: messages.project_workspace_settings_save,
      exact: true,
    })
    .click();
  await expect(form).toHaveCount(0);
  const saved = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    storageKey,
  );
  expect(saved).toContain('"ownerOrganizationSlugs":["civic-tomorrow"]');
  expect(saved).toContain(
    '"source":"organization","role":"project_owner","organizationSlug":"riverside-trust"',
  );
  await page.reload();
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  await expect(
    form.getByLabel(messages.project_create_credit_name, { exact: true }),
  ).toHaveValue("Green Foundation");
});

test("email settings reuse the saved project contact", async ({ page }) => {
  const form = await openSettingsForNewProject({
    page,
    name: messages.project_create_contact_heading,
  });
  const email = form.getByLabel(messages.project_create_contact_email, {
    exact: true,
  });
  await expect(email).toHaveCount(0);
  await form
    .getByRole("combobox", {
      name: messages.project_create_email_updates,
      exact: true,
    })
    .click();
  await page
    .getByRole("option", {
      name: messages.project_create_email_ask,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: messages.project_email_updates_switch_confirm,
      exact: true,
    })
    .click();
  await expect(email).toHaveAttribute("required", "");
  await expect(
    form.getByRole("combobox", {
      name: messages.project_create_authentication,
      exact: true,
    }),
  ).toHaveText(messages.project_create_email);
  await email.fill("team@example.org");
  await form
    .getByRole("button", {
      name: messages.project_workspace_settings_save,
      exact: true,
    })
    .click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("main")).toContainText("team@example.org");
  await page
    .getByRole("button", {
      name: messages.project_detail_settings,
      exact: true,
    })
    .click();
  await expect(email).toHaveValue("team@example.org");
});

test("localized RTL creation preserves SPA navigation and layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/fa/projects");
  await signInAsJamie(page);
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) navigations.push(request.url());
  });
  await page
    .getByRole("button", { name: fa.project_create_title, exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", { name: fa.project_create_title });
  await expect(form).toHaveAttribute("dir", "rtl");
  await form
    .getByLabel(fa.project_create_name, { exact: true })
    .fill("پروژه محله");
  await form
    .getByRole("button", { name: fa.project_create_submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/fa\/project\/project-[a-z0-9]+$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "پروژه محله" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(navigations).toEqual([]);
});
