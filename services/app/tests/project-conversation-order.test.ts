import { expect, type Page, test } from "@playwright/test";

import messages from "../messages/en.json" with { type: "json" };
import type { PostApiV1ProjectManagementConversationOrderReadResponse } from "../src/lib/api/generated/types.gen.js";
import {
  expectBearerToken,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const projectSlugId = "qB-lWum";
type Order = PostApiV1ProjectManagementConversationOrderReadResponse;

function slugId(card: NonNullable<Order["conversations"][number]["source"]>) {
  return card.kind === "draft" ? card.draftSlugId : card.conversationSlugId;
}

async function setupProject({ page, read }: { page: Page; read: () => Order }) {
  await provisionSignedInDevice(page);
  const title = "Local transport";
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            title,
            projectSlugId,
            directoryVisibility: "unlisted",
            managingOrganizationNames: [],
            access: "managing",
            managementOrganizationSlugIds: ["test-organization-slug"],
            conversationCount: read().conversations.length,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/conversation/draft/linked/sources", (route) => {
    expectBearerToken(route.request());
    // The catalog groups published activities before drafts, not in saved order.
    const sources = read().conversations.map((card) => ({
      slugId: slugId(card),
      source:
        card.source?.kind === "published"
          ? {
              kind: "published",
              conversationSlugId: card.source.conversationSlugId,
            }
          : card.source,
      conversationType: card.conversationType,
      title: card.title,
      status: card.kind === "draft" ? "draft" : "open",
    }));
    return route.fulfill({
      json: {
        sources: [
          ...sources.filter((card) => card.status === "open"),
          ...sources.filter((card) => card.status === "draft"),
        ],
      },
    });
  });
  function cards() {
    return read().conversations.map((card) => ({
      title: card.title,
      conversationType: card.conversationType,
      ...(card.kind === "draft"
        ? { status: "draft", draftSlugId: card.draftSlugId }
        : { status: "open", conversationSlugId: card.conversationSlugId }),
    }));
  }
  await page.route("**/api/v1/project/management/navigation", (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ projectSlugId });
    return route.fulfill({
      json: { title, access: "managing", conversations: cards() },
    });
  });
  await page.route("**/api/v1/project/management/overview", (route) => {
    const conversations = cards();
    const draftCount = conversations.filter(
      (card) => card.status === "draft",
    ).length;
    return route.fulfill({
      json: {
        title,
        draftCount,
        publishedCount: conversations.length - draftCount,
        conversations,
      },
    });
  });
}

test("overview keeps source credit but waits for a complete order before suggesting follow-ups", async ({
  page,
}) => {
  // Drafts and published activities have separate uniqueness constraints.
  const source = { kind: "published", conversationSlugId: "shared1" } as const;
  const order: Order = {
    revision: 1,
    conversations: [
      { ...source, title: "Roads", conversationType: "gathering" },
      {
        kind: "published",
        conversationSlugId: "ordr0002",
        title: "Parks",
        conversationType: "gathering",
      },
      {
        kind: "draft",
        draftSlugId: "shared1",
        title: "Routes",
        conversationType: "polis",
        source,
      },
    ],
  };
  await setupProject({ page, read: () => order });
  await page.route(
    "**/api/v1/project/management/navigation",
    (route) =>
      route.fulfill({
        json: {
          title: "Local transport",
          access: "managing",
          conversations: [],
        },
      }),
    { times: 1 },
  );
  await page.goto(`/manage/project/${projectSlugId}`);
  await expect(page.getByRole("article")).toHaveCount(3);
  const retry = page
    .getByRole("region", { name: messages.project_create_conversations })
    .getByRole("button", { name: messages.auth_retry });
  await expect(retry).toHaveAccessibleDescription(
    `${messages.linked_picker_title}: ${messages.authoring_action_failed}`,
  );
  await expect(
    page.getByRole("button", { name: "Linked from Roads" }),
  ).toBeVisible();
  const suggested = page.getByRole("article").filter({
    has: page.getByRole("heading", {
      name: messages.linked_conversation_project_next,
    }),
  });
  await expect(suggested).toHaveCount(0);
  await retry.click();
  await expect(suggested.getByRole("heading", { level: 3 })).toHaveText([
    "Parks",
    "Routes",
  ]);
  await expect(
    page.getByText(messages.linked_conversation_follow_up, { exact: true }),
  ).toHaveCount(0);
});

