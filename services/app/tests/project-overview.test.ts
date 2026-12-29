import { expect, type Page, test } from "@playwright/test";
import { z } from "zod";

import ar from "../messages/ar.json" with { type: "json" };
import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import type { PostApiV1ProjectManagementOverviewResponse } from "../src/lib/api/generated/types.gen.js";
import {
  expectBearerToken,
  mockAutomaticProjectBanner,
  mockQuietWorkspace,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "qB-lWum";
const projectPath = `/manage/project/${projectSlugId}`;
const title = "Community garden";
const original = "Jardin partagé";

test("a long project list keeps sidebar destinations in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.route("**/api/v1/**", (route) => route.abort());
  await provisionSignedInDevice(page);
  await mockQuietWorkspace(page);
  const projects = Array.from({ length: 30 }, (_, index) => ({
    title: `Town project ${String(index)}`,
    projectSlugId: `TownP${String(index).padStart(2, "0")}`,
    access: "managing",
    directoryVisibility: "unlisted",
    managingOrganizationNames: ["Town council"],
    managementOrganizationSlugIds: ["testOrg"],
    conversationCount: 0,
  }));
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({ json: { projects } }),
  );
  await page.goto("/manage");
  const sidebar = page.getByRole("complementary");
  const last = sidebar.getByText("Town project 29", { exact: true });
  async function expectDestinationsInView() {
    for (const name of [
      messages.app_nav_history,
      messages.app_nav_explore,
      messages.app_nav_notifications,
    ])
      await expect(sidebar.getByRole("link", { name })).toBeInViewport({
        ratio: 1,
      });
  }
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport();
  await expectDestinationsInView();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expectDestinationsInView();
});

async function setup(page: Page) {
  await provisionSignedInDevice(page);
  const writes: string[] = [];
  let closed = false;
  let failRead = false;
  const revision = "0".repeat(64);
  function cards() {
    return [
      {
        title: "Budget",
        conversationType: "prioritizing",
        prioritizationMethod: "qv",
        status: "closed",
        conversationSlugId: "budget01",
      },
      {
        title: "Budget",
        conversationType: "prioritizing",
        prioritizationMethod: "qv",
        status: closed ? "closed" : "open",
        conversationSlugId: "budget02",
      },
      {
        title: "Ideas",
        conversationType: "gathering",
        status: "draft",
        draftSlugId: "planSrc",
      },
    ];
  }
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            title,
            projectSlugId,
            access: "managing",
            directoryVisibility: "unlisted",
            managingOrganizationNames: ["Association"],
            managementOrganizationSlugIds: ["testOrg"],
            conversationCount: 3,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/project/management/navigation", (route) =>
    route.fulfill({
      json: { title, access: "managing", conversations: cards() },
    }),
  );
  await page.route("**/api/v1/conversation/draft/linked/sources", (route) => {
    expectBearerToken(route.request());
    return route.fulfill({
      json: {
        sources: cards().map((card) => ({
          slugId: card.conversationSlugId ?? card.draftSlugId,
          title: card.title,
          conversationType: card.conversationType,
          status: card.status,
        })),
      },
    });
  });
  await page.route("**/api/v1/project/management/overview", (route) => {
    expectBearerToken(route.request());
    if (failRead) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        title,
        directoryVisibility: "unlisted",
        publishedCount: 2,
        draftCount: 1,
        conversations: cards().map((card) =>
          card.status === "draft"
            ? card
            : { ...card, isIndexed: true, shareWhenClosed: false },
        ),
      },
    });
  });
  await page.route("**/api/v1/project/management/settings/get", (route) =>
    route.fulfill({
      json: {
        projectSlugId,
        projectTitle: original,
        body: "<p>Grow together</p>",
        editToken: revision,
        preModerationEnabled: false,
        languageSettings: {
          dynamicTranslationEnabled: false,
          targetLanguageCodes: [],
        },
        participationMode: "guest",
        emailUpdatesEnabled: false,
        canConfigureEmailUpdates: true,
        contactRemovalBlocked: false,
        surveyRevision: 0,
        surveyQuestionSlugIds: {},
        contact: { email: "garden@example.org" },
      },
    }),
  );
  await mockAutomaticProjectBanner(page);
  await page.route("**/api/v1/project/management/ownership/read", (route) =>
    route.fulfill({
      json: {
        owners: [{ organizationSlugId: "testOrg", name: "Association" }],
        senderSlugIds: [],
        invitations: [],
      },
    }),
  );
  await page.route("**/api/v1/project/management/attributions/read", (route) =>
    route.fulfill({
      json: {
        revision,
        uploadsEnabled: false,
        attributions: [
          {
            attributionSlugId: "bB-lWumbf9JzvJwk8sdBgQ",
            role: "partner",
            source: "organization",
            organizationSlugId: "testOrg",
            displayName: "Local collective",
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/conversation/{open,close}", (route) => {
    const request = route.request();
    expectBearerToken(request);
    expect(request.postDataJSON()).toEqual({ conversationSlugId: "budget02" });
    closed = request.url().endsWith("/close");
    writes.push(closed ? "close" : "open");
    if (!closed) return route.fulfill({ json: { success: true } });
    failRead = true;
    return route.abort("connectionreset");
  });
  return {
    writes,
    reconnect: () => {
      failRead = false;
    },
  };
}

test("scrolling a project hides and restores the mobile header and create action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await setup(page);
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const settings = page.getByRole("link", {
    name: messages.project_detail_settings,
    exact: true,
  });
  const create = main.getByRole("button", {
    name: messages.project_detail_new_conversation,
  });
  await expect(main.getByRole("article").first()).toBeVisible();
  await expect(settings).toBeInViewport({ ratio: 1 });
  await expect(create).toBeInViewport({ ratio: 1 });
  expect(
    await main.evaluate(
      (pane) => window.innerHeight - pane.getBoundingClientRect().bottom,
    ),
  ).toBe(0);
  await main.evaluate((pane) => {
    pane.scrollBy(0, 420);
  });
  await expect(settings).not.toBeInViewport();
  await expect(create).not.toBeInViewport();
  await main.evaluate((pane) => {
    pane.scrollBy(0, -60);
  });
  await expect(settings).toBeInViewport({ ratio: 1 });
  await expect(create).toBeInViewport({ ratio: 1 });
  await create.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
});

test("list and grid retain the three creation shortcuts on a nonempty project", async ({
  page,
}) => {
  await setup(page);
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const cards = main.getByRole("article");
  await expect(cards).toHaveCount(3);
  const sameRow = () =>
    cards.evaluateAll(
      ([first, second]) =>
        first.getBoundingClientRect().top ===
        second.getBoundingClientRect().top,
    );
  await main.getByRole("radio", { name: messages.collection_grid }).click();
  await expect.poll(sameRow).toBe(true);
  await main.getByRole("radio", { name: messages.collection_list }).click();
  await expect.poll(sameRow).toBe(false);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect
    .poll(() =>
      main.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const families = [
    messages.project_detail_gathering,
    messages.project_detail_polis,
    messages.project_detail_prioritization,
  ];
  for (const name of families)
    await expect(main.getByRole("button", { name, exact: true })).toBeVisible();
  const help = { name: messages.project_workspace_help_choose };
  const guide = page.getByRole("dialog", {
    name: messages.conversation_guide_title,
  });
  const shortcutHelp = main.getByRole("button", help);
  await shortcutHelp.click();
  await expect(guide).toBeVisible();
  await guide.getByRole("button", { name: messages.help_dialog_done }).click();
  await expect(shortcutHelp).toBeFocused();
  const newActivity = main.getByRole("button", {
    name: messages.project_detail_new_conversation,
  });
  await expect(newActivity).toHaveText(
    messages.project_detail_new_conversation_short,
  );
  await main.evaluate((pane) => {
    pane.scrollTop = pane.scrollHeight;
  });
  await expect(newActivity).toBeInViewport({ ratio: 1 });
  await newActivity.click();
  const picker = page.getByRole("dialog", {
    name: messages.project_detail_new_conversation,
  });
  await expect(picker.getByRole("radio")).toHaveCount(3);
  for (const name of families)
    await expect(
      picker.getByRole("radio", { name, exact: true }),
    ).toBeEnabled();
  const mapping = picker.getByRole("radio", {
    name: messages.project_detail_polis,
  });
  await mapping.press("Space");
  const pickerHelp = picker.getByRole("button", help);
  await pickerHelp.click();
  await expect(guide).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pickerHelp).toBeFocused();
  await expect(mapping).toBeChecked();
});

test("mobile activity creation brings an unconfirmed draft into view for a read-only retry", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 375, height: 667 });
  let writes = 0;
  const create = "**/conversation/draft/gathering/create";
  const resolve = "**/conversation/draft/gathering/resolve";
  await page.route(create, (route) => {
    writes++;
    return route.abort("connectionreset");
  });
  await page.route(resolve, (route) => route.fulfill({ status: 503 }));
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const opener = main.getByRole("button", {
    name: messages.project_detail_new_conversation,
  });
  await expect(opener).toBeVisible();
  await main.evaluate((pane) => {
    pane.scrollTop = pane.scrollHeight;
  });
  await opener.click();
  const picker = page.getByRole("dialog");
  await picker
    .getByRole("radio", { name: messages.project_detail_gathering })
    .click();
  const creation = page.waitForRequest(create);
  await picker
    .getByRole("button", { name: messages.project_workspace_activity_create })
    .click();
  const retry = main.getByRole("button", {
    name: messages.project_create_check_again,
  });
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(
    main.getByText(messages.mapping_draft_unconfirmed),
  ).toBeInViewport({ ratio: 1 });
  const check = page.waitForRequest(resolve);
  await retry.press("Enter");
  const reference = z.object({ draftSlugId: z.string() });
  expect((await check).postDataJSON()).toEqual(
    reference.parse((await creation).postDataJSON()),
  );
  await expect(retry).toBeEnabled();
  expect(writes).toBe(1);
});

