import { expect, type Locator, type Page, test } from "@playwright/test";
import { z } from "zod";

import type {
  PostApiV1ConversationDraftComparisonsResolveResponse,
  PostApiV1ConversationDraftGatheringResolveResponse,
  PostApiV1ConversationDraftMappingPreviewResponse,
  PostApiV1ConversationDraftMappingResolveResponse,
  PostApiV1ConversationDraftQvResolveResponse,
  PostApiV1ProjectManagementListResponse,
} from "../src/lib/api/generated/types.gen.js";
import messages from "../messages/en.json" with { type: "json" };
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const draftSlugId = "qB-lWum";
const projectSlugId = "mEiwYH9";
const draftUrl = `/manage/draft/${draftSlugId}`;
const conversationTitle = "Where should we plant trees?";
const draft = { draftSlugId, projectSlugId, revision: 4 };
const retryLater = {
  status: 503,
  headers: {
    "Retry-After": "30",
    "Access-Control-Expose-Headers": "Retry-After",
  },
};
const project = {
  title: "Town planning",
  emailUpdatesEnabled: false,
  preModerationEnabled: false,
};
const practiceContext = {
  project,
  emailUpdatesEnabled: false,
  participationMode: "guest",
} as const;
const question = {
  required: true,
  isPublicAggregateSuppressionEnabled: true,
  multiple: false,
} as const;
const seedItems = [
  "<p>Plant trees near schools</p>",
  "<p>Restore the park canopy</p>",
  "<p>Shade the cycle route</p>",
  "<p>Plant trees near bus stops</p>",
];
const draftSeedItemSlugIds = [
  "iCfIrU9wqAGKmEw0zVcP8A",
  "BafzgbPSpj6T8zu1KzsxoA",
  "xMV0M-yVJU0RynC5KgjroQ",
  "SpIt88c9LOKy3bCqPKhS2Q",
];
const draftSettings = {
  projectParticipationMode: "guest",
  defaults: {
    directoryVisibility: "listed",
    preModerationEnabled: false,
    emailUpdatesEnabled: false,
    canConfigureEmailUpdates: true,
    hasContactEmail: false,
  },
  settings: {
    participation: { participationModeSettingsSource: "project_inherited" },
    surveyConfig: null,
    isIndexed: true,
    conversationEmailUpdateEnabledOverride: null,
  },
} satisfies Pick<
  Extract<PostApiV1ConversationDraftMappingResolveResponse, { kind: "draft" }>,
  "settings" | "defaults" | "projectParticipationMode"
>;
const mapping = {
  ...draftSettings,
  kind: "draft",
  draft: {
    ...draft,
    conversationTitle,
    conversationBody: "<p>Choose streets for the first planting.</p>",
    votingPresentation: "list",
    allowParticipantStatements: false,
    aiLabelingEnabled: true,
    preferredOpinionGroupCount: null,
    communityResultsVisibility: "everyone",
    seedOpinions: [
      { draftSeedSlugId: "tR4eeOTjts8T-Yin-MockQ", content: seedItems[0] },
    ],
  },
} satisfies PostApiV1ConversationDraftMappingResolveResponse;
const gathering = {
  defaults: draftSettings.defaults,
  settings: draftSettings.settings,
  ...practiceContext,
  kind: "draft",
  project: {
    ...project,
    participationMode: "guest",
    bannerImageUrl: "https://images.example.org/garden.png",
  },
  responseVisibility: "everyone",
  draft: {
    ...draft,
    change: {
      conversationTitle,
      responseFormat: [
        {
          fieldId: "79adaad5-29c8-4d3e-860f-1ec291faec2b",
          label: "Where is shade needed?",
          required: true,
          characterLimit: 160,
        },
      ],
      allowNewResponses: true,
      responseVisibility: "everyone",
      participation: { participationModeSettingsSource: "project_inherited" },
    },
  },
} satisfies PostApiV1ConversationDraftGatheringResolveResponse;

test.beforeEach(async ({ page }) => {
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            access: "managing",
            projectSlugId,
            title: project.title,
            directoryVisibility: "listed",
            managingOrganizationNames: ["Planning team"],
            managementOrganizationSlugIds: ["tR4eeOT"],
            conversationCount: 1,
          },
        ],
      } satisfies PostApiV1ProjectManagementListResponse,
    }),
  );
});

// Register after the broad draft handler. Only the outer Setup page may
// read the source catalog and saved project order, never the practice frame.
async function openDraft({
  page,
  conversationType,
}: {
  page: Page;
  conversationType: "gathering" | "polis" | "prioritizing";
}) {
  const card = { title: conversationTitle, status: "draft", conversationType };
  for (const [operation, json] of [
    [
      "conversation/draft/linked/sources",
      { sources: [{ ...card, slugId: draftSlugId }] },
    ],
    [
      "project/management/navigation",
      {
        access: "managing",
        title: project.title,
        conversations: [{ ...card, draftSlugId }],
      },
    ],
  ] as const) {
    await page.route(`**/api/v1/${operation}`, (route) => {
      const request = route.request();
      expect(request.frame()).toBe(page.mainFrame());
      expectBearerToken(request);
      expect(request.postDataJSON()).toEqual({ projectSlugId });
      return route.fulfill({ json });
    });
  }
  await page.goto(draftUrl);
}

test("a Gathering draft denial followed by a failed refresh offers Retry", async ({
  page,
}) => {
  const resolve = "**/api/v1/conversation/draft/gathering/resolve";
  await page.route("**/api/v1/conversation/draft/**/resolve", (route) =>
    route.fulfill({ json: { kind: "unavailable" } }),
  );
  await page.route(resolve, (route) => route.fulfill({ json: gathering }));
  await openDraft({ page, conversationType: "gathering" });
  const main = page.getByRole("main");
  const title = main.getByRole("heading", { name: conversationTitle });
  await expect(title).toBeVisible();
  const refresh = () =>
    page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
  await page.route(resolve, (route) => route.fulfill({ status: 403 }), {
    times: 1,
  });
  await refresh();
  await expect(
    main.getByRole("heading", { name: messages.management_unavailable_title }),
  ).toBeVisible();
  await page.route(resolve, (route) => route.fulfill(retryLater), { times: 1 });
  await refresh();
  const retry = main.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  await expect(title).toHaveCount(0);
  await retry.press("Enter");
  await expect(title).toBeVisible();
});

test("a Gathering outage preserves unsaved work until the project list confirms loss of access", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/api/v1/conversation/draft/**/resolve", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/gathering/resolve")
        ? gathering
        : { kind: "unavailable" },
    }),
  );
  await openDraft({ page, conversationType: "gathering" });
  const approval = page.getByRole("combobox", {
    name: messages.gathering_approval_heading,
  });
  await approval.click();
  await page
    .getByRole("option", { name: messages.pre_moderation_on, exact: true })
    .click();
  const stagedSave = page.getByRole("banner").getByRole("button", {
    name: messages.participant_statement_draft_save,
  });
  await expect(stagedSave).toBeVisible();
  await approval.click();
  await page
    .getByRole("option", {
      name: messages.pre_moderation_inherit.replace(
        "{choice}",
        messages.pre_moderation_off,
      ),
      exact: true,
    })
    .click();
  await expect(stagedSave).toBeHidden();
  await page
    .getByRole("button", { name: messages.conversation_settings_edit_name })
    .click();
  const title = page.getByRole("textbox", {
    name: messages.conversation_settings_name,
    exact: true,
  });
  const unsaved = "Unpublished proposal";
  await title.fill(unsaved);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await page.route("**/api/v1/conversation/draft/**/resolve", (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.route("**/api/v1/project/management/**", (route) =>
    route.fulfill(retryLater),
  );
  const refresh = async () => {
    await page.clock.fastForward(16_000);
    const checked = page.waitForResponse("**/api/v1/project/management/list");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    return (await checked).status();
  };
  expect(await refresh()).toBe(503);
  const staged = page.getByRole("heading", { name: unsaved, exact: true });
  await expect(staged).toBeVisible();
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({ json: { projects: [] } }),
  );
  expect(await refresh()).toBe(200);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: messages.management_unavailable_title }),
  ).toBeVisible();
  await expect(staged).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: conversationTitle }),
  ).toHaveCount(0);
});

type MappingResolution = Extract<
  PostApiV1ConversationDraftMappingResolveResponse,
  { kind: "draft" }
>;
const mappingReceipt = z.object({ saveId: z.uuidv4() });

