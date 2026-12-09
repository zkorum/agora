import { expect, test } from "@playwright/test";

import * as m from "#lib/paraglide/messages.js";

import { MAX_GATHERING_TEXT_LENGTH } from "../../../shared/src/gatheringLimits.js";
import messages from "../../messages/en.json" with { type: "json" };

test("facilitators can cancel, moderate a statement with a reason, and undo moderation from history", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-opinion-moderation-feed--facilitator&viewMode=story",
  );
  const article = page
    .getByRole("article")
    .filter({ hasText: messages.demo_crossings });
  const moderate = article.getByRole("button", {
    name: messages.moderation_moderate,
    exact: true,
  });
  const overflow = article.getByRole("button", {
    name: messages.moderation_statement_actions,
  });
  const dialog = page.getByRole("dialog", {
    name: messages.moderation_moderate_statement,
  });
  const confirm = dialog.getByRole("button", {
    name: messages.moderation_moderate,
    exact: true,
  });
  await expect(
    article.getByRole("list", { name: messages.opinion_feed_votes }),
  ).toContainText("80 (62.5%)");
  await moderate.press("Enter");
  await expect(dialog).toContainText(messages.demo_crossings);
  await expect(dialog).toContainText(messages.moderation_moderate_effect);
  await expect(confirm).toBeDisabled();
  await dialog
    .getByLabel(messages.opinion_feed_explanation)
    .fill("Discard this");
  await dialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await page
    .getByRole("dialog", { name: messages.editor_discard_title })
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(moderate).toBeFocused();
  await overflow.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveCount(1);
  await expect(
    page.getByRole("menuitem", { name: messages.moderation_copy_statement }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overflow).toBeFocused();
  await moderate.click();
  await expect(
    dialog.getByLabel(messages.opinion_feed_explanation),
  ).toHaveValue("");
  await dialog
    .getByRole("combobox", { name: messages.opinion_feed_reason })
    .click();
  await page
    .getByRole("option", { name: messages.opinion_reason_off_topic })
    .click();
  await dialog
    .getByLabel(messages.opinion_feed_explanation)
    .fill("Already discussed.");
  await confirm.click();
  await expect(article).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.getByRole("radio", { name: messages.moderation_history }).click();
  await expect(article).toContainText(messages.opinion_reason_off_topic);
  await expect(article).toContainText("Already discussed.");
  await expect(moderate).toHaveCount(0);
  await overflow.click();
  await expect(page.getByRole("menuitem")).toHaveCount(1);
  await expect(
    page.getByRole("menuitem", { name: messages.moderation_copy_statement }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const undo = article.getByRole("button", { name: messages.moderation_undo });
  const undoDialog = page.getByRole("dialog", {
    name: messages.moderation_undo_confirm_title,
  });
  const confirmUndo = undoDialog.getByRole("button", {
    name: messages.moderation_undo,
    exact: true,
  });
  await undo.press("Enter");
  await expect(undoDialog).toHaveAccessibleDescription(
    messages.moderation_undo_confirm_description,
  );
  await undoDialog
    .getByRole("button", { name: messages.project_create_cancel })
    .click();
  await expect(undo).toBeFocused();
  await expect(article).toContainText("Already discussed.");
  await undo.press("Enter");
  await page.keyboard.press("Escape");
  await expect(undo).toBeFocused();
  await undo.press("Enter");
  await confirmUndo.click();
  await expect(article).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toBeFocused();
  // The example already in History can be restored just like a new decision.
  await page
    .getByRole("article")
    .filter({ hasText: messages.demo_buses })
    .getByRole("button", { name: messages.moderation_undo })
    .click();
  await confirmUndo.click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page
    .getByRole("radio", { name: messages.moderation_statement_review })
    .click();
  await expect(moderate).toBeEnabled();
  await expect(article).not.toContainText("Already discussed.");
  await expect(
    article.getByRole("list", { name: messages.opinion_feed_votes }),
  ).toContainText("80 (62.5%)");
});

test("without moderation permission the overflow still copies only the statement text", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(
    "/iframe.html?id=agora-opinion-moderation-feed--read-only&viewMode=story",
  );
  const article = page
    .getByRole("article")
    .filter({ hasText: messages.demo_benches });
  await expect(
    article.getByRole("button", {
      name: messages.moderation_moderate,
      exact: true,
    }),
  ).toHaveCount(0);
  const overflow = article.getByRole("button", {
    name: messages.moderation_statement_actions,
  });
  const copy = page.getByRole("menuitem", {
    name: messages.moderation_copy_statement,
  });
  await overflow.click();
  await expect(page.getByRole("menuitem")).toHaveCount(1);
  await copy.click();
  const notifications = page.getByRole("region", {
    name: messages.project_workspace_notifications,
  });
  await expect(notifications).toContainText(
    messages.moderation_statement_copied,
  );
  await expect
    .poll(
      async () =>
        await page.evaluate(async () => await navigator.clipboard.readText()),
    )
    .toBe(messages.demo_benches);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await overflow.press("Enter");
  await copy.press("Enter");
  await expect(notifications).toContainText(messages.moderation_copy_failed);
  await expect(notifications).not.toContainText(
    messages.moderation_statement_copied,
  );
  await expect(overflow).toBeFocused();
  await page.getByRole("radio", { name: messages.moderation_history }).click();
  await expect(page.getByRole("article")).toContainText(messages.demo_buses);
  await expect(
    page.getByRole("button", { name: messages.moderation_undo }),
  ).toHaveCount(0);
});