test("New activity stays dismissible while sources load and only reports creation on submit", async ({
  page,
}) => {
  await setup(page);
  const sources = Promise.withResolvers<undefined>();
  const creation = Promise.withResolvers<undefined>();
  await page.route("**/conversation/draft/linked/sources", async (route) => {
    await sources.promise;
    await route.fallback();
  });
  await page.route("**/conversation/draft/gathering/create", async (route) => {
    await creation.promise;
    await route.fulfill({ status: 400 });
  });
  await page.goto(projectPath);
  const opener = page.getByRole("main").getByRole("button", {
    name: messages.project_detail_new_conversation,
  });
  const picker = page.getByRole("dialog", {
    name: messages.project_detail_new_conversation,
  });
  const create = picker.getByRole("button", {
    name: messages.project_workspace_activity_create,
    exact: true,
  });
  try {
    await opener.click();
    await expect(picker.getByText(messages.selector_loading)).toBeVisible();
    await expect(create).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await opener.click();
    const gathering = picker.getByRole("radio", {
      name: messages.project_detail_gathering,
    });
    await gathering.press("Space");
    await expect(gathering).toBeChecked();
    await expect(create).toBeDisabled();
    sources.resolve(undefined);
    await create.click();
    await expect(
      picker.getByRole("button", {
        name: messages.project_workspace_activity_creating,
      }),
    ).toBeDisabled();
    creation.resolve(undefined);
    await expect(create).toBeEnabled();
    await expect(gathering).toBeChecked();
  } finally {
    sources.resolve(undefined);
    creation.resolve(undefined);
  }
});