test("staged moves survive publication of a linked source and a delayed reopening read", async ({
  page,
}) => {
  const planned = {
    kind: "draft",
    draftSlugId: "planSrc",
  } as const;
  const published = {
    kind: "published",
    conversationSlugId: "ordr0001",
  } as const;
  const source = {
    ...published,
    publishedFromDraftSlugId: planned.draftSlugId,
  };
  const followUp = {
    kind: "draft",
    draftSlugId: "shared1",
  } as const;
  const independent = {
    kind: "published",
    conversationSlugId: "ordr0002",
  } as const;
  const roads = {
    ...source,
    title: "Roads",
    conversationType: "gathering",
  } as const;
  const routes = {
    ...followUp,
    title: "Routes",
    conversationType: "polis",
    source,
  } as const;
  const parks = {
    ...independent,
    title: "Parks",
    conversationType: "polis",
  } as const;
  let order: Order = {
    revision: 1,
    conversations: [
      { ...planned, title: "Proposed roads", conversationType: "gathering" },
      { ...routes, source: planned },
      parks,
    ],
  };
  await setupProject({ page, read: () => order });
  const writes: unknown[] = [];
  const release = Promise.withResolvers<undefined>();
  await page.route(
    "**/api/v1/project/management/conversation-order/read",
    async (route) => {
      expectBearerToken(route.request());
      expect(route.request().postDataJSON()).toEqual({
        projectSlugId,
      });
      if (writes.length === 2) {
        await release.promise;
        // A genuinely new draft replaces the deleted follow-up, not its slot.
        order = {
          revision: 4,
          conversations: [
            parks,
            roads,
            {
              kind: "draft",
              draftSlugId: "rZf4Wsd",
              title: "Cycling",
              conversationType: "polis",
            },
          ],
        };
      }
      await route.fulfill({ json: order });
    },
  );
  await page.route(
    "**/api/v1/project/management/conversation-order/save",
    (route) => {
      expectBearerToken(route.request());
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) {
        order = { revision: 2, conversations: [roads, parks, routes] };
        return route.fulfill({ status: 409 });
      }
      order = { revision: 3, conversations: [parks, roads, routes] };
      return route.fulfill({ json: order });
    },
  );

  await page.goto(`/manage/project/${projectSlugId}`);
  const card = (name: string) =>
    page.getByRole("article").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });
  const next = { name: messages.linked_conversation_project_next };
  // Parks is both last and last published, although Routes ends the catalog.
  await expect(card("Parks").getByRole("heading", next)).toBeVisible();
  await expect(page.getByRole("heading", next)).toHaveCount(1);
  await expect(
    card("Routes").getByRole("button", { name: "Linked from Proposed roads" }),
  ).toBeVisible();
  const reorder = page.getByRole("button", {
    name: messages.project_order_button,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.project_order_title,
  });
  const rows = dialog.getByRole("listitem");
  const grip = dialog.getByRole("button", { name: /Move Parks/u });
  const save = dialog.getByRole("button", {
    name: messages.project_order_save,
    exact: true,
  });
  await reorder.click();
  await expect(
    dialog.getByText(messages.project_workspace_activity_draft, {
      exact: true,
    }),
  ).toHaveCount(2);
  await dialog.getByRole("button", { name: /Move Routes/u }).press("ArrowUp");
  await expect(dialog.getByRole("alert")).toContainText("Proposed roads");
  await expect(rows.first()).toContainText("Proposed roads");
  await grip.press("ArrowUp");
  await expect(grip).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(rows.first()).toContainText("Parks");
  expect(writes).toEqual([]);
  await save.click();
  await expect(dialog.getByText(messages.project_order_review)).toBeVisible();
  await expect(rows.locator("strong")).toHaveText(["Parks", "Roads", "Routes"]);
  await expect(
    dialog.getByText(messages.project_order_membership_changed),
  ).toHaveCount(0);
  await expect(rows.first()).toContainText("Saved position: 2");
  await dialog.getByRole("button", { name: /Move Routes/u }).press("ArrowUp");
  await expect(
    dialog.getByRole("alert").filter({ hasText: "Roads" }),
  ).toContainText("Routes");
  const proposal = {
    projectSlugId,
    activities: [independent, planned, followUp],
  };
  expect(writes).toEqual([{ ...proposal, expectedRevision: 1 }]);
  await dialog
    .getByRole("button", { name: messages.project_order_save_mine })
    .click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([
    { ...proposal, expectedRevision: 1 },
    {
      projectSlugId,
      activities: [independent, published, followUp],
      expectedRevision: 2,
    },
  ]);

  // After saving, the last published card links to its existing draft;
  // the last draft offers its own next steps, separate from source credit.
  await expect(
    card("Roads").getByRole("link", { name: /Routes/ }),
  ).toHaveAttribute("href", `/manage/draft/${followUp.draftSlugId}`);
  await expect(card("Routes").getByRole("heading", next)).toBeVisible();
  await expect(page.getByRole("heading", next)).toHaveCount(1);
  await expect(
    card("Routes").getByRole("button", { name: "Linked from Roads" }),
  ).toBeVisible();

  await reorder.click();
  try {
    await expect(rows.first()).toContainText("Parks");
    await grip.press("ArrowDown");
    await grip.press("ArrowDown");
    await expect(rows.last()).toContainText("Parks");
    await expect(save).toBeDisabled();
  } finally {
    release.resolve(undefined);
  }
  await expect(dialog.getByText(messages.project_order_review)).toBeVisible();
  await expect(
    dialog.getByText(messages.project_order_membership_changed),
  ).toBeVisible();
  await expect(rows.locator("strong")).toHaveText([
    "Roads",
    "Parks",
    "Cycling",
  ]);
  await dialog
    .getByRole("button", { name: messages.project_order_use_saved })
    .click();
  await expect(rows.locator("strong")).toHaveText([
    "Parks",
    "Roads",
    "Cycling",
  ]);
  expect(writes).toHaveLength(2);
});