async function saveWithKeyboard(save: Locator) {
  const release = Promise.withResolvers<undefined>();
  const started = Promise.withResolvers<undefined>();
  await save.page().route(
    "**/api/v1/conversation/draft/**/save",
    async (route) => {
      started.resolve(undefined);
      await release.promise;
      await route.fallback();
    },
    { times: 1 },
  );
  try {
    await expect(save).toBeEnabled();
    await save.press("Enter");
    await started.promise;
    await expect(save).toHaveAttribute("aria-busy", "true");
    await expect(save).toBeDisabled();
    await expect(save).toBeFocused();
    await save.press("Enter");
  } finally {
    release.resolve(undefined);
  }
}

async function openMappingEditor({
  page,
  current,
}: {
  page: Page;
  current: () => MappingResolution;
}) {
  await page.route("**/api/v1/conversation/draft/**/resolve", (route) => {
    expectBearerToken(route.request());
    return route.fulfill({
      json: route.request().url().endsWith("/mapping/resolve")
        ? current()
        : { kind: "unavailable" },
    });
  });
  await page.route("**/api/v1/conversation/draft/linked/review", (route) =>
    route.fulfill({
      json: {
        draftSlugId,
        revision: current().draft.revision,
        review: { kind: "none" },
      },
    }),
  );
  await openDraft({ page, conversationType: "polis" });
  const save = page.getByRole("banner").getByRole("button", {
    name: messages.participant_statement_draft_save,
    exact: true,
  });
  const done = page.getByRole("dialog").getByRole("button", {
    name: messages.authoring_done,
    exact: true,
  });
  return { save, done };
}