test("New activity and its source selection share one dialog through loading, Back and creation", async ({
  page,
}) => {
  await setup(page);
  const source = {
    slugId: "garden01",
    title: "Garden ideas",
    conversationType: "gathering",
    status: "closed",
  };
  await page.route("**/conversation/draft/linked/sources", (route) =>
    route.fulfill({ json: { sources: [source] } }),
  );
  const fieldId = crypto.randomUUID();
  const contributions = {
    sourceType: "gathering",
    responseFormat: [
      { fieldId, label: "Idea", required: true, characterLimit: 200 },
    ],
    responses: ["More trees", "Wider paths"].map((value, index) => ({
      responseSlugId: `idea${String(index)}`,
      sourceVersion: crypto.randomUUID(),
      answers: [{ fieldId, value }],
    })),
  };
  const loading = Promise.withResolvers<undefined>();
  const contributionsPath = "**/conversation/draft/linked/contributions";
  await page.route(contributionsPath, (route) =>
    route.fulfill({ json: contributions }),
  );
  await page.route(
    contributionsPath,
    async (route) => {
      await loading.promise;
      await route.fulfill({ status: 503 });
    },
    { times: 2 },
  );
  await page.route("**/conversation/draft/linked/create", (route) =>
    route.fulfill({
      json: z
        .object({ draftSlugId: z.string() })
        .parse(route.request().postDataJSON()),
    }),
  );
  await page.goto(projectPath);
  await page
    .getByRole("main")
    .getByRole("button", { name: messages.project_detail_new_conversation })
    .click();
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    dialog.getByRole("button", { name, exact: true });
  const create = button(messages.project_workspace_activity_create);
  const type = dialog.getByRole("radio", {
    name: messages.project_detail_prioritization,
  });
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: source.title }).click();
  await type.click();
  try {
    await create.click();
    await expect(dialog.getByRole("progressbar")).toBeVisible();
    await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  } finally {
    loading.resolve(undefined);
  }
  await button(messages.auth_retry).click();
  await expect(dialog.getByText("2 selected")).toBeVisible();
  await expect(dialog).toHaveAccessibleName(messages.linked_picker_choose);
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(
    1,
  );
  await page.goBack();
  await expect(create).toBeFocused();
  await expect(type).toBeChecked();
  await expect(dialog.getByRole("combobox")).toContainText(source.title);
  await create.press("Enter");
  const first = dialog.getByRole("checkbox", { name: "More trees" });
  await first.uncheck();
  await button(messages.project_detail_new_conversation).click();
  await expect(button(messages.editor_keep_editing)).toBeFocused();
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(first).not.toBeChecked();
  await expect(button(messages.project_detail_new_conversation)).toBeFocused();
  await page.goBack();
  await expect(button(messages.editor_keep_editing)).toBeFocused();
  await page.goBack();
  await expect(first).not.toBeChecked();
  await button(messages.linked_picker_apply).click();
  await expect(page).toHaveURL(/\/manage\/draft\/[\w-]+$/);
  await page.goBack();
  await expect(page).toHaveURL(projectPath);
  await expect(dialog).toHaveCount(0);
});