test("draft-only projects support whole-row drag, discard and saved positions for matching titles", async ({
  page,
}) => {
  const first = {
    kind: "draft",
    draftSlugId: "indep_1",
  } as const;
  const source = {
    kind: "draft",
    draftSlugId: "planSrc",
  } as const;
  const child = {
    kind: "draft",
    draftSlugId: "planDst",
  } as const;
  const independent = {
    ...first,
    title: "Budget",
    conversationType: "polis",
  } as const;
  const gathering = {
    ...source,
    title: "Parks",
    conversationType: "gathering",
  } as const;
  const mapping = {
    ...child,
    title: "Parks",
    conversationType: "polis",
    source,
  } as const;
  let order: Order = {
    revision: 1,
    conversations: [independent, gathering, mapping],
  };
  await setupProject({ page, read: () => order });
  const writes: unknown[] = [];
  await page.route(
    "**/api/v1/project/management/conversation-order/read",
    (route) => route.fulfill({ json: order }),
  );
  await page.route(
    "**/api/v1/project/management/conversation-order/save",
    (route) => {
      writes.push(route.request().postDataJSON());
      order = { revision: 2, conversations: [gathering, independent, mapping] };
      return route.fulfill({ json: order });
    },
  );
  await page.goto(`/manage/project/${projectSlugId}`);
  const reorder = page.getByRole("button", {
    name: messages.project_order_button,
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.project_order_title,
  });
  const rows = dialog.getByRole("listitem");
  const titles = rows.locator("strong");
  await reorder.click();
  await titles.first().dragTo(titles.nth(1));
  await expect(titles).toHaveText(["Parks", "Budget", "Parks"]);
  await dialog
    .getByRole("button", { name: messages.project_create_cancel, exact: true })
    .click();
  await page
    .getByRole("dialog", { name: messages.editor_discard_title })
    .getByRole("button", { name: messages.editor_discard_changes, exact: true })
    .click();
  await expect(reorder).toBeFocused();
  expect(writes).toEqual([]);
  await reorder.click();
  await expect(titles.first()).toHaveText("Budget");
  await expect(rows.nth(1).getByRole("button")).toHaveAccessibleDescription(
    /Before .*#3.*Mapping/u,
  );
  const position = rows.filter({ hasText: "Budget" }).getByRole("spinbutton");
  await position.fill("2");
  await position.press("Enter");
  await expect(position).toBeFocused();
  await position.fill("0");
  await position.press("Enter");
  await expect(position).toHaveValue("2");
  await expect(rows.last().getByRole("spinbutton")).toHaveAccessibleDescription(
    /After .*#1.*Gathering/u,
  );
  await dialog
    .getByRole("button", { name: messages.project_order_save, exact: true })
    .click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([
    {
      projectSlugId,
      expectedRevision: 1,
      activities: [source, first, child],
    },
  ]);
  await page.reload();
  await reorder.click();
  await expect(titles).toHaveText(["Parks", "Budget", "Parks"]);
});
