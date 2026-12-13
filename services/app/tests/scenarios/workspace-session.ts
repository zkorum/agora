import { expect, type Page, type Request } from "@playwright/test";

import type { PostApiV1AuthSessionResponse } from "#lib/api/generated/types.gen.js";

import type messages from "../../messages/en.json";
import { provisionExistingDevice } from "./existing-device.js";

export const signedInSession = {
  kind: "signed-in",
  userId: "09c2a7e3-aa70-49fd-bec1-74ab970850b9",
} satisfies PostApiV1AuthSessionResponse;

export async function mockSession({
  page,
  session,
}: {
  page: Page;
  session: PostApiV1AuthSessionResponse;
}) {
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: session }),
  );
}

export async function provisionSignedInDevice(page: Page) {
  await provisionExistingDevice(page);
  await mockSession({ page, session: signedInSession });
}

export function expectBearerToken(request: Request) {
  expect(request.headers().authorization).toMatch(/^Bearer /u);
}

export async function mockEmptyProjectList(page: Page) {
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({ json: { projects: [] } }),
  );
}

export async function mockManagedProject({
  page,
  projectManagementSlugId,
}: {
  page: Page;
  projectManagementSlugId: string;
}) {
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            access: "managing",
            projectManagementSlugId,
            title: "Town planning",
            directoryVisibility: "unlisted",
            managingOrganizationNames: ["Planning team"],
            managementOrganizationSlugIds: ["test-organization-slug"],
            conversationCount: 1,
          },
        ],
      },
    }),
  );
}

export async function mockReturningLogin(page: Page) {
  await provisionExistingDevice(page);
  let signedIn = false;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: signedIn ? signedInSession : { kind: "visitor" } }),
  );
  await page.route("**/api/v1/auth/email/authenticate", (route) =>
    route.fulfill({
      json: {
        success: true,
        codeExpiry: new Date(Date.now() + 300_000).toISOString(),
        nextCodeSoonestTime: new Date().toISOString(),
      },
    }),
  );
  await page.route("**/api/v1/auth/signup/verify", (route) => {
    signedIn = true;
    return route.fulfill({
      json: {
        success: true,
        accountMerged: false,
        userId: signedInSession.userId,
      },
    });
  });
  await page.route("**/api/v1/auth/signup/outcome", (route) =>
    route.fulfill({ json: { kind: "no-signup" } }),
  );
}

export async function completeEmailLogin({
  page,
  labels,
}: {
  page: Page;
  labels: Pick<
    typeof messages,
    "auth_email" | "auth_continue" | "auth_code_label"
  >;
}) {
  const login = page.getByRole("dialog");
  await login
    .getByRole("textbox", { name: labels.auth_email })
    .fill("member@example.org");
  await login.getByRole("button", { name: labels.auth_continue }).click();
  await login
    .getByRole("textbox", { name: labels.auth_code_label })
    .fill("001234");
  await login.getByRole("button", { name: labels.auth_continue }).click();
}