test("a Mapping follow-up recommends only approved statements and keeps choices across views", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  const source = {
    slugId: "garden01",
    title: "Garden ideas",
    conversationType: "polis",
    status: "closed",
  };
  await page.route("**/conversation/draft/linked/sources", (route) =>
    route.fulfill({ json: { sources: [source] } }),
  );
  const opinions = Array.from({ length: 102 }, (_, index) => ({
    opinionSlugId: `idea${String(index)}`,
    sourceVersion: crypto.randomUUID(),
    content: `<p>Proposal ${String(index)}</p>`,
    voteCount: index,
  }));
  await page.route(
    "**/conversation/draft/linked/mapping-catalogue",
    (route) => {
      expect(route.request().postDataJSON()).toEqual({
        projectSlugId,
        sourceConversationSlugId: source.slugId,
      });
      return route.fulfill({
        json: {
          kind: "ranked",
          opinions,
          outcomes: {
            approved: {
              qualifiedOpinionIds: ["idea101", "idea1"],
              lowerRankedOpinionIds: ["idea2"],
            },
            rejected: {
              qualifiedOpinionIds: ["idea2"],
              lowerRankedOpinionIds: [],
            },
            divisive: {
              qualifiedOpinionIds: [],
              lowerRankedOpinionIds: ["idea1"],
            },
          },
        },
      });
    },
  );
  await page.route("**/conversation/draft/linked/create", (route) =>
    route.fulfill({ status: 400 }),
  );
  await page.goto(projectPath);
  const activity = page.getByRole("dialog", {
    name: messages.project_detail_new_conversation,
  });
  await page
    .getByRole("main")
    .getByRole("button", { name: messages.project_detail_new_conversation })
    .click();
  await activity.getByRole("combobox").click();
  await page.getByRole("option", { name: source.title }).click();
  await activity
    .getByRole("radio", { name: messages.project_detail_prioritization })
    .click();
  await activity
    .getByRole("button", { name: messages.project_workspace_activity_create })
    .click();
  const picker = page.getByRole("dialog", {
    name: messages.linked_picker_choose,
  });
  await expect(picker.getByText("2 selected")).toBeVisible();
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await picker
    .getByRole("button", {
      name: messages.project_detail_new_conversation,
      exact: true,
    })
    .click();
  const create = activity.getByRole("button", {
    name: messages.project_workspace_activity_create,
  });
  await expect(create).toBeFocused();
  await create.click();
  const rows = picker.getByRole("checkbox");
  await expect(rows.first()).toHaveAccessibleName(/Proposal 101/);
  await expect(rows.first()).toBeChecked();
  await expect(rows.last()).not.toBeChecked();
  await expect(
    picker.getByText(messages.polis_analysis_lower_ranked),
  ).toBeVisible();
  const search = picker.getByRole("searchbox");
  await search.fill("Proposal 2");
  await expect(rows).toHaveCount(1);
  await expect(
    picker.getByText(messages.polis_analysis_lower_ranked),
  ).toBeVisible();
  await search.clear();
  const selection = picker.getByRole("button", {
    name: messages.linked_selection_menu,
    exact: true,
  });
  const menu = page.getByRole("dialog", {
    name: messages.linked_selection_menu,
    exact: true,
  });
  await selection.click();
  await menu
    .getByRole("button", { name: messages.linked_picker_deselect_all })
    .click();
  await expect(picker.getByText("0 selected")).toBeVisible();
  await selection.click();
  await menu
    .getByRole("button", {
      name: messages.linked_mapping_select_all,
      exact: true,
    })
    .click();
  await expect(picker.getByText("102 selected")).toBeVisible();
  await selection.click();
  await menu
    .getByRole("button", { name: messages.linked_picker_select_recommended })
    .click();
  await expect(picker.getByText("2 selected")).toBeVisible();
  await picker
    .getByRole("combobox", { name: messages.polis_filter_title })
    .click();
  await page
    .getByRole("option", { name: messages.polis_analysis_rejected })
    .click();
  await rows.first().click();
  await expect(picker.getByText("3 selected")).toBeVisible();
  const help = picker.getByRole("button", { name: /Learn more/ });
  await help.click();
  await expect(
    page.getByText(messages.linked_picker_recommended_help),
  ).toBeVisible();
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await page
    .getByRole("button", { name: messages.linked_picker_choose, exact: true })
    .click();
  await expect(help).toBeFocused();
  await picker
    .getByRole("combobox", { name: messages.polis_filter_title })
    .click();
  await page.getByRole("option", { name: messages.submission_all }).click();
  await search.fill("Proposal 37");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toBeChecked();
  await expect(picker.getByText("3 selected")).toBeVisible();
  const submission = page.waitForRequest("**/conversation/draft/linked/create");
  await picker
    .getByRole("button", { name: messages.linked_picker_apply })
    .click();
  expect((await submission).postDataJSON()).toMatchObject({
    source: {
      selection: {
        selectedOpinions: [101, 1, 2].map((index) => ({
          opinionSlugId: opinions[index].opinionSlugId,
          sourceVersion: opinions[index].sourceVersion,
        })),
      },
    },
  });
});

