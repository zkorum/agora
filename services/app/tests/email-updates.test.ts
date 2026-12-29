import { expect, test } from "@playwright/test";
import { z } from "zod";

import type {
  PostApiV1EmailSettingsReadResponse,
  PostApiV1ProjectManageEmailUpdateHistoryDetailResponse,
  PostApiV1ProjectManageEmailUpdateHistoryListResponse,
  PostApiV1ProjectManageEmailUpdateWorkspaceResponse,
} from "#lib/api/generated/types.gen.js";

import fr from "../messages/fr.json" with { type: "json" };
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "rZf4Wsd";
const activity = { conversationSlugId: "budgetQ1", title: "Budget commun" };
const other = { conversationSlugId: "budgetQ2", title: "Budget suivant" };
const path = `/fr/manage/project/${projectSlugId}/email-updates`;
const scoped = `?activity=${activity.conversationSlugId}`;
const api = "**/api/v1/project/manage/email-update";
const scopeRequest = z.object({
  projectSlugId: z.string(),
  conversationSlugId: z.string().optional(),
});
const detailRequest = scopeRequest.extend({ updateSlugId: z.string() });
const record = {
  updateSlugId: "updateQ",
  subject: "Résultats de la consultation",
  acceptedAt: "2026-10-20T09:00:00.000Z",
  audienceEstimate: 1,
  ownerCopyCount: 1,
  conversations: [activity],
  status: "completed",
} satisfies Extract<
  PostApiV1ProjectManageEmailUpdateHistoryDetailResponse,
  { success: true }
>["record"];

test.beforeEach(async ({ page }) => {
  await provisionSignedInDevice(page);
  await page.route(`${api}/workspace`, (route) => {
    const request = route.request();
    expectBearerToken(request);
    expect(request.headers()["accept-language"]).toBe("fr");
    const body = scopeRequest.parse(request.postDataJSON());
    expect(body.projectSlugId).toBe(projectSlugId);
    const conversations = [activity, other].filter(
      (row) =>
        !body.conversationSlugId ||
        row.conversationSlugId === body.conversationSlugId,
    );
    return route.fulfill({
      json: {
        success: true,
        conversations: conversations.map((row) => ({
          ...row,
          sendingEnabled: true,
        })),
        maxSelection: 1000,
      } satisfies PostApiV1ProjectManageEmailUpdateWorkspaceResponse,
    });
  });
  await page.route(`${api}/history/list`, (route) =>
    route.fulfill({
      json: {
        success: true,
        items:
          scopeRequest.parse(route.request().postDataJSON())
            .conversationSlugId === activity.conversationSlugId
            ? [record]
            : [],
      } satisfies PostApiV1ProjectManageEmailUpdateHistoryListResponse,
    }),
  );
  await page.route(`${api}/estimate`, (route) =>
    route.fulfill({
      json: {
        success: true,
        estimatedEligibleRecipientCount: 1,
        requiredOwnerCopyCount: 1,
      },
    }),
  );
});

test("a denied email link offers localized Projects and rechecks access on Back", async ({
  page,
}) => {
  await page.route(
    `${api}/workspace`,
    (route) =>
      route.fulfill({ json: { success: false, reason: "context_not_found" } }),
    { times: 1 },
  );
  await page.goto(path + scoped);
  const main = page.getByRole("main");
  const unavailable = main.getByRole("heading", {
    name: fr.management_unavailable_title,
  });
  await expect(unavailable).toBeVisible();
  await expect(page).toHaveURL(path + scoped);
  await main.getByRole("link", { name: fr.management_go_to_projects }).click();
  await expect(page).toHaveURL("/fr/manage");
  await page.route(
    `${api}/workspace`,
    (route) => route.fulfill({ status: 503 }),
    { times: 2 },
  );
  await page.goBack();
  await expect(
    main.getByText(fr.email_update_live_workspace_error),
  ).toBeVisible();
  await expect(unavailable).toHaveCount(0);
  await main
    .getByRole("button", { name: fr.project_create_retry })
    .press("Enter");
  await expect(main.getByText(record.subject)).toBeVisible();
});

