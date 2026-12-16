import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "qB-lWum";
const projectPath = `/manage/project/${projectSlugId}`;
const title = "Community garden";
const original = "Jardin partagé";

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
            managementOrganizationSlugIds: ["test-organization-slug"],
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
      json: { title, publishedCount: 2, draftCount: 1, conversations: cards() },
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
        surveyRevision: 0,
        surveyQuestionSlugIds: {},
        contact: { email: "garden@example.org" },
      },
    }),
  );
  await page.route("**/api/v1/project/management/banner/read", (route) =>
    route.fulfill({ json: { revision, uploadsEnabled: false } }),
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
            organizationSlugId: "test-organization-slug",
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
  const activity = main.locator('a[href="/manage/conversation/budget02"]');
  await activity.first().click();
  await expect(page).toHaveTitle("Budget · Agora");
  await page.goBack();
  await expect(page).toHaveURL(projectPath);
  await expect(main.getByRole("heading", { name: title })).toBeVisible();
  await expect(activity.first()).toBeVisible();
  expect(errors).toEqual([]);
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
      messages.project_banner_title,
      dialog.getByRole("button", { name: messages.project_banner_title }),
    ],
    [
      messages.project_create_authentication,
      dialog.getByRole("combobox", {
        name: messages.project_create_authentication,
      }),
    ],
    [
      messages.project_create_contact_heading,
      dialog.getByRole("textbox", {
        name: messages.project_create_contact_email,
        exact: true,
      }),
    ],
    [
      messages.project_survey_heading,
      dialog.getByRole("button", { name: messages.survey_add }),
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
    dialog.getByRole("button", { name: messages.survey_add }),
  ).toBeFocused();
  await page.goBack();
  await expect(
    main.getByRole("link", {
      name: `Edit: ${messages.project_survey_heading}`,
    }),
  ).toBeFocused();
});

test("duplicate card names: confirm once, recover by read and share the closed standalone activity", async ({
  page,
  context,
}) => {
  const { writes, reconnect } = await setup(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/fr${projectPath}`);
  const draft = page.getByRole("article").filter({ hasText: "Ideas" });
  await expect(
    draft.getByRole("heading", { name: fr.linked_conversation_project_next }),
  ).toBeVisible();
  await draft.getByRole("button", { name: /Ideas/ }).click();
  const draftMenu = page.getByRole("dialog", { name: /Ideas/ });
  await expect(
    draftMenu.getByRole("button", {
      name: fr.project_workspace_activity_duplicate,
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
  await menu
    .getByRole("button", { name: fr.project_conversation_actions_close })
    .click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(writes).toEqual([]);
  await trigger.click();
  await menu
    .getByRole("button", { name: fr.project_conversation_actions_close })
    .click();
  await page
    .getByRole("button", {
      name: fr.project_conversation_actions_close,
      exact: true,
    })
    .click();
  const retry = page
    .getByRole("dialog")
    .getByRole("button", { name: fr.project_create_check_again });
  await expect(retry).toBeEnabled();
  reconnect();
  await retry.click();
  await expect(trigger).toBeFocused();
  await expect(card.getByText(fr.conversation_status_closed)).toBeVisible();
  expect(writes).toEqual(["close"]);
  await trigger.click();
  const live = menu.getByRole("link", {
    name: fr.project_workspace_view_live_page,
  });
  await expect(live).toHaveAttribute("href", "/fr/conversation/budget02");
  await expect(live).toHaveAttribute("target", "_blank");
  await menu
    .getByRole("button", { name: fr.project_conversation_actions_copy })
    .click();
  await expect(trigger).toBeFocused();
  const link = new URL("/fr/conversation/budget02", page.url()).href;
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
    .getByRole("button", { name: fr.project_conversation_actions_reopen })
    .click();
  await page
    .getByRole("button", {
      name: fr.project_conversation_actions_reopen,
      exact: true,
    })
    .click();
  await expect(card.getByText(fr.conversation_status_open)).toBeVisible();
  expect(writes).toEqual(["close", "open"]);
});