test("a Gathering card opens linked creation with its draft and target selected", async ({
  page,
}) => {
  await setup(page);
  await page.goto(projectPath);
  const draft = page.getByRole("article").filter({ hasText: "Ideas" });
  await draft.getByRole("button", { name: /Ideas/ }).click();
  const menu = page.getByRole("dialog", { name: /Ideas/ });
  const linked = (activity: string) =>
    menu.getByRole("button", {
      name: messages.linked_create_target.replace("{activity}", activity),
    });
  await expect(
    menu.getByRole("button", {
      name: messages.linked_conversation_project_create_amendment,
    }),
  ).toBeVisible();
  await expect(linked(messages.project_detail_prioritization)).toBeVisible();
  await linked(messages.project_detail_polis).click();
  const picker = page.getByRole("dialog", {
    name: messages.project_detail_new_conversation,
  });
  await expect(picker.getByRole("combobox")).toContainText("Ideas");
  await expect(
    picker.getByRole("radio", { name: messages.project_detail_polis }),
  ).toBeChecked();
});

test("a pending shortcut keeps keyboard focus and submits only once", async ({
  page,
}) => {
  await setup(page);
  const creation = Promise.withResolvers<undefined>();
  let writes = 0;
  await page.route("**/conversation/draft/gathering/create", async (route) => {
    writes++;
    await creation.promise;
    await route.fulfill({ status: 400 });
  });
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const shortcut = main.getByRole("button", {
    name: messages.project_detail_gathering,
    exact: true,
  });
  try {
    await shortcut.press("Enter");
    await expect(shortcut).toHaveAttribute("aria-busy", "true");
    await expect(shortcut).toBeFocused();
    await expect(
      main.getByRole("button", {
        name: messages.project_detail_polis,
        exact: true,
      }),
    ).toBeDisabled();
    await page.keyboard.press("Enter");
  } finally {
    creation.resolve(undefined);
  }
  await expect(shortcut).toBeEnabled();
  await expect(shortcut).toBeFocused();
  expect(writes).toBe(1);
});

test("the pending count opens Setup while the moderation action stays available", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) => route.abort());
  await setup(page);
  await page.route("**/project/management/overview", (route) =>
    route.fulfill({
      json: {
        title,
        publishedCount: 1,
        draftCount: 0,
        conversations: [
          {
            title: "Ideas",
            conversationType: "gathering",
            status: "open",
            conversationSlugId: "ideas01",
            pendingSubmissionCount: 2,
          },
        ],
      } satisfies PostApiV1ProjectManagementOverviewResponse,
    }),
  );
  await page.goto(projectPath);
  const card = page
    .getByRole("article")
    .filter({ hasText: messages.submission_pending });
  await expect(card.getByRole("link", { name: "Ideas" })).toHaveAttribute(
    "href",
    "/manage/activity/ideas01",
  );
  await card.getByRole("button", { name: /Actions/ }).click();
  await expect(
    page.getByText(messages.project_conversation_actions_moderate),
  ).toHaveAttribute("href", "/manage/activity/ideas01/moderation");
  await page.keyboard.press("Escape");
  const count = card.getByText(messages.submission_pending);
  await expect(count).toBeVisible();
  await count.click({ force: true });
  await expect(page).toHaveURL("/manage/activity/ideas01");
});