test("localized sent detail preserves fixed activity and restores the list link on Back", async ({
  page,
}) => {
  const detail = `${path}/sent/${record.updateSlugId}`;
  await page.route(`${api}/history/detail`, (route) => {
    expectBearerToken(route.request());
    const request = detailRequest.parse(route.request().postDataJSON());
    expect(request).toMatchObject({
      projectSlugId,
      updateSlugId: record.updateSlugId,
    });
    expect([activity.conversationSlugId, other.conversationSlugId]).toContain(
      request.conversationSlugId,
    );
    return route.fulfill({
      json: (request.conversationSlugId === activity.conversationSlugId
        ? { success: true, record }
        : {
            success: false,
            reason: "update_not_found",
          }) satisfies PostApiV1ProjectManageEmailUpdateHistoryDetailResponse,
    });
  });
  await page.goto(`${detail}${scoped}`);
  const heading = page.getByRole("heading", {
    name: record.subject,
    exact: true,
  });
  await expect(heading).toBeVisible();
  await page.reload();
  await expect(heading).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("link", { name: fr.email_update_sent })
    .click();
  await expect(page).toHaveURL(path + scoped);
  const link = page.getByRole("link", {
    name: new RegExp(record.subject, "u"),
  });
  await expect(link).toHaveAttribute("href", detail + scoped);
  await link.press("Enter");
  await expect(heading).toBeVisible();
  await page.goBack();
  await expect(link).toBeFocused();
  await page.goForward();
  await expect(heading).toBeVisible();

  const wrongScope = `?activity=${other.conversationSlugId}`;
  await page.goto(detail + wrongScope);
  await expect(page).toHaveURL(path + wrongScope);
  await expect(heading).toHaveCount(0);
  await expect(link).toHaveCount(0);
});

test("fixed activity stays fixed while a composer suggestion is editable after reload", async ({
  page,
}) => {
  const choose = page.getByRole("button", { name: fr.email_update_choose });
  await page.goto(`${path}/new${scoped}`);
  await expect(
    page.getByRole("textbox", { name: fr.email_update_compose_subject }),
  ).toBeVisible();
  await expect(choose).toHaveCount(0);

  await page.goto(`${path}/new?suggest=${activity.conversationSlugId}`);
  await page.reload();
  await choose.click();
  const selected = page.getByRole("checkbox", { name: activity.title });
  await expect(selected).toBeChecked();
  await selected.uncheck();
  await expect(selected).not.toBeChecked();
  const search = page.getByRole("searchbox");
  await search.fill(other.title);
  await search.press("ArrowDown");
  const matchingActivity = page.getByRole("checkbox", { name: other.title });
  await expect(matchingActivity).toBeFocused();
  await matchingActivity.press("Space");
  await expect(matchingActivity).toBeChecked();
});

test("leaving a fixed composer asks before discarding and keeps the sent scope", async ({
  page,
}) => {
  const writes: string[] = [];
  await page.route(/\/email-update\/(prepare|test|send)$/u, (route) => {
    writes.push(route.request().url());
    return route.abort();
  });
  await page.goto(`${path}/new${scoped}`);
  const subject = page.getByRole("textbox", {
    name: fr.email_update_compose_subject,
  });
  await subject.fill("Un brouillon non envoyé");
  const sent = page
    .getByRole("navigation", { name: fr.email_update_section })
    .getByRole("link", { name: fr.email_update_sent, exact: true });
  await sent.click();
  const discard = page.getByRole("dialog", { name: fr.editor_discard_title });
  await discard.getByRole("button", { name: fr.editor_keep_editing }).click();
  await expect(subject).toHaveValue("Un brouillon non envoyé");
  await expect(page).toHaveURL(`${path}/new${scoped}`);
  await sent.click();
  await discard
    .getByRole("button", { name: fr.editor_discard_changes })
    .click();
  await expect(page).toHaveURL(path + scoped);
  await page.goBack();
  await expect(subject).toBeEmpty();
  expect(writes).toEqual([]);
});

const garden = {
  key: "b".repeat(64),
  projectKey: "b".repeat(64),
  title: "Jardin partagé",
  projectTitle: "Jardin partagé",
  choice: "on",
  enabled: true,
  available: true,
  activity: false,
} satisfies PostApiV1EmailSettingsReadResponse["items"][number];

test("a confirmed email choice survives a lost save response and failed refresh", async ({
  page,
}) => {
  let writes = 0;
  let reference: string | undefined;
  await page.route("**/api/v1/email-settings/save", async (route) => {
    writes++;
    reference = z
      .object({ reference: z.uuid() })
      .parse(route.request().postDataJSON()).reference;
    await route.abort();
  });
  await page.route("**/api/v1/email-settings/outcome", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ reference });
    await route.fulfill({ json: { confirmed: true } });
  });
  await page.route("**/api/v1/email-settings/read", async (route) => {
    if (writes) return route.fulfill({ status: 503, json: {} });
    await route.fulfill({
      json: { paused: false, verified: true, items: [garden] },
    });
  });
  await page.goto("/fr/manage?settings=account&accountAction=email-updates");
  const dialog = page.getByRole("dialog");
  const project = dialog.getByRole("button", { name: garden.title });
  await project.click();
  await dialog.getByRole("radio", { name: fr.email_updates_off }).click();
  const retry = dialog.getByRole("button", {
    name: fr.project_create_retry,
    exact: true,
  });
  await expect(retry).toBeVisible();
  await expect(dialog.getByText(fr.email_done)).toBeVisible();
  await expect(project).toContainText(fr.email_updates_off);
  expect(writes).toBe(1);
});

