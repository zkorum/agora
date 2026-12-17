import { expect, test } from "@playwright/test";
import { once } from "node:events";

import { createFeedHeadScenario } from "./scenarios/feed-head-api.js";

test("Retry recovers the section and an offline refresh retains its data", async ({
  page,
  context,
}) => {
  const server = createFeedHeadScenario(["unavailable", "unavailable", "ok"]);
  try {
    server.listen(4185, "127.0.0.1");
    await once(server, "listening");
    let attempts = 0;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.url().endsWith("/api/v1/conversation/feed/head")
      ) {
        attempts++;
      }
    });
    const retry = page.getByRole("button", { name: /retry/i });
    const refresh = page.getByRole("button", { name: /refresh/i });
    const item = page.getByText("demo", { exact: true });
    await page.goto("/dev/feed-head");
    await expect(retry).toBeEnabled();
    expect(attempts).toBe(2);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await retry.click();
    await expect(item).toBeVisible();
    expect(attempts).toBe(3);

    await context.setOffline(true);
    await refresh.click();
    await expect(retry).toBeEnabled();
    await expect(item).toBeVisible();
    expect(attempts).toBe(5);

    await context.setOffline(false);
    await retry.click();
    await expect(refresh).toBeEnabled();
    await expect(item).toBeVisible();
    expect(attempts).toBe(6);
  } finally {
    await server[Symbol.asyncDispose]();
  }
});