test("Back from a loaded activity restores the project and its cards", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.route("**/api/v1/**", (route) => route.abort());
  await setup(page);
  await page.route("**/conversation/management/resolve", (route) =>
    route.fulfill({ json: { method: "qv", projectSlugId } }),
  );
  await page.route("**/conversation/management/qv/setup", (route) =>
    route.fulfill({
      json: {
        conversationSlugId: "budget02",
        projectSlugId,
        sourceVersion: "e6a558a1-656f-4352-bcff-7d37e9d68002",
        conversationTitle: "Budget",
        allowOpposition: true,
        isClosed: false,
        itemSet: { revision: 1, editing: { allowed: true }, items: [] },
        surveyConfig: null,
      },
    }),
  );
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const activity = main.locator('a[href="/manage/activity/budget02"]');
  await activity.first().click();
  await expect(page).toHaveTitle("Budget · Agora");
  await page.goBack();
  await expect(page).toHaveURL(projectPath);
  await expect(main.getByRole("heading", { name: title })).toBeVisible();
  await expect(activity.first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("Done directs a pending banner edit to Save and Escape protects it", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 340, height: 720 });
  await page.goto(`/ar${projectPath}/settings`);
  const save = page.getByRole("button", { name: ar.project_banner_save });
  const mint = page.getByRole("radio", { name: ar.project_banner_mint });
  await mint.click();
  await page
    .getByRole("button", { name: ar.authoring_done, exact: true })
    .click();
  await expect(save).toBeFocused();
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: ar.editor_discard_title });
  await discard.getByRole("button", { name: ar.editor_keep_editing }).click();
  await expect(mint).toBeChecked();
  await expect(save).toBeEnabled();
});

test("Project details stays editable while the inline banner recovers", async ({
  page,
}) => {
  await setup(page);
  const image = "https://images.example.test/garden.svg";
  await page.route(image, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="20"><rect width="100" height="20" fill="green"/></svg>',
    }),
  );
  let unavailable = true;
  await page.route("**/api/v1/project/management/banner/read", (route) =>
    unavailable
      ? route.fulfill({ status: 503 })
      : route.fulfill({
          json: {
            revision: "0".repeat(64),
            uploadsEnabled: true,
            automaticGradient: "sky",
            banner: { url: image },
          },
        }),
  );
  await page.goto(projectPath);
  await page
    .getByRole("link", {
      name: `Edit: ${messages.project_create_name}`,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  const name = dialog.getByRole("textbox", {
    name: messages.project_create_name,
    exact: true,
  });
  await name.fill("Garden draft");
  await expect(
    dialog.getByText(messages.project_banner_read_failed),
  ).toBeVisible();
  unavailable = false;
  await dialog
    .getByRole("region", { name: messages.project_banner_title })
    .getByRole("button", { name: messages.auth_retry })
    .click();
  const preview = dialog.getByRole("img", {
    name: messages.project_header_background_preview,
  });
  await expect(preview).toHaveAttribute("src", image);
  await expect(preview).toBeVisible();
  await expect(name).toHaveValue("Garden draft");
});

test("a lost banner save checks the exact gradient and keeps the edit on conflict", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 720 });
  const initial = "0".repeat(64);
  const concurrent = "1".repeat(64);
  const writes: unknown[] = [];
  await page.route("**/api/v1/project/management/banner/read", (route) =>
    route.fulfill({
      json: {
        revision: [initial, concurrent, "2".repeat(64)][writes.length],
        uploadsEnabled: false,
        automaticGradient: "mint",
        gradient: [undefined, "peach", "mint"][writes.length],
      },
    }),
  );
  await page.route("**/api/v1/project/management/banner/save", (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    return route.abort("connectionreset");
  });
  await page.goto(projectPath);
  await page
    .getByRole("link", {
      name: `Edit: ${messages.project_create_name}`,
      exact: true,
    })
    .click();
  const mint = page.getByRole("radio", { name: messages.project_banner_mint });
  const save = page.getByRole("button", { name: messages.project_banner_save });
  await expect(mint).toBeVisible();
  await expect(save).toHaveCount(0);
  await mint.press("Space");
  await expect(mint).toBeChecked();
  await save.click();
  await expect(page.getByText(messages.project_banner_conflict)).toBeVisible();
  await expect(mint).toBeChecked();
  await page
    .getByRole("button", { name: messages.project_banner_keep_edit })
    .click();
  await expect(mint).toBeFocused();
  await save.click();
  await expect(page.getByText(messages.project_banner_saved)).toBeFocused();
  await expect(mint).toBeChecked();
  await expect(save).toHaveCount(0);
  expect(writes).toEqual(
    [initial, concurrent].map((expectedRevision) => ({
      projectSlugId,
      expectedRevision,
      change: { kind: "gradient", gradient: "mint" },
    })),
  );
});

test("closing the credits editor while loading lets the overview finish its read", async ({
  page,
}) => {
  await setup(page);
  const gate = Promise.withResolvers<undefined>();
  await page.route("**/project/management/attributions/read", async (route) => {
    await gate.promise;
    await route.fallback();
  });
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const credits = main.getByRole("link", {
    name: messages.project_create_credits,
  });
  try {
    await credits.click();
    const settings = page.getByRole("dialog", {
      name: messages.project_detail_settings,
      exact: true,
    });
    await settings
      .getByRole("button", {
        name: messages.project_workspace_edit_public_credits,
      })
      .click();
    const editor = page.getByRole("dialog", {
      name: messages.project_workspace_edit_public_credits,
    });
    await expect(editor).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
  } finally {
    gate.resolve(undefined);
  }
  await expect(credits).toContainText("Local collective");
});

