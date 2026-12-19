import { expect, test } from "@playwright/test";

import messages from "../../messages/en.json" with { type: "json" };

test("refunding seven credits updates both the visible balance and the meter", async ({
  page,
}) => {
  // This ballot spends 49 credits on support and 16 on opposition.
  await page.goto(
    "/iframe.html?id=agora-quadratic-voting--allocated&viewMode=story&args=totalCredits:65",
  );
  const footer = page.locator("footer");
  const meter = footer.getByRole("meter", {
    name: messages.participant_qv_credits,
  });
  await expect(
    footer.getByText("Credits left: 0 / 65", { exact: true }),
  ).toBeVisible();
  await expect(meter).toHaveAttribute("aria-valuenow", "0");

  await page
    .getByRole("button", { name: /^Increase votes for: Keep the current/ })
    .click();
  const balance = "Credits left: 7 / 65";
  await expect(footer.getByText(balance, { exact: true })).toBeVisible();
  await expect(meter).toHaveAttribute("aria-valuetext", balance);
  await expect(meter).toHaveAttribute("aria-valuemax", "65");
  await expect(meter).toHaveAttribute("aria-valuenow", "7");
});

test("a zero credit allowance shows the balance without an invalid meter range", async ({
  page,
}) => {
  await page.goto(
    "/iframe.html?id=agora-quadratic-voting--zero-budget&viewMode=story",
  );
  await expect(
    page.getByText("Credits left: 0 / 0", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("meter")).toHaveCount(0);
});

test("keyboard expansion keeps the QV disclosure above the sticky footer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(
    "/iframe.html?id=agora-quadratic-voting--long-document&viewMode=story",
  );
  const row = page.getByRole("listitem").filter({
    hasText: "Select three streets through a shared survey",
  });
  const expand = row.getByRole("button", { name: messages.common_see_more });
  await expand.press("Enter");
  const collapse = row.getByRole("button", { name: messages.common_see_less });
  await expect(collapse).toBeFocused();
  await expect(collapse).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      collapse.evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(left + width / 2, top + height / 2),
        );
      }),
    )
    .toBe(true);
  await collapse.press("Enter");
  await expect(expand).toBeFocused();
});

test("reading a formatted comparison item does not select it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(
    "/iframe.html?id=agora-choice-card--long-statement&viewMode=story",
  );
  const read = page.getByRole("button", { name: messages.common_see_more });
  await read.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: messages.authoring_statement,
  });
  await expect(dialog.getByRole("strong").first()).toHaveText(
    "safer crossings",
  );
  await page.keyboard.press("Escape");
  await expect(read).toBeFocused();
  const choice = page.getByRole("radio", {
    name: /^Choose this statement:.*safer crossings/,
  });
  await expect(choice).not.toBeChecked();
  await choice.press("Space");
  await expect(choice).toBeChecked();
});

test("statements remain readable when pairwise voting is disabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(
    "/iframe.html?id=agora-choice-card--long-statement&viewMode=story&args=disabled:true",
  );
  const choice = page.getByRole("radio", { name: /safer crossings/ });
  await expect(choice).toBeDisabled();
  const read = page.getByRole("button", { name: messages.common_see_more });
  await read.click();
  await page
    .getByRole("button", { name: messages.workspace_dialog_close })
    .click();
  await expect(read).toBeFocused();
  await expect(choice).not.toBeChecked();
});
