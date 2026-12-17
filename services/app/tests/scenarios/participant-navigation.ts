import { expect, type Page } from "@playwright/test";

export async function openInteractivePage({
  page,
  path,
}: {
  page: Page;
  path: string;
}) {
  const session = page.waitForResponse("**/api/v1/auth/session");
  await page.goto(path);
  await session;
}

// Follow a portable address in the same workspace. A document navigation
// would discard the guest's tab-local visits and invitation matches.
export async function openLink({ page, href }: { page: Page; href: string }) {
  const openedAt = await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
    return performance.timeOrigin;
  }, href);
  await expect(page).toHaveURL(href);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(openedAt);
}