test("email preferences distinguish unavailable updates from the saved choice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const title = "Jardin partagé et aménagement des espaces publics du quartier";
  await page.route("**/api/v1/email-settings/read", (route) =>
    route.fulfill({
      json: {
        paused: false,
        verified: true,
        items: [
          {
            ...garden,
            title,
            projectTitle: title,
            choice: "off",
            enabled: false,
            available: false,
          },
        ],
      } satisfies PostApiV1EmailSettingsReadResponse,
    }),
  );
  await page.goto("/fr/manage?settings=account&accountAction=email-updates");
  const dialog = page.getByRole("dialog");
  const row = dialog.getByRole("button", { name: title });
  await expect(row).toContainText(fr.email_updates_off);
  await expect(row).toContainText(fr.email_unavailable);
  const unsubscribe = dialog.getByRole("button", {
    name: fr.email_unsubscribe_project,
  });
  await expect(unsubscribe).toBeHidden();
  await row.press("Enter");
  await expect(unsubscribe).toBeVisible();
  await expect(
    dialog.getByRole("radio", { name: fr.email_updates_on, exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("radio", { name: fr.email_updates_off }),
  ).toBeChecked();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await row.press("Space");
  await expect(unsubscribe).toBeHidden();
});

test("returning from activities restores the project search and keyboard focus", async ({
  page,
}) => {
  const { projectKey, projectTitle } = garden;
  await page.route("**/api/v1/email-settings/read", (route) => {
    const { target } = z
      .object({ target: z.object({ kind: z.string() }) })
      .parse(route.request().postDataJSON());
    const group = target.kind === "group";
    return route.fulfill({
      json: {
        paused: false,
        verified: true,
        items: [
          {
            key: group ? "c".repeat(64) : projectKey,
            projectKey,
            projectTitle,
            title: group ? activity.title : projectTitle,
            activity: group,
            choice: group ? "inherit" : "on",
            enabled: true,
            available: true,
          },
        ],
      } satisfies PostApiV1EmailSettingsReadResponse,
    });
  });
  await page.goto("/fr/manage?settings=account&accountAction=email-updates");
  const dialog = page.getByRole("dialog");
  const search = dialog.getByRole("searchbox", { name: fr.history_search });
  await search.fill("Jardin");
  await search.press("Enter");
  const project = dialog.getByRole("button", { name: projectTitle });
  await project.press("Enter");
  await dialog
    .getByRole("button", { name: fr.project_create_conversations, exact: true })
    .press("Enter");
  const back = dialog.getByRole("button", {
    name: fr.participant_activity_back,
    exact: true,
  });
  await expect(back).toBeFocused();
  await expect(
    dialog.getByRole("button", { name: activity.title }),
  ).toContainText(fr.email_updates_on);
  await back.press("Enter");
  await expect(project).toBeFocused();
  await expect(project).toHaveAttribute("aria-expanded", "true");
  await expect(search).toHaveValue("Jardin");
});

test("searching email preferences keeps the pause switch and search field in place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const results = Promise.withResolvers<undefined>();
  const queries: string[] = [];
  let appliedFilter: string | undefined;
  await page.route("**/api/v1/email-settings/read", async (route) => {
    const { search, filter } = z
      .object({ search: z.string(), filter: z.string() })
      .parse(route.request().postDataJSON());
    appliedFilter = filter;
    queries.push(search);
    if (search) await results.promise;
    await route.fulfill({
      json: { paused: true, verified: true, items: search ? [] : [garden] },
    });
  });
  await page.goto("/fr/manage?settings=account&accountAction=email-updates");
  const dialog = page.getByRole("dialog");
  const pause = dialog.getByRole("switch", { name: fr.email_pause });
  const search = dialog.getByRole("searchbox", { name: fr.history_search });
  await expect(pause).toBeChecked();
  await expect(dialog.getByText(garden.title)).toBeVisible();
  await search.click({ trial: true });
  const searchTop = () =>
    search.evaluate((input) => input.getBoundingClientRect().top);
  const top = await searchTop();
  try {
    await search.pressSequentially("budget");
    await search.press("Enter");
    await expect.poll(() => queries).toEqual(["", "budget"]);
    await expect(pause).toBeChecked();
    await expect(search).toBeFocused();
    expect(await searchTop()).toBe(top);
  } finally {
    results.resolve(undefined);
  }
  await expect(dialog.getByText(fr.settings_email_empty)).toBeVisible();
  expect(await searchTop()).toBe(top);
  await search.clear();
  await expect(dialog.getByText(garden.title)).toBeVisible();
  const filters = dialog.getByRole("button", { name: fr.collection_filters });
  await filters.click();
  const statuses = page.getByRole("radiogroup", { name: fr.collection_status });
  await statuses
    .getByRole("radio", {
      name: fr.email_updates_on,
      exact: true,
    })
    .click();
  await expect.poll(() => appliedFilter).toBe("on");
  await page.keyboard.press("Escape");
  await expect(filters).toBeFocused();
  await expect(pause).toBeChecked();
});