test("AI usage opens inside the Mapping statement editor and Back preserves the draft", async ({
  page,
}) => {
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?*",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.turnstile = {
        render(node, options) {
          queueMicrotask(() => options.callback("suggestion-token"));
          return "widget";
        },
        reset() {}, remove() {}
      };`,
      }),
  );
  await page.route("**/draft/mapping/seed-suggestions/generate", (route) =>
    route.fulfill({ status: 422 }),
  );
  await page.route("**/conversation/ai/usage", (route) =>
    route.fulfill({ json: { usedPercent: 100 } }),
  );
  await openMappingEditor({
    page,
    current: () => ({ ...mapping, canRequestSeedSuggestions: true }),
  });
  await page
    .getByRole("button", { name: messages.authoring_add_statement })
    .click();
  const dialog = page.getByRole("dialog");
  const field = dialog.getByRole("textbox");
  await field.fill("Trees by the school");
  await dialog
    .getByRole("button", { name: messages.authoring_request_seed_suggestions })
    .click();
  const usage = dialog.getByRole("link", { name: messages.settings_ai_usage });
  await usage.click();
  await expect(dialog).toHaveAccessibleName(messages.settings_ai_usage);
  await expect(dialog.getByText(messages.ai_allowance_help)).toBeVisible();
  await expect(page.locator("[data-dialog-overlay]")).toHaveCount(1);
  await dialog
    .getByRole("button", { name: messages.authoring_add_statement })
    .click();
  await expect(page).toHaveURL(draftUrl);
  await expect(field).toHaveText("Trees by the school");
  await expect(usage).toBeFocused();
});

test("draft Settings keeps local input and keyboard Retry through a failed refresh", async ({
  page,
}) => {
  const { save, done } = await openMappingEditor({
    page,
    current: () => mapping,
  });
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
  });
  const opener = page.getByRole("link", {
    name: messages.conversation_settings_title,
  });
  await expect(opener).toBeVisible();
  const release = Promise.withResolvers<undefined>();
  let retrying = false;
  await page.route("**/conversation/draft/mapping/resolve", async (route) => {
    if (retrying) {
      await release.promise;
      await route.fulfill({ json: mapping });
    } else {
      await route.fulfill(retryLater);
    }
  });
  await opener.click();
  const retry = settings.getByRole("button", { name: messages.auth_retry });
  await expect(retry).toBeVisible();
  const discovery = settings.getByRole("checkbox", {
    name: messages.conversation_settings_discovery,
  });
  await discovery.click();
  await expect(discovery).not.toBeChecked();
  await expect(done).toBeDisabled();
  retrying = true;
  try {
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-busy", "true");
    await expect(retry).toBeFocused();
  } finally {
    release.resolve(undefined);
  }
  await expect(retry).toBeHidden();
  await expect(discovery).not.toBeChecked();
  await done.click();
  await expect(save).toBeEnabled();
  await expect(opener).toBeFocused();
});

test("Mapping retries generation and loads the new draft revision before publication", async ({
  page,
}) => {
  const id = crypto.randomUUID();
  const selection = {
    sourceType: "gathering",
    sourceConversationSlugId: "garden01",
    closeSourceOnPublish: false,
    selectedResponses: [
      { responseSlugId: "idea001", sourceVersion: crypto.randomUUID() },
    ],
  };
  const suggestion = {
    suggestionId: crypto.randomUUID(),
    content: "Protect the old orchard",
    accepted: true,
  };
  let status: "failed" | "queued" | "ready" = "failed";
  const generation = () => ({
    id,
    status,
    stateVersion: status === "failed" ? 1 : status === "queued" ? 2 : 3,
    omittedCandidates: 0,
  });
  const revision = () => draft.revision + Number(status === "ready");
  await page.route("**/conversation/draft/**/resolve", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/mapping/resolve")
        ? {
            ...mapping,
            draft: { ...mapping.draft, revision: revision() },
            publicationOwners: [
              {
                organizationSlugId: "tR4eeOT",
                name: "Planning team",
              },
            ],
          }
        : { kind: "unavailable" },
    }),
  );
  await page.route("**/conversation/draft/linked/review", (route) =>
    route.fulfill({
      json: {
        draftSlugId,
        revision: revision(),
        review: {
          kind: "selected",
          sourceTitle: "Garden ideas",
          canCloseSource: true,
          needsRefresh: false,
          selection,
          mappingGeneration: { ...generation(), canRetry: status === "failed" },
          mappingSuggestions: status === "ready" ? [suggestion] : [],
        },
      },
    }),
  );
  await page.route("**/linked/retry-mapping-generation", (route) => {
    status = "queued";
    return route.fulfill({ json: generation() });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openDraft({ page, conversationType: "polis" });
  const publish = page.getByRole("banner").getByRole("button", {
    name: messages.project_workspace_publish_tab,
  });
  const statements = page.getByRole("region", {
    name: messages.authoring_seed_opinions,
  });
  await statements.getByRole("button", { name: messages.auth_retry }).click();
  await expect(
    statements.getByText(messages.linked_mapping_generation_preparing),
  ).toBeVisible();
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAttribute("aria-busy", "true");
  const allow = page.getByRole("switch", {
    name: messages.conversation_settings_allow_opinions,
  });
  await allow.click();
  await expect(
    page.getByRole("banner").getByRole("button", {
      name: messages.participant_statement_draft_save,
      exact: true,
    }),
  ).toBeEnabled();
  status = "ready";
  await expect(statements.getByText(suggestion.content)).toBeVisible({
    timeout: 10000,
  });
  await expect(allow).toBeChecked();
  await allow.click();
  await expect(publish).toBeEnabled();
  await publish.click();
  const confirmation = page.getByRole("dialog", {
    name: messages.project_workspace_publish_tab,
  });
  await expect(confirmation.getByRole("switch")).toBeChecked();
});

test("an empty Mapping blocks publication unless participants can contribute", async ({
  page,
}) => {
  const current: MappingResolution = {
    ...mapping,
    draft: { ...mapping.draft, seedOpinions: [] },
    publicationOwners: [
      { organizationSlugId: "tR4eeOT", name: "Planning team" },
    ],
  };
  const { save } = await openMappingEditor({ page, current: () => current });
  const warning = page.getByText(messages.authoring_mapping_min);
  const publish = page
    .getByRole("banner")
    .getByRole("button", { name: messages.project_workspace_publish_tab });
  await expect(warning).toBeVisible();
  await expect(publish).toBeDisabled();
  const allow = page.getByRole("switch", {
    name: messages.conversation_settings_allow_opinions,
  });
  await allow.click();
  await expect(warning).toBeHidden();
  await expect(save).toBeEnabled();
  await allow.click();
  await expect(warning).toBeVisible();
  await expect(save).toBeHidden();
  await expect(publish).toBeDisabled();
});

test("Mapping stages a description clear, a seed edit and Settings, then checks one lost batch reply", async ({
  page,
}) => {
  let saved: MappingResolution = mapping;
  const options = {
    votingPresentation: "one_at_a_time",
    allowParticipantStatements: true,
    aiLabelingEnabled: false,
    preferredOpinionGroupCount: 3,
    communityResultsVisibility: "facilitators_only",
  } as const;
  const participation = {
    participationModeSettingsSource: "conversation_override",
    participationMode: "email_verification",
  } as const;
  const writes: unknown[] = [];
  const seed = {
    ...mapping.draft.seedOpinions[0],
    content: "<p>Plant trees by the library</p>",
  };
  let checks = 0;
  const laterDescription = "Another facilitator's later edit";
  const releaseCheck = Promise.withResolvers<undefined>();
  await page.route(
    "**/api/v1/conversation/draft/save/outcome",
    async (route) => {
      const request = route.request();
      expectBearerToken(request);
      expect(request.method()).toBe("POST");
      const { saveId } = mappingReceipt.parse(writes[0]);
      expect(request.postDataJSON()).toEqual({ draftSlugId, saveId });
      if (++checks === 1) return route.fulfill({ json: { saved: false } });
      await releaseCheck.promise;
      // The receipt proves revision 5, even though revision 6 now has a body.
      saved = {
        ...saved,
        draft: {
          ...saved.draft,
          revision: 6,
          conversationBody: `<p>${laterDescription}</p>`,
        },
      };
      return route.fulfill({ json: { saved: true, revision: 5 } });
    },
  );
  await page.route("**/api/v1/conversation/draft/**/save", (route) => {
    expect(route.request().url()).toMatch(/\/mapping\/save$/);
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    saved = {
      ...saved,
      settings: { ...saved.settings, participation, shareWhenClosed: false },
      draft: {
        ...saved.draft,
        ...options,
        revision: saved.draft.revision + 1,
        conversationBody: undefined,
        seedOpinions: [seed],
      },
    };
    return route.abort("connectionreset");
  });
  const { save, done } = await openMappingEditor({
    page,
    current: () => saved,
  });
  await page
    .getByRole("radio", { name: messages.published_mapping_one_at_a_time })
    .check();
  await page
    .getByRole("switch", {
      name: messages.conversation_settings_allow_opinions,
    })
    .click();
  await page
    .getByRole("button", {
      name: messages.conversation_settings_edit_description,
    })
    .click();
  const description = page.getByRole("textbox", {
    name: messages.conversation_settings_description,
  });
  await expect(description).toHaveText(
    "Choose streets for the first planting.",
  );
  await description.fill("");
  await done.click();
  await page
    .getByRole("button", { name: messages.authoring_edit_statement })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("textbox")
    .fill("Plant trees by the library");
  await done.click();
  await page
    .getByRole("link", {
      name: messages.conversation_settings_title,
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await page
    .getByRole("checkbox", {
      name: messages.conversation_settings_share_when_closed,
    })
    .uncheck();
  await page
    .getByRole("switch", { name: messages.conversation_settings_ai_labels })
    .click();
  await page
    .getByRole("combobox", {
      name: messages.conversation_settings_preferred_groups,
    })
    .click();
  await page.getByRole("option", { name: /^3 / }).click();
  await page
    .getByRole("combobox", {
      name: messages.mapping_results_visibility_question,
    })
    .click();
  await page
    .getByRole("option", {
      name: messages.conversation_settings_facilitators,
      exact: true,
    })
    .click();
  await done.click();
  await expect(
    page.getByText("Choose streets for the first planting."),
  ).toHaveCount(0);
  await expect(page.getByText("Plant trees by the library")).toBeVisible();
  expect(writes).toEqual([]);
  await saveWithKeyboard(save);
  await expect(
    page.getByText(messages.mapping_draft_unconfirmed),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.getByText("Plant trees by the library")).toBeVisible();
  expect(writes).toHaveLength(1);
  const check = page.getByRole("button", {
    name: messages.project_create_check_again,
  });
  try {
    await check.press("Enter");
    await expect(check).toHaveAttribute("aria-busy", "true");
    await expect(check).toBeDisabled();
    await expect(save).not.toHaveAttribute("aria-busy", "true");
    await expect(save).toBeDisabled();
    await expect(check).toBeFocused();
    await expect(check).toHaveAccessibleDescription(
      messages.mapping_draft_unconfirmed,
    );
  } finally {
    releaseCheck.resolve(undefined);
  }
  await expect(
    page.getByText(messages.published_mapping_changes_saved, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(laterDescription)).toBeVisible();
  expect(checks).toBe(2);
  await expect(save).toBeHidden();
  expect(writes).toEqual([
    {
      draftSlugId,
      ...mappingReceipt.parse(writes[0]),
      expectedRevision: draft.revision,
      change: {
        kind: "batch",
        ...options,
        conversationBody: null,
        seeds: [{ kind: "seedOpinion", ...seed }],
      },
      settings: { participation, shareWhenClosed: false },
    },
  ]);
});

test("a denied Mapping receipt retires cached Setup and retains only the facilitator's text", async ({
  page,
}) => {
  const { save, done } = await openMappingEditor({
    page,
    current: () => mapping,
  });
  let writes = 0;
  await page.route("**/conversation/draft/mapping/save", (route) => {
    writes++;
    return route.abort("connectionreset");
  });
  await page.route("**/conversation/draft/save/outcome", (route) =>
    route.fulfill({ status: 404 }),
  );
  // Let the pre-save review succeed, but keep the next read offline.
  await page.route("**/conversation/draft/mapping/resolve", (route) =>
    writes === 0 ? route.fallback() : route.fulfill(retryLater),
  );
  await page
    .getByRole("button", { name: messages.authoring_edit_statement })
    .click();
  const mine = "Tree planting near the library";
  await page.getByRole("dialog").getByRole("textbox").fill(mine);
  await done.click();
  await save.click();
  await expect(
    page.getByRole("heading", { name: messages.conversation_edit_unpublished }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.auth_retry }),
  ).toBeVisible();
  await expect(page.getByText(mine, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: conversationTitle }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Choose streets for the first planting."),
  ).toHaveCount(0);
  await expect(save).toBeHidden();
  await expect(
    page.getByRole("button", { name: messages.project_create_check_again }),
  ).toBeHidden();
  expect(writes).toBe(1);
});

test("Mapping keeps text from a retired seed for review and requires another Save for the remaining edit", async ({
  page,
}) => {
  const writes: unknown[] = [];
  let saved: MappingResolution = mapping;
  const title = "More shade in town";
  await page.route("**/api/v1/conversation/draft/**/save", (route) => {
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    saved = {
      ...saved,
      draft: {
        ...saved.draft,
        revision: saved.draft.revision + 1,
        conversationTitle: title,
      },
    };
    return route.fulfill({ json: saved.draft });
  });
  const { save, done } = await openMappingEditor({
    page,
    current: () => saved,
  });
  await page
    .getByRole("button", { name: messages.authoring_edit_statement })
    .click();
  const text = "Plant in the central square";
  await page.getByRole("dialog").getByRole("textbox").fill(text);
  await done.click();
  await page
    .getByRole("button", { name: messages.conversation_settings_edit_name })
    .click();
  await page
    .getByRole("textbox", {
      name: messages.conversation_settings_name,
      exact: true,
    })
    .fill(title);
  await done.click();
  saved = {
    ...saved,
    draft: { ...saved.draft, revision: 5, seedOpinions: [] },
  };
  await save.click();
  const conflict = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  await expect(conflict.getByText(text)).toBeVisible();
  await expect(
    conflict.getByRole("radio", {
      name: new RegExp(messages.editor_conflict_mine),
    }),
  ).toBeDisabled();
  await conflict
    .getByRole("button", { name: messages.editor_conflict_cancel })
    .click();
  await expect(page.getByText(text)).toBeVisible();
  await save.click();
  await conflict
    .getByText(messages.editor_conflict_current, { exact: true })
    .click();
  await conflict
    .getByRole("button", { name: messages.editor_conflict_apply })
    .click();
  await expect(conflict).toBeHidden();
  expect(writes).toEqual([]);
  await save.click();
  await expect(save).toBeHidden();
  expect(writes).toEqual([
    {
      draftSlugId,
      ...mappingReceipt.parse(writes[0]),
      expectedRevision: 5,
      change: { kind: "batch", conversationTitle: title },
    },
  ]);
});

test("a draft can inherit strong verification without offering it as an override", async ({
  page,
}) => {
  await openMappingEditor({
    page,
    current: () => ({
      ...mapping,
      projectParticipationMode: "strong_verification",
    }),
  });
  await page
    .getByRole("link", {
      name: messages.conversation_settings_title,
      exact: true,
    })
    .click();
  const mode = page.getByRole("combobox", {
    name: messages.project_create_authentication,
  });
  const inherited = messages.conversation_settings_inherit_value.replace(
    "{value}",
    messages.project_create_strong,
  );
  await expect(mode).toHaveText(inherited);
  await mode.click();
  await expect(page.getByRole("option", { name: inherited })).toBeVisible();
  await expect(
    page.getByRole("option", {
      name: messages.project_create_strong,
      exact: true,
    }),
  ).toHaveCount(0);
});

test("Mapping rechecks a Settings-only 409 and stages the choice without replaying the save", async ({
  page,
}) => {
  let saved: MappingResolution = mapping;
  const writes: unknown[] = [];
  const participation = {
    participationModeSettingsSource: "conversation_override",
    participationMode: "email_verification",
  } as const;
  await page.route("**/api/v1/conversation/draft/**/save", (route) => {
    expect(route.request().url()).toMatch(/\/settings\/save$/);
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    const competing = writes.length === 1;
    saved = {
      ...saved,
      settings: {
        ...saved.settings,
        participation: competing
          ? { ...participation, participationMode: "account_required" }
          : participation,
      },
      draft: { ...saved.draft, revision: saved.draft.revision + 1 },
    };
    return competing
      ? route.fulfill({ status: 409 })
      : route.fulfill({ json: { revision: saved.draft.revision } });
  });
  const { save, done } = await openMappingEditor({
    page,
    current: () => saved,
  });
  await page
    .getByRole("link", {
      name: messages.conversation_settings_title,
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await done.click();
  await save.click();
  const conflict = page.getByRole("dialog", {
    name: messages.editor_conflict_title,
  });
  await conflict
    .getByRole("radio", { name: messages.editor_conflict_mine })
    .check();
  await conflict
    .getByRole("button", { name: messages.editor_conflict_apply })
    .click();
  await expect(conflict).toBeHidden();
  const first = mappingReceipt.parse(writes[0]);
  expect(writes).toEqual([
    { draftSlugId, ...first, expectedRevision: 4, settings: { participation } },
  ]);
  await save.click();
  await expect(
    page.getByText(messages.published_mapping_changes_saved, { exact: true }),
  ).toBeVisible();
  await expect(save).toBeHidden();
  const second = mappingReceipt.parse(writes[1]);
  expect(second.saveId).not.toBe(first.saveId);
  expect(writes).toEqual([
    { draftSlugId, ...first, expectedRevision: 4, settings: { participation } },
    {
      draftSlugId,
      ...second,
      expectedRevision: 5,
      settings: { participation },
    },
  ]);
});

test("a newer saved draft requires another publication review even if its title did not change", async ({
  page,
}) => {
  let revision = draft.revision;
  await openMappingEditor({
    page,
    current: () => ({
      ...mapping,
      draft: { ...mapping.draft, revision },
      publicationOwners: [{ organizationSlugId: "tR4eeOT", name: "Parks" }],
    }),
  });
  const publish = page.getByRole("banner").getByRole("button", {
    name: messages.project_workspace_publish_tab,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.project_workspace_publish_tab,
  });
  const confirm = dialog.getByRole("button", {
    name: messages.project_workspace_publish_tab,
  });
  await publish.click();
  await expect(confirm).toBeEnabled();
  revision++;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
  );
  await expect(
    dialog.getByText(messages.mapping_publish_conflict),
  ).toBeVisible();
  await expect(confirm).toBeHidden();
  await dialog
    .getByRole("button", { name: messages.mapping_publish_back })
    .click();
  await publish.click();
  await expect(confirm).toBeEnabled();
});

test("cancelling an amendment keeps the saved Gathering response format", async ({
  page,
}) => {
  const writes: unknown[] = [];
  await page.route("**/api/v1/conversation/draft/**", (route) => {
    const request = route.request();
    if (request.url().endsWith("/gathering/resolve"))
      return route.fulfill({ json: gathering });
    if (request.url().endsWith("/resolve"))
      return route.fulfill({ json: { kind: "unavailable" } });
    if (request.url().endsWith("/linked/review"))
      return route.fulfill({
        json: {
          draftSlugId,
          revision: draft.revision,
          review: { kind: "none" },
        },
      });
    if (request.url().endsWith("/linked/save"))
      writes.push(request.postDataJSON());
    return route.abort();
  });
  await openDraft({ page, conversationType: "gathering" });
  const amend = page.getByRole("radio", { name: messages.gather_amend });
  await amend.click();
  const dialog = page.getByRole("dialog", {
    name: messages.linked_picker_choose,
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(amend).not.toBeChecked();
  await expect(amend).toBeFocused();
  await expect(page.getByText("Where is shade needed?")).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.gathering_format_edit }),
  ).toBeEnabled();
  expect(writes).toEqual([]);
});

test("Gathering replaces an unavailable source, then recovers an unconfirmed unlink without replay", async ({
  page,
}) => {
  const source = {
    conversationSlugId: "garden01",
    title: "Earlier ideas",
    responseVisibility: "everyone",
    eligibleResponseCount: 1,
  };
  const selection = {
    sourceType: "gathering",
    sourceConversationSlugId: source.conversationSlugId,
    closeSourceOnPublish: false,
  };
  const writes: unknown[] = [];
  let lostReply = false;
  await page.route("**/api/v1/conversation/draft/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const revision = draft.revision + writes.length;
    if (path.endsWith("/gathering/resolve"))
      return route.fulfill({
        json: {
          ...gathering,
          publicationOwners: [{ organizationSlugId: "tR4eeOT", name: "Parks" }],
          amendmentSource: writes.length === 1 ? source : undefined,
          draft: {
            ...draft,
            revision,
            change: {
              ...gathering.draft.change,
              allowNewResponses: writes.length === 2,
            },
          },
        },
      });
    if (path.endsWith("/resolve"))
      return route.fulfill({ json: { kind: "unavailable" } });
    if (path.endsWith("/linked/review")) {
      if (lostReply) {
        lostReply = false;
        return route.fulfill(retryLater);
      }
      return route.fulfill({
        json: {
          draftSlugId,
          revision,
          review:
            writes.length === 0
              ? {
                  kind: "planned",
                  sourceDraftSlugId: "planSrc",
                  unavailable: true,
                }
              : writes.length === 1
                ? {
                    kind: "selected",
                    sourceTitle: source.title,
                    selection,
                    needsRefresh: false,
                  }
                : { kind: "none" },
        },
      });
    }
    if (!path.endsWith("/linked/save")) return route.abort();
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    if (writes.length === 1)
      return route.fulfill({ json: { draftSlugId, revision: revision + 1 } });
    lostReply = true;
    return route.abort("connectionreset");
  });
  await openDraft({ page, conversationType: "gathering" });
  const publish = page.getByRole("banner").getByRole("button", {
    name: messages.project_workspace_publish_tab,
  });
  await expect(
    page.getByText(messages.linked_conversation_project_unavailable),
  ).toBeVisible();
  await expect(publish).toBeDisabled();
  await page.route("**/conversation/draft/linked/sources", (route) =>
    route.fulfill({
      json: {
        sources: [
          {
            slugId: source.conversationSlugId,
            title: source.title,
            conversationType: "gathering",
            status: "closed",
          },
          {
            slugId: "mapping1",
            title: "Mapping",
            conversationType: "polis",
            status: "open",
          },
        ],
      },
    }),
  );
  await page
    .getByRole("button", { name: messages.linked_picker_choose })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").click();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: source.title }).click();
  await dialog
    .getByRole("button", { name: messages.linked_picker_apply })
    .click();
  await expect(publish).toBeEnabled();
  await expect(
    page.getByRole("switch", {
      name: messages.gathering_additional_participants,
    }),
  ).not.toBeChecked();
  await page
    .getByRole("button", { name: messages.linked_picker_choose })
    .click();
  await expect(dialog.getByRole("combobox")).toContainText(source.title);
  await expect(
    dialog.getByRole("button", { name: messages.linked_picker_apply }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page
    .getByRole("button", { name: messages.linked_clear_source })
    .click();
  await dialog
    .getByRole("button", { name: messages.linked_clear_source })
    .click();
  await page
    .getByRole("button", { name: messages.project_create_check_again })
    .press("Enter");
  await expect(publish).toBeEnabled();
  await expect(
    page.getByRole("radio", {
      name: messages.project_detail_gathering,
      exact: true,
    }),
  ).toBeChecked();
  expect(writes).toEqual([
    {
      draftSlugId,
      expectedRevision: 4,
      change: { kind: "selection", selection },
    },
    {
      draftSlugId,
      expectedRevision: 5,
      change: {
        kind: "selection",
        selection: null,
        standaloneFormat: [expect.objectContaining({ required: true })],
      },
    },
  ]);
});

test("Gathering saves Setup, visibility and Settings once even when the reply is lost", async ({
  page,
}) => {
  let saved: Extract<
    PostApiV1ConversationDraftGatheringResolveResponse,
    { kind: "draft" }
  > = gathering;
  const participation = {
    participationModeSettingsSource: "conversation_override",
    participationMode: "email_verification",
  } as const;
  const writes: unknown[] = [];
  let saveId: string | undefined;
  let checks = 0;
  const reviewedRevision = draft.revision + 1;
  const responseFormat = [
    {
      ...gathering.draft.change.responseFormat[0],
      label: "Which street needs more trees?",
    },
  ];
  let refreshOffline = true;
  await page.route("**/api/v1/conversation/draft/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("gathering/resolve")) {
      if (checks >= 2 && refreshOffline) return route.fulfill({ status: 503 });
      return route.fulfill({ json: saved });
    }
    if (path.endsWith("/save/outcome")) {
      expectBearerToken(route.request());
      expect(route.request().postDataJSON()).toEqual({ draftSlugId, saveId });
      checks++;
      return route.fulfill({
        json:
          checks === 1
            ? { saved: false }
            : { saved: true, revision: reviewedRevision + 1 },
      });
    }
    if (path.endsWith("/resolve"))
      return route.fulfill({ json: { kind: "unavailable" } });
    if (path.endsWith("/linked/review"))
      return route.fulfill({
        json: {
          draftSlugId,
          revision: saved.draft.revision,
          review: { kind: "none" },
        },
      });
    if (!path.endsWith("/save")) return route.abort();
    expect(path).toBe("/api/v1/conversation/draft/gathering/save");
    expectBearerToken(route.request());
    writes.push(route.request().postDataJSON());
    saveId = z.object({ saveId: z.uuidv4() }).parse(writes[0]).saveId;
    // A later edit must not erase the evidence for our earlier save.
    saved = {
      ...saved,
      settings: { ...saved.settings, participation },
      draft: {
        ...saved.draft,
        revision: reviewedRevision + 2,
        change: {
          ...saved.draft.change,
          conversationTitle: "Later title",
          responseFormat,
          preModerationEnabledOverride: true,
          communityResultsVisibility: "facilitators_only",
          responseVisibility: "facilitators",
          participation,
        },
      },
    };
    return route.abort("connectionreset");
  });
  await openDraft({ page, conversationType: "gathering" });
  const approval = page.getByRole("combobox", {
    name: messages.gathering_approval_heading,
  });
  await expect(approval).toContainText(messages.pre_moderation_off);
  await expect(
    page.getByRole("switch", {
      name: messages.gathering_additional_participants,
    }),
  ).toHaveCount(0);
  await approval.click();
  await page
    .getByRole("option", { name: messages.pre_moderation_on, exact: true })
    .click();
  await expect(approval).toContainText(messages.pre_moderation_on);
  await page
    .getByRole("button", { name: messages.gathering_format_edit })
    .click();
  const format = page.getByRole("dialog", {
    name: messages.gathering_format_edit,
  });
  await format
    .getByRole("textbox", { name: messages.gathering_format_label })
    .fill(responseFormat[0].label);
  await format.getByRole("button", { name: messages.authoring_done }).click();
  await expect(page.getByText(responseFormat[0].label)).toBeVisible();
  await page
    .getByRole("button", { name: messages.conversation_settings_edit_name })
    .click();
  const title = page.getByRole("textbox", {
    name: messages.conversation_settings_name,
    exact: true,
  });
  const gear = page.getByRole("link", {
    name: messages.conversation_settings_title,
    exact: true,
  });
  const settings = page.getByRole("dialog", {
    name: messages.conversation_settings_title,
    exact: true,
  });
  await title.fill("Saved together");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await gear.click();
  await settings
    .getByRole("combobox", { name: messages.project_create_authentication })
    .click();
  await page
    .getByRole("option", { name: messages.project_create_email, exact: true })
    .click();
  await settings
    .getByRole("combobox", {
      name: messages.gathering_response_visibility_question,
    })
    .click();
  await page
    .getByRole("option", {
      name: messages.conversation_settings_facilitators,
      exact: true,
    })
    .click();
  await settings
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await expect(settings).toBeHidden();
  expect(writes).toEqual([]);
  saved = {
    ...saved,
    draft: {
      ...saved.draft,
      revision: reviewedRevision,
      change: {
        ...saved.draft.change,
        conversationBody: "<p>School grounds</p>",
      },
    },
  };
  const save = page.getByRole("banner").getByRole("button", {
    name: messages.participant_statement_draft_save,
    exact: true,
  });
  await saveWithKeyboard(save);
  await expect(
    page.getByText(messages.mapping_draft_unconfirmed),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Saved together", exact: true }),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  const check = page.getByRole("button", {
    name: messages.project_create_check_again,
    exact: true,
  });
  await check.press("Enter");
  await expect(check).toHaveAccessibleDescription(
    messages.published_comparison_saved_refresh,
  );
  await expect(check).toBeEnabled();
  await expect(check).toBeFocused();
  await expect(save).toBeDisabled();
  await expect(
    page.getByRole("heading", { name: "Saved together", exact: true }),
  ).toBeVisible();
  refreshOffline = false;
  await check.press("Enter");
  await expect(
    page.getByText(messages.published_mapping_changes_saved, { exact: true }),
  ).toBeVisible();
  await expect(save).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Later title", exact: true }),
  ).toBeVisible();
  expect(checks).toBe(2);
  expect(writes).toEqual([
    {
      draftSlugId,
      saveId,
      expectedRevision: reviewedRevision,
      change: {
        conversationTitle: "Saved together",
        responseSetup: { responseFormat },
        preModerationEnabledOverride: true,
        communityResultsVisibility: "facilitators_only",
      },
      settings: { participation },
    },
  ]);
});
const qv = {
  ...practiceContext,
  kind: "draft",
  ...draftSettings,
  publicationOwners: [],
  draft: {
    ...draft,
    draftSeedItemSlugIds,
    change: {
      conversationTitle,
      allowOpposition: false,
      seedItems,
      communityResultsVisibility: "while_closed",
    },
  },
} satisfies PostApiV1ConversationDraftQvResolveResponse;

function comparison({
  comparisonMethod,
  communityResultsVisibility = "everyone",
}: {
  comparisonMethod?: "pairwise" | "bws";
  communityResultsVisibility?: "everyone" | "while_closed";
} = {}) {
  return {
    ...draftSettings,
    ...practiceContext,
    kind: "draft",
    publicationOwners: [],
    draft: {
      ...draft,
      draftSeedItemSlugIds,
      change: {
        conversationTitle,
        comparisonMethod,
        allowParticipantStatements: false,
        communityResultsVisibility,
        seedItems,
      },
    },
  } satisfies PostApiV1ConversationDraftComparisonsResolveResponse;
}

for (const method of ["mapping", "qv"] as const) {
  test(`${method} reviews bulk linked removals before saving and keeps manual statements`, async ({
    page,
  }) => {
    const isMapping = method === "mapping";
    const original = isMapping ? mapping : qv;
    const sourceVersion = crypto.randomUUID();
    const suggestionId = crypto.randomUUID();
    const content = "Protect the old orchard";
    const suggestion = { suggestionId, content, accepted: true };
    const writes: unknown[] = [];
    await page.route("**/conversation/draft/**/resolve", (route) =>
      route.fulfill({
        json: route.request().url().endsWith(`/${method}/resolve`)
          ? original
          : { kind: "unavailable" },
      }),
    );
    await page.route("**/conversation/draft/linked/review", (route) =>
      route.fulfill({
        json: {
          draftSlugId,
          revision: draft.revision,
          review: {
            kind: "selected",
            sourceTitle: "Garden ideas",
            needsRefresh: false,
            selection: {
              sourceType: "gathering",
              sourceConversationSlugId: "garden01",
              closeSourceOnPublish: false,
              selectedResponses: [{ responseSlugId: "idea001", sourceVersion }],
            },
            ...(isMapping
              ? { mappingSuggestions: [suggestion] }
              : {
                  linkedItems: [
                    { sourceVersion, content, originKind: "adaptation" },
                  ],
                }),
          },
        },
      }),
    );
    await page.route("**/conversation/draft/**/save", (route) => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ status: 400 });
    });
    await openDraft({
      page,
      conversationType: isMapping ? "polis" : "prioritizing",
    });
    const actions = page.getByRole("button", {
      name: messages.org_actions.replace(
        "{name}",
        messages.linked_statement_origin,
      ),
    });
    const removeAll = async () => {
      await actions.click();
      await page
        .getByRole("button", { name: messages.statement_remove_all })
        .click();
    };
    await expect(
      page.getByText(content, { exact: true }).first(),
    ).toBeVisible();
    await page
      .getByRole("button", { name: messages.linked_clear_source })
      .click();
    const unlink = page.getByRole("dialog", {
      name: messages.linked_clear_source,
    });
    await expect(
      unlink.getByText(messages.statement_link_removed),
    ).toBeVisible();
    await expect(unlink.getByText(messages.statement_edits_lost)).toBeVisible();
    await unlink
      .getByRole("button", { name: messages.project_create_cancel })
      .click();
    const wording = "Protect the community orchard";
    await page
      .getByRole("listitem")
      .filter({ hasText: content })
      .getByRole("button", {
        name: isMapping ? messages.authoring_edit_statement : content,
      })
      .first()
      .click();
    const editor = page.getByRole("dialog");
    await editor.getByRole("textbox").fill(wording);
    await editor
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    await removeAll();
    await page
      .getByRole("button", { name: messages.published_activity_review_undo })
      .click();
    await expect(actions).toBeVisible();
    await expect(
      page.getByText(wording, { exact: true }).first(),
    ).toBeVisible();
    await removeAll();
    await expect(
      page.getByText("Plant trees near schools", { exact: true }).first(),
    ).toBeVisible();
    const save = page.getByRole("banner").getByRole("button", {
      name: messages.participant_statement_draft_save,
      exact: true,
    });
    await save.click();
    const review = page.getByRole("dialog", {
      name: messages.activity_edit_review_title,
    });
    await expect(review.getByText(messages.statement_removals)).toBeVisible();
    await expect(review.getByText(messages.statement_edits_lost)).toBeVisible();
    await review
      .getByRole("button", { name: `${messages.linked_statement_origin} (1)` })
      .click();
    await expect(review.getByText(wording, { exact: true })).toBeVisible();
    await review
      .getByRole("button", { name: messages.project_create_cancel })
      .click();
    expect(writes).toEqual([]);
    await save.click();
    await review
      .getByRole("button", { name: messages.conversation_settings_save })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
      draftSlugId,
      expectedRevision: draft.revision,
      change: isMapping
        ? {
            kind: "batch",
            mappingSuggestionReviews: [
              { suggestionId, content: `<p>${wording}</p>`, accepted: false },
            ],
          }
        : { removedLinkedVersions: [sourceVersion] },
    });
  });
}

test("a Mapping import keeps saved and unsaved choices through a failed draft refresh", async ({
  page,
}) => {
  const saved = { opinionSlugId: "saved", sourceVersion: crypto.randomUUID() };
  const other = { opinionSlugId: "other", sourceVersion: crypto.randomUUID() };
  await page.route("**/conversation/draft/**/resolve", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/qv/resolve")
        ? qv
        : { kind: "unavailable" },
    }),
  );
  const reviewPath = "**/conversation/draft/linked/review";
  await page.route(reviewPath, (route) =>
    route.fulfill({
      json: {
        draftSlugId,
        revision: draft.revision,
        review: {
          kind: "selected",
          sourceTitle: "Garden ideas",
          needsRefresh: false,
          selection: {
            sourceType: "polis",
            sourceConversationSlugId: "garden01",
            closeSourceOnPublish: false,
            selectedOpinions: [saved],
          },
        },
      },
    }),
  );
  await page.route("**/conversation/draft/linked/mapping-catalogue", (route) =>
    route.fulfill({
      json: {
        kind: "unranked",
        opinions: [
          { ...other, content: "New benches" },
          { ...saved, content: "More shade" },
        ],
      },
    }),
  );
  await openDraft({ page, conversationType: "prioritizing" });
  await page
    .getByRole("button", { name: messages.linked_picker_choose })
    .click();
  const picker = page.getByRole("dialog", {
    name: messages.linked_picker_choose,
  });
  await picker.getByRole("button", { name: messages.auth_continue }).click();
  await expect(
    picker.getByRole("checkbox", { name: "More shade" }),
  ).toBeChecked();
  await picker.getByRole("checkbox", { name: "New benches" }).click();
  await expect(picker.getByText("2 selected")).toBeVisible();
  await page.route(reviewPath, (route) => route.fulfill(retryLater), {
    times: 1,
  });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  const apply = picker.getByRole("button", {
    name: messages.linked_picker_apply,
  });
  await expect(apply).toBeDisabled();
  await picker.getByRole("button", { name: messages.auth_retry }).click();
  await expect(apply).toBeEnabled();
  await expect(picker.getByText("2 selected")).toBeVisible();
});

test("Prioritizing switches only on Save and recovers a lost reply on the same draft", async ({
  page,
}) => {
  const writes: unknown[] = [];
  const blank = comparison();
  const pairwise = comparison({
    comparisonMethod: "pairwise",
    communityResultsVisibility: "while_closed",
  });
  let current: typeof blank | typeof qv = blank;
  let saveId: string | undefined;
  let outcomeReads = 0;
  const updatedTitle = "Our priorities";
  await page.route("**/api/v1/conversation/draft/**", (route) => {
    const request = route.request();
    expectBearerToken(request);
    const operation = new URL(request.url()).pathname.replace(
      "/api/v1/conversation/draft/",
      "",
    );
    if (operation.endsWith("/resolve")) {
      const endpoint =
        "allowOpposition" in current.draft.change ? "qv" : "comparisons";
      return route.fulfill({
        json:
          operation === `${endpoint}/resolve`
            ? current
            : { kind: "unavailable" },
      });
    }
    if (operation === "linked/review")
      return route.fulfill({
        json: {
          draftSlugId,
          revision: current.draft.revision,
          review: {
            kind: "planned",
            sourceType: "gathering",
            sourceDraftSlugId: "planSrc",
            sourceTitle: "Tree proposals",
            unavailable: false,
          },
        },
      });
    if (operation === "save/outcome") {
      expect(request.postDataJSON()).toEqual({ draftSlugId, saveId });
      if (++outcomeReads === 1) return route.fulfill(retryLater);
      return route.fulfill({ json: { saved: true, revision: 5 } });
    }
    const body: unknown = request.postDataJSON();
    writes.push({ operation, body });
    if (operation === "qv/save") {
      saveId = mappingReceipt.parse(body).saveId;
      current = {
        ...qv,
        draft: {
          ...qv.draft,
          revision: 5,
          change: { ...qv.draft.change, conversationTitle: updatedTitle },
        },
      };
      return route.abort("connectionreset");
    }
    if (operation === "comparisons/save") {
      current = {
        ...pairwise,
        draft: {
          ...pairwise.draft,
          revision: 6,
          change: { ...pairwise.draft.change, conversationTitle: updatedTitle },
        },
      };
      return route.fulfill({ json: current.draft });
    }
    return route.abort();
  });
  await openDraft({ page, conversationType: "prioritizing" });
  const methods = page.getByRole("group", {
    name: messages.draft_preview_method,
  });
  await expect(methods.getByRole("radio")).toHaveCount(3);
  await expect(methods.getByRole("radio", { checked: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: messages.conversation_settings_edit_name })
    .click();
  const details = page.getByRole("dialog", {
    name: messages.conversation_settings_edit_name,
  });
  await details
    .getByRole("textbox", { name: messages.conversation_settings_name })
    .fill(updatedTitle);
  await details.getByRole("button", { name: messages.authoring_done }).click();
  const quadratic = methods.getByRole("radio", {
    name: messages.draft_preview_qv,
  });
  const pairs = methods.getByRole("radio", {
    name: messages.draft_preview_pairwise,
  });
  await quadratic.check();
  await page.setViewportSize({ width: 320, height: 568 });
  const banner = page.getByRole("banner");
  const settings = banner.getByRole("link", {
    name: messages.conversation_settings_title,
  });
  const openPreview = banner.getByRole("button", {
    name: messages.activity_preview_title,
    exact: true,
  });
  await expect(
    banner.getByRole("button", { name: messages.editor_discard_changes }),
  ).toBeInViewport();
  await expect(
    banner.getByRole("button", {
      name: messages.participant_statement_draft_save,
    }),
  ).toBeInViewport();
  await settings.click();
  await page
    .getByRole("dialog", { name: messages.conversation_settings_title })
    .getByRole("button", { name: messages.authoring_done, exact: true })
    .click();
  await expect(settings).toBeFocused();
  await expect(quadratic).toBeChecked();
  await openPreview.click();
  const preview = page.getByRole("dialog", {
    name: messages.activity_preview_title,
  });
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(openPreview).toBeFocused();
  const save = banner.getByRole("button", {
    name: messages.participant_statement_draft_save,
    exact: true,
  });
  expect(writes).toEqual([]);
  await saveWithKeyboard(save);
  const check = page.getByRole("button", {
    name: messages.project_create_check_again,
  });
  await expect(check).toHaveAccessibleDescription(
    messages.mapping_draft_unconfirmed,
  );
  const linkedStatus = page.getByRole("button", {
    name: messages.linked_follow_up_check_status,
  });
  await expect(linkedStatus).toHaveAccessibleDescription(
    messages.linked_follow_up_waiting_for_source,
  );
  const refreshed = page.waitForResponse("**/conversation/draft/linked/review");
  await linkedStatus.press("Enter");
  await refreshed;
  expect(outcomeReads).toBe(1);
  await expect(quadratic).toBeChecked();
  await expect(save).toBeDisabled();
  await check.press("Enter");
  await expect(save).toBeHidden();
  expect(outcomeReads).toBe(2);
  await expect(quadratic).toBeChecked();
  await expect(page.getByRole("heading", { name: updatedTitle })).toBeVisible();
  await pairs.check();
  expect(writes).toHaveLength(1);
  await save.click();
  await expect(save).toBeHidden();
  await expect(pairs).toBeChecked();
  await expect(
    page.getByRole("link", { name: /Tree proposals/ }),
  ).toHaveAttribute("href", "/manage/draft/planSrc");
  await expect(
    page.getByRole("switch", {
      name: messages.conversation_settings_allow_opinions,
    }),
  ).toBeDisabled();
  await quadratic.check();
  await expect(save).toBeVisible();
  await pairs.check();
  await expect(save).toBeHidden();
  expect(new URL(page.url()).pathname).toBe(draftUrl);
  expect(writes).toEqual([
    {
      operation: "qv/save",
      body: {
        draftSlugId,
        expectedRevision: 4,
        saveId,
        change: {
          switchTo: "qv",
          conversationTitle: updatedTitle,
          communityResultsVisibility: "while_closed",
        },
      },
    },
    {
      operation: "comparisons/save",
      body: {
        draftSlugId,
        expectedRevision: 5,
        saveId: expect.any(String),
        change: {
          switchTo: "pairwise",
          communityResultsVisibility: "while_closed",
        },
      },
    },
  ]);
});

for (const scenario of [
  { method: "Mapping", endpoint: "mapping", response: mapping },
  { method: "Gathering", endpoint: "gathering", response: gathering },
  {
    method: "Pairwise",
    endpoint: "comparisons",
    response: comparison({ comparisonMethod: "pairwise" }),
  },
  {
    method: "Best–worst",
    endpoint: "comparisons",
    response: comparison({ comparisonMethod: "bws" }),
  },
  { method: "Quadratic voting", endpoint: "qv", response: qv },
]) {
  test(`${scenario.method} bookmark previews staged edits without saving them`, async ({
    page,
  }) => {
    const releaseLinkedReview = Promise.withResolvers<undefined>();
    let allowMappingPreview = false;
    const unexpectedOperations: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (
        pathname.startsWith("/api/v1/") &&
        new URL(request.frame().url()).pathname === "/activity-preview"
      )
        unexpectedOperations.push(pathname);
    });
    await page.route("**/api/v1/conversation/draft/**", async (route) => {
      const request = route.request();
      const operation = new URL(request.url()).pathname.replace(
        "/api/v1/conversation/draft/",
        "",
      );
      if (operation.endsWith("/resolve")) {
        expectBearerToken(request);
        expect(request.postDataJSON()).toEqual({ draftSlugId });
        await route.fulfill({
          json:
            operation === `${scenario.endpoint}/resolve`
              ? scenario.response
              : { kind: "unavailable" },
        });
      } else if (operation === "linked/review") {
        if (scenario.endpoint !== "mapping") await releaseLinkedReview.promise;
        await route.fulfill({
          json: {
            draftSlugId,
            revision: draft.revision,
            review: { kind: "none" },
          },
        });
      } else if (
        scenario.endpoint === "mapping" &&
        operation === "mapping/preview"
      ) {
        if (!allowMappingPreview) {
          await route.fulfill({ status: 503 });
          return;
        }
        await route.fulfill({
          json: {
            participationMode: "email_verification",
            emailUpdatesEnabled: true,
            project: {
              ...project,
              attributions: [],
              survey: [
                {
                  ...question,
                  prompt: "Which neighborhood?",
                  options: [{ label: "Riverside" }, { label: "Uptown" }],
                },
              ],
            },
            activitySurvey: [
              {
                ...question,
                prompt: "How do you travel?",
                options: [{ label: "Walking" }, { label: "Cycling" }],
              },
            ],
            kind: "draft",
            revision: draft.revision,
            conversationTitle,
            conversationBody: mapping.draft.conversationBody,
            seedOpinions: [seedItems[0]],
            linkedSeedOpinions: [],
            votingPresentation: "list",
            allowParticipantStatements: false,
          } satisfies PostApiV1ConversationDraftMappingPreviewResponse,
        });
      } else {
        unexpectedOperations.push(operation);
        await route.abort();
      }
    });

    await openDraft({
      page,
      conversationType:
        scenario.endpoint === "mapping"
          ? "polis"
          : scenario.endpoint === "gathering"
            ? "gathering"
            : "prioritizing",
    });
    await expect(
      page.getByRole("heading", { name: conversationTitle, exact: true }),
    ).toBeVisible();
    const settings = page.getByRole("dialog", {
      name: messages.conversation_settings_title,
      exact: true,
    });
    const isMapping = scenario.endpoint === "mapping";
    const editName = page.getByRole("button", {
      name: messages.conversation_settings_edit_name,
    });
    await editName.click();
    const editor = page.getByRole("dialog", {
      name: messages.conversation_settings_edit_name,
    });
    const title = editor.getByRole("textbox", {
      name: messages.conversation_settings_name,
      exact: true,
    });
    const stagedTitle = "Where should we add shade next?";
    await title.fill(stagedTitle);
    const stagedSeed = "Plant trees along the library walkway";
    const stagedDescription = "Choose locations with very little shade.";
    if (isMapping) {
      const description = editor.getByRole("textbox", {
        name: messages.conversation_settings_description,
      });
      await expect(description).toHaveText(
        "Choose streets for the first planting.",
      );
      await description.fill(stagedDescription);
    }
    await editor
      .getByRole("button", { name: messages.authoring_done, exact: true })
      .click();
    const stagedHeading = page.getByRole("heading", {
      name: stagedTitle,
      exact: true,
    });
    if (isMapping) {
      await page
        .getByRole("button", { name: messages.authoring_edit_statement })
        .click();
      const statement = page.getByRole("dialog", {
        name: messages.authoring_edit_statement,
      });
      await statement.getByRole("textbox").fill(stagedSeed);
      await statement
        .getByRole("button", { name: messages.authoring_done, exact: true })
        .click();
    }

    const previewButton = page.getByRole("banner").getByRole("button", {
      name: messages.activity_preview_title,
      exact: true,
    });
    if (isMapping)
      await expect(
        page.getByRole("button", { name: messages.authoring_edit_statement }),
      ).toBeFocused();
    if (!isMapping) {
      // The unconfirmed link cannot be treated as an unlinked activity.
      await expect(previewButton).toBeDisabled();
      releaseLinkedReview.resolve(undefined);
    }
    async function stageVisibility(label: string) {
      const gear = page.getByRole("link", {
        name: messages.conversation_settings_title,
      });
      await gear.click();
      await settings
        .getByRole("combobox", {
          name:
            scenario.endpoint === "comparisons"
              ? messages.comparison_results_visibility_question
              : messages.gathering_response_visibility_question,
        })
        .click();
      await page
        .getByRole("option", {
          name: label,
          exact: true,
        })
        .click();
      await settings
        .getByRole("button", { name: messages.authoring_done, exact: true })
        .click();
      await expect(gear).toBeFocused();
    }
    if (scenario.endpoint === "gathering") {
      await page.route(gathering.project.bannerImageUrl, (route) =>
        route.fulfill({ path: "static/images/agora-logo.png" }),
      );
      await stageVisibility(messages.conversation_settings_facilitators);
    } else if (scenario.endpoint === "comparisons") {
      await stageVisibility(messages.gathering_visibility_while_closed);
    } else if (scenario.endpoint === "qv") {
      const gear = page.getByRole("link", {
        name: messages.conversation_settings_title,
      });
      await gear.click();
      await settings
        .getByRole("combobox", { name: messages.project_create_authentication })
        .click();
      await page
        .getByRole("option", {
          name: messages.project_create_email,
          exact: true,
        })
        .click();
      await settings
        .getByRole("combobox", { name: messages.qv_tally_visibility_question })
        .click();
      await expect(page.getByRole("option")).toHaveCount(2);
      await page
        .getByRole("option", {
          name: messages.conversation_settings_facilitators,
          exact: true,
        })
        .click();
      await settings
        .getByRole("button", { name: messages.authoring_done, exact: true })
        .click();
      await expect(stagedHeading).toBeVisible();
      await expect(gear).toBeFocused();
    }
    const pane = page.getByRole("main");
    const scrollTop = await pane.evaluate((element) => {
      element.scrollTop = 160;
      return element.scrollTop;
    });
    await previewButton.click();
    const preview = page.getByRole("dialog", {
      name: messages.activity_preview_title,
      exact: true,
    });
    if (isMapping) {
      const retry = preview.getByRole("button", {
        name: messages.auth_retry,
      });
      await expect(retry).toHaveAccessibleDescription(
        messages.activity_preview_load_failed,
      );
      await page.route(
        "**/activity-preview",
        (route) => route.fulfill({ status: 503, body: "" }),
        { times: 1 },
      );
      allowMappingPreview = true;
      await retry.click();
      const reconnect = preview.getByRole("button", {
        name: messages.activity_preview_reconnect,
      });
      await expect(reconnect).toHaveAccessibleDescription(
        messages.activity_preview_connection_failed,
      );
      allowMappingPreview = false;
      await reconnect.press("Enter");
    }
    const practice = preview.frameLocator("iframe");
    const vote = practice
      .getByRole("radiogroup", { name: stagedSeed })
      .getByRole("radio", { name: messages.authoring_agree, exact: true });
    await expect(
      practice.getByRole("heading", { name: stagedTitle, exact: true }),
    ).toBeVisible();
    switch (scenario.method) {
      case "Mapping": {
        await expect(practice.getByText(stagedDescription)).toBeVisible();
        await expect(vote).not.toBeChecked();
        await vote.press("Space");
        const onboarding = practice.getByRole("dialog");
        const next = onboarding.getByRole("button", {
          name: messages.authoring_next,
          exact: true,
        });
        await onboarding
          .getByRole("textbox", { name: messages.auth_email })
          .fill("practice@example.org");
        await next.click();
        await onboarding
          .getByRole("textbox", { name: messages.auth_code_label })
          .fill("007204");
        await onboarding
          .getByRole("button", { name: messages.auth_confirm, exact: true })
          .click();
        await onboarding
          .getByRole("button", {
            name: messages.participant_email_updates_decline,
          })
          .click();
        for (const name of ["Riverside", "Walking"]) {
          await onboarding.getByRole("radio", { name }).check();
          await next.click();
        }
        await expect(onboarding).toBeHidden();
        await expect(vote).toBeChecked();
        await practice
          .getByRole("tab", {
            name: messages.draft_preview_analysis,
            exact: true,
          })
          .click();
        const exportAction = practice.getByRole("button", {
          name: messages.conversation_export_title,
        });
        await exportAction.click();
        const dialog = practice.getByRole("dialog");
        await expect(dialog.getByRole("checkbox")).toHaveCount(0);
        await expect(
          dialog.getByRole("radio", { name: /\.xlsx/ }),
        ).toBeChecked();
        await dialog.getByRole("radio", { name: /Parquet/ }).click();
        await dialog
          .getByRole("button", { name: messages.conversation_export_request })
          .click();
        const download = page.waitForEvent("download");
        await dialog.getByRole("link").click();
        expect((await download).suggestedFilename()).toBe("activity-data.zip");
        const back = dialog.getByRole("button", {
          name: messages.conversation_export_back,
        });
        await back.click();
        const previous = dialog.getByRole("button", {
          name: new RegExp(messages.conversation_export_completed),
        });
        await previous.click();
        await expect(dialog.getByRole("link")).toHaveAttribute(
          "download",
          "activity-data.zip",
        );
        await back.click();
        await expect(previous).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(exportAction).toBeFocused();
        break;
      }
      case "Gathering":
        await expect(
          practice.locator(`img[src="${gathering.project.bannerImageUrl}"]`),
        ).toBeVisible();
        await expect(
          practice.getByText(messages.participant_gather_private, {
            exact: true,
          }),
        ).toBeVisible();
        await practice
          .getByRole("textbox", { name: "Where is shade needed?" })
          .fill("A practice response for the library.");
        await practice
          .getByRole("button", { name: messages.participant_gather_submit })
          .click();
        await expect(
          practice.getByText(messages.participant_gather_submitted),
        ).toBeVisible();
        await practice
          .getByRole("button", { name: messages.authoring_edit_response })
          .click();
        await practice
          .getByRole("textbox", { name: "Where is shade needed?" })
          .fill("Discard this practice edit.");
        await practice
          .getByRole("button", { name: messages.project_create_cancel })
          .click();
        await expect(
          practice.getByText("A practice response for the library."),
        ).toBeVisible();
        await practice
          .getByRole("tab", {
            name: messages.draft_preview_analysis,
            exact: true,
          })
          .click();
        await expect(
          practice.getByText(messages.participant_gather_private, {
            exact: true,
          }),
        ).toBeVisible();
        break;
      case "Pairwise":
        await expect(
          practice.getByText(messages.participant_comparison_pairwise_prompt),
        ).toBeVisible();
        break;
      case "Best–worst": {
        await expect(
          practice.getByRole("heading", {
            name: messages.participant_comparison_bws_prompt,
            exact: true,
          }),
        ).toBeVisible();
        const schools = practice.getByRole("radio", {
          name: /Most: Plant trees near schools/,
        });
        const park = practice.getByRole("radio", {
          name: /Most: Restore the park canopy/,
        });
        await schools.click();
        await practice
          .getByRole("radio", { name: /Least:/ })
          .last()
          .click();
        await expect(schools).toBeHidden();
        await practice
          .getByRole("button", {
            name: messages.authoring_previous,
            exact: true,
          })
          .click();
        await expect(schools).toBeChecked();
        await park.click();
        await practice
          .getByRole("button", { name: messages.conversation_settings_save })
          .click();
        await expect(park).toBeHidden();
        await expect(schools).toBeVisible();
        await expect(
          practice.getByRole("radio", { checked: true }),
        ).toHaveCount(0);
        break;
      }
      case "Quadratic voting":
        await expect(
          practice.getByRole("button", {
            name: messages.participant_qv_submit,
          }),
        ).toBeVisible();
        break;
    }
    if (scenario.endpoint === "qv" || scenario.endpoint === "comparisons") {
      await practice
        .getByRole("tab", {
          name: messages.draft_preview_analysis,
          exact: true,
        })
        .click();
      await expect(
        practice.getByText(
          scenario.endpoint === "qv"
            ? messages.qv_analysis_facilitators_only
            : messages.comparison_report_waiting_for_close,
        ),
      ).toBeVisible();
    }
    if (scenario.method === "Pairwise") {
      await page.goBack();
      await expect(previewButton).toBeFocused();
      await expect(pane).toHaveJSProperty("scrollTop", scrollTop);
      await page.goForward();
      await expect(
        practice.getByText(messages.participant_comparison_pairwise_prompt),
      ).toBeVisible();
    }
    await preview
      .getByRole("button", { name: messages.activity_preview_exit })
      .click();
    await expect(preview).toBeHidden();
    await expect(previewButton).toBeFocused();
    await expect(pane).toHaveJSProperty("scrollTop", scrollTop);
    await expect(stagedHeading).toBeVisible();
    if (isMapping) {
      await editName.click();
      await expect(title).toHaveValue(stagedTitle);
      await expect(
        editor.getByRole("textbox", {
          name: messages.conversation_settings_description,
        }),
      ).toHaveText(stagedDescription);
      await editor
        .getByRole("button", {
          name: messages.project_create_cancel,
          exact: true,
        })
        .click();
      await previewButton.click();
      await expect(vote).not.toBeChecked();
      await vote.press("Space");
      await expect(
        practice.getByRole("textbox", { name: messages.auth_email }),
      ).toHaveValue("");
    } else if (scenario.endpoint === "qv") {
      const gear = page.getByRole("link", {
        name: messages.conversation_settings_title,
      });
      const authentication = settings.getByRole("combobox", {
        name: messages.project_create_authentication,
      });
      await gear.click();
      await expect(authentication).toContainText(messages.project_create_email);
      await expect(
        settings.getByText(messages.pre_moderation_heading),
      ).toHaveCount(0);
      await settings
        .getByRole("button", { name: messages.authoring_done, exact: true })
        .click();
      await page
        .getByRole("radio", { name: messages.draft_preview_pairwise })
        .check();
      await page
        .getByRole("switch", {
          name: messages.conversation_settings_allow_opinions,
        })
        .click();
      await gear.click();
      await expect(authentication).toContainText(messages.project_create_email);
      const approval = settings.getByRole("combobox", {
        name: messages.pre_moderation_heading,
      });
      await expect(approval).toContainText(messages.pre_moderation_default);
      await approval.click();
      await page
        .getByRole("option", { name: messages.pre_moderation_on, exact: true })
        .click();
      await expect(approval).toHaveAccessibleDescription(
        messages.pre_moderation_on_hint,
      );
    } else if (scenario.method === "Gathering") {
      await stageVisibility(messages.gathering_visibility_while_closed);
      await previewButton.click();
      await expect(
        practice.getByRole("textbox", { name: "Where is shade needed?" }),
      ).toHaveValue("");
      const waiting = practice.getByText(
        messages.gathering_response_visibility_waiting,
        { exact: true },
      );
      await expect(waiting).toBeVisible();
      await practice
        .getByRole("tab", {
          name: messages.draft_preview_analysis,
          exact: true,
        })
        .click();
      await expect(waiting).toBeVisible();
    }
    expect(unexpectedOperations).toEqual([]);
  });
}
