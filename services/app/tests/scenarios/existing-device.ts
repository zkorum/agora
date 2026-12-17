import { expect, type Page } from "@playwright/test";

// Model a returning device through the same browser signer used by Vue and
// Svelte. Browsing the workspace itself no longer creates this key.
export async function provisionExistingDevice(page: Page) {
  await page.route(
    "**/api/v1/auth/check-login-status",
    (route) =>
      route.fulfill({
        json: {
          loggedInStatus: {
            isKnown: false,
            isRegistered: false,
            isLoggedIn: false,
            credentials: { email: null, phone: null, rarimo: null },
          },
        },
      }),
    { times: 1 },
  );
  await page.goto("/dev/session");
  await page.getByRole("button", { name: "Check session" }).click();
  await expect(page.getByRole("status")).toHaveText("Unknown device");
}