test("ownership retries independently of credits and returns focus to the recovered row", async ({
  page,
}) => {
  await setup(page);
  let reads = 0;
  await page.route("**/project/management/ownership/read", (route) => {
    reads++;
    return reads <= 2 ? route.fulfill({ status: 503 }) : route.fallback();
  });
  await page.goto(projectPath);
  const main = page.getByRole("main");
  const retry = main.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await expect(main.getByText("Local collective")).toBeVisible();
  await retry.press("Enter");
  const owner = main.getByRole("link", {
    name: messages.project_summary_managed_by,
  });
  await expect(owner).toHaveAccessibleDescription("Association");
  await expect(owner).toBeFocused();
  expect(reads).toBe(3);
});

test("summary targets original Settings controls and restores the opener through history", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(projectPath);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: title })).toBeVisible();
  await expect(main.getByText("Grow together")).toBeVisible();
  await expect(main.getByText("Local collective")).toBeVisible();
  const dialog = page.getByRole("dialog", {
    name: messages.project_detail_settings,
    exact: true,
  });
  const name = dialog.getByRole("textbox", {
    name: messages.project_create_name,
    exact: true,
  });
  const managedBy = main.getByRole("link", {
    name: messages.project_summary_managed_by,
    exact: true,
  });
  await expect(managedBy).toHaveAccessibleDescription("Association");
  await managedBy.press("Enter");
  await expect(
    dialog.getByRole("heading", {
      name: messages.project_create_owner_heading,
    }),
  ).toBeFocused();
  await expect(
    dialog.getByRole("button", {
      name: messages.project_ownership_invite_organization,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(managedBy).toBeFocused();
  for (const [label, field] of [
    [messages.project_create_name, name],
    [
      messages.project_create_body,
      dialog.getByRole("textbox", { name: messages.project_create_body }),
    ],
    [
      messages.project_create_credits,
      dialog.getByRole("button", {
        name: messages.project_workspace_edit_public_credits,
      }),
    ],
    [
      messages.project_create_authentication,
      dialog.getByRole("combobox", {
        name: messages.project_create_authentication,
      }),
    ],
  ] as const) {
    const opener = main.getByRole("link", {
      name: `Edit: ${label}`,
      exact: true,
    });
    await opener.scrollIntoViewIfNeeded();
    const top = await opener.evaluate((el) => el.getBoundingClientRect().top);
    await opener.press("Enter");
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
    await expect(name).toHaveValue(original);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(projectPath);
    await expect(opener).toBeFocused();
    await expect
      .poll(async () =>
        Math.abs(
          (await opener.evaluate((el) => el.getBoundingClientRect().top)) - top,
        ),
      )
      .toBeLessThan(2);
  }
  await page.goForward();
  await expect(
    dialog.getByRole("combobox", {
      name: messages.project_create_authentication,
    }),
  ).toBeFocused();
  await expect(
    dialog.getByRole("textbox", {
      name: messages.project_create_contact_email,
      exact: true,
    }),
  ).toBeAttached();
  await expect(
    dialog.getByRole("heading", { name: messages.project_banner_title }),
  ).toBeAttached();
  await page.goBack();
  await expect(
    main.getByRole("link", {
      name: `Edit: ${messages.project_create_authentication}`,
    }),
  ).toBeFocused();
});

test("closing a Gathering explains participation and warns about newly visible responses", async ({
  page,
}) => {
  await setup(page);
  let preferenceReads = 0;
  await page.route("**/management/participation-mode/get", (route) => {
    preferenceReads++;
    return route.abort();
  });
  await page.route("**/api/v1/project/management/overview", (route) =>
    route.fulfill({
      json: {
        title,
        directoryVisibility: "unlisted",
        publishedCount: 1,
        draftCount: 0,
        conversations: [
          {
            title: "Suggestions",
            conversationType: "gathering",
            status: "open",
            conversationSlugId: "ideas001",
            isIndexed: true,
            shareWhenClosed: true,
          },
        ],
      } satisfies PostApiV1ProjectManagementOverviewResponse,
    }),
  );
  await page.route("**/management/gathering/results-visibility/get", (route) =>
    route.fulfill({ json: { kind: "standalone", visibility: "while_closed" } }),
  );
  await page.goto(projectPath);
  await page
    .getByRole("article")
    .getByRole("button", { name: /Suggestions/ })
    .click();
  await page
    .getByRole("button", {
      name: messages.project_conversation_actions_close,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: messages.project_conversation_close_title,
  });
  await expect(
    dialog.getByText(messages.project_conversation_close_description),
  ).toBeVisible();
  await expect(
    dialog.getByText(messages.project_conversation_close_responses),
  ).toBeVisible();
  await expect(
    dialog.getByText(messages.project_conversation_close_project_page),
  ).toBeVisible();
  expect(preferenceReads).toBe(0);
});

test("confirm the right activity, recover by read and share the closed standalone activity", async ({
  page,
  context,
}) => {
  const { writes, reconnect } = await setup(page);
  await page.route("**/management/qv/results-visibility/get", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      conversationSlugId: "budget02",
    });
    return route.fulfill({ json: { visibility: "while_closed" } });
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/fr${projectPath}`);
  const draft = page.getByRole("article").filter({ hasText: "Ideas" });
  await draft.getByRole("button", { name: /Ideas/ }).click();
  const draftMenu = page.getByRole("dialog", { name: /Ideas/ });
  await expect(
    draftMenu.getByRole("button", {
      name: fr.project_workspace_draft_duplicate,
    }),
  ).toBeEnabled();
  await expect(draftMenu.getByRole("link")).toHaveCount(0);
  await expect(
    draftMenu.getByRole("button", {
      name: fr.project_conversation_actions_copy,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: /Budget.*#2/ }) });
  const trigger = card.getByRole("button", { name: /Budget.*#2/ });
  const menu = page.getByRole("dialog", { name: /Budget.*#2/ });
  await trigger.press("Enter");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(writes).toEqual([]);
  await trigger.click();
  await expect(
    menu.getByRole("button", { name: fr.project_workspace_activity_duplicate }),
  ).toBeEnabled();
  const close = menu.getByRole("button", {
    name: fr.project_conversation_actions_close,
    exact: true,
  });
  await close.click();
  const confirmation = page.getByRole("dialog", {
    name: fr.project_conversation_close_title,
  });
  await expect(confirmation.getByText(/Budget.*#2/)).toBeVisible();
  await expect(
    confirmation.getByRole("button", { name: fr.project_create_cancel }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(writes).toEqual([]);
  await trigger.click();
  await close.click();
  await expect(
    confirmation.getByText(fr.project_conversation_close_results),
  ).toBeVisible();
  await expect(
    confirmation.getByText(fr.project_conversation_close_project_page),
  ).toHaveCount(0);
  await confirmation
    .getByRole("button", {
      name: fr.project_conversation_actions_close,
      exact: true,
    })
    .click();
  await expect(trigger).toBeFocused();
  await expect(page.getByText(fr.settings_change_unconfirmed)).toBeVisible();
  await trigger.click();
  reconnect();
  await menu
    .getByRole("button", { name: fr.project_create_check_again })
    .click();
  await expect(trigger).toBeFocused();
  await expect(
    page.getByText(fr.project_conversation_actions_closed),
  ).toBeVisible();
  await expect(card.getByText(fr.conversation_status_closed)).toBeVisible();
  expect(writes).toEqual(["close"]);
  await trigger.click();
  const live = menu.getByRole("link", {
    name: fr.project_workspace_view_live_page,
  });
  await expect(live).toHaveAttribute("href", "/fr/activity/budget02");
  await expect(live).toHaveAttribute("target", "_blank");
  await menu
    .getByRole("button", { name: fr.project_conversation_actions_copy })
    .click();
  await expect(trigger).toBeFocused();
  await expect(
    page.getByText(fr.project_conversation_actions_copied),
  ).toBeVisible();
  const link = new URL("/fr/activity/budget02", page.url()).href;
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await trigger.click();
  await menu
    .getByRole("button", { name: fr.project_conversation_actions_copy })
    .click();
  const manual = menu.getByRole("textbox", {
    name: fr.participant_share_copy_fallback,
  });
  await expect(manual).toBeFocused();
  await expect(manual).toHaveValue(link);
  await menu
    .getByRole("button", {
      name: fr.project_conversation_actions_reopen,
      exact: true,
    })
    .click();
  const reopen = page.getByRole("dialog", {
    name: fr.project_conversation_reopen_title,
  });
  await expect(
    reopen.getByText(fr.project_conversation_reopen_results),
  ).toBeVisible();
  expect(writes).toEqual(["close"]);
  await reopen
    .getByRole("button", {
      name: fr.project_conversation_actions_reopen,
      exact: true,
    })
    .click();
  await expect(
    page.getByText(fr.project_conversation_actions_reopened),
  ).toBeVisible();
  await expect(card.getByText(fr.conversation_status_open)).toBeVisible();
  expect(writes).toEqual(["close", "open"]);
});