test("a late clipboard failure does not replace feedback for a newer copy", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-opinion-moderation-feed--read-only&viewMode=story",
  );
  await page.evaluate(() => {
    let firstWrite = true;
    navigator.clipboard.writeText = async () => {
      if (firstWrite) {
        firstWrite = false;
        await new Promise<void>((resolve) => {
          window.addEventListener(
            "finish-first-copy",
            () => {
              resolve();
            },
            { once: true },
          );
        });
        throw new DOMException("Clipboard write denied", "NotAllowedError");
      }
    };
  });
  const copy = page.getByRole("menuitem", {
    name: messages.moderation_copy_statement,
  });
  for (const statement of [messages.demo_benches, messages.demo_crossings]) {
    await page
      .getByRole("article")
      .filter({ hasText: statement })
      .getByRole("button", { name: messages.moderation_statement_actions })
      .click();
    await copy.click();
  }
  const notifications = page.getByRole("region", {
    name: messages.project_workspace_notifications,
  });
  await expect(notifications).toContainText(
    messages.moderation_statement_copied,
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("finish-first-copy")),
  );
  await expect(notifications).toContainText(
    messages.moderation_statement_copied,
  );
});

test("format edits save only the ordered backend fields; presets and manual limits edit the same value", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-gathering-response-format-editor--editable-format&viewMode=story",
  );
  const launch = page.getByRole("button", {
    name: messages.gathering_format_edit,
  });
  await launch.click();
  const field = page.getByRole("region", {
    name: m.gathering_format_field({ number: 1 }),
    exact: true,
  });
  await field
    .getByRole("combobox", { name: messages.gathering_format_preset })
    .click();
  await page
    .getByRole("option", { name: messages.gathering_format_long })
    .click();
  await expect(field.getByRole("spinbutton")).toHaveValue("2000");
  await field.getByRole("spinbutton").fill("777");
  await expect(
    field.getByRole("combobox", { name: messages.gathering_format_preset }),
  ).toContainText(messages.gathering_format_custom);
  await field.getByLabel(messages.gathering_format_required).uncheck();
  await field
    .getByRole("button", {
      name: m.gathering_format_down({
        name: m.gathering_format_field({ number: 1 }),
      }),
    })
    .click();
  await page
    .getByRole("button", { name: messages.gathering_format_save })
    .click();
  const saved: unknown = JSON.parse(
    await page.getByLabel("Saved format").innerText(),
  );
  expect(saved).toEqual([
    {
      fieldId: "00000000-0000-4000-a000-000000000002",
      label: "Body",
      required: true,
      characterLimit: 2000,
    },
    {
      fieldId: "00000000-0000-4000-a000-000000000001",
      label: "Title",
      required: false,
      characterLimit: 777,
    },
  ]);
  await launch.click();
  await page
    .getByRole("button", { name: messages.gathering_format_add })
    .click();
  await page
    .getByRole("button", {
      name: m.gathering_format_field({ number: 3 }),
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: messages.gathering_format_save })
    .click();
  await expect(page.getByRole("alert")).toBeVisible();
  const invalidName = page
    .getByRole("region", { name: m.gathering_format_field({ number: 3 }) })
    .getByRole("textbox", { name: messages.gathering_format_label });
  await expect(invalidName).toHaveAttribute("aria-invalid", "true");
  await expect(invalidName).toBeFocused();
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: messages.conversation_edit_leave_title })
    .getByRole("button", { name: messages.editor_discard_changes })
    .click();
  await expect(launch).toBeFocused();
  await launch.click();
  await expect(page.getByRole("dialog").getByRole("region")).toHaveCount(2);
});

test("the format editor keeps at least one field and rejects empty or out-of-range character limits", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-gathering-response-format-editor--editable-format&viewMode=story",
  );
  await page
    .getByRole("button", { name: messages.gathering_format_edit })
    .click();
  await page
    .getByRole("button", {
      name: m.selector_remove_selection({
        name: m.gathering_format_field({ number: 2 }),
      }),
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: m.selector_remove_selection({
        name: m.gathering_format_field({ number: 1 }),
      }),
    }),
  ).toBeDisabled();
  const limit = page.getByRole("spinbutton");
  const save = page.getByRole("button", {
    name: messages.gathering_format_save,
  });
  for (const invalid of [
    "",
    "0",
    String(MAX_GATHERING_TEXT_LENGTH + 1),
    "1.5",
  ]) {
    await limit.fill(invalid);
    await save.click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  await limit.fill(String(MAX_GATHERING_TEXT_LENGTH));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await limit.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: messages.gathering_format_edit })
    .click();
  await expect(limit).toHaveValue(String(MAX_GATHERING_TEXT_LENGTH));
  const add = page.getByRole("button", { name: messages.gathering_format_add });
  for (let i = 1; i < 6; i++) await add.click();
  await expect(add).toBeDisabled();
  await expect(page.getByRole("dialog").getByRole("region")).toHaveCount(6);
});
