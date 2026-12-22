import { expect, type Page, type Request } from "@playwright/test";

import type {
  PostApiV1AuthSessionResponse,
  PostApiV1NotificationInboxResponse,
  PostApiV1ProjectManagementBannerReadResponse,
  PostApiV1UserProfileGetResponse,
} from "#lib/api/generated/types.gen.js";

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

// Make background reads succeed so their retries don't inflate request counts.
export async function mockQuietWorkspace(page: Page) {
  await page.route("**/api/v1/user/profile/get", (route) =>
    route.fulfill({
      json: {
        activePostCount: 0,
        createdAt: "2026-10-01T00:00:00Z",
        username: "town_reader",
        isSiteModerator: false,
        isSiteOrgAdmin: false,
        organizationList: [],
      } satisfies PostApiV1UserProfileGetResponse,
    }),
  );
  await page.route("**/api/v1/notification/inbox", (route) =>
    route.fulfill({
      json: {
        notificationList: [],
        stickyNotificationList: [],
      } satisfies PostApiV1NotificationInboxResponse,
    }),
  );
}

export function expectBearerToken(request: Request) {
  expect(request.headers().authorization).toMatch(/^Bearer /u);
}

export async function mockEmptyProjectList(page: Page) {
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({ json: { projects: [] } }),
  );
}

export async function mockAutomaticProjectBanner(page: Page) {
  await page.route("**/api/v1/project/management/banner/read", (route) =>
    route.fulfill({
      json: {
        revision: "0".repeat(64),
        uploadsEnabled: false,
        automaticGradient: "sky",
      } satisfies PostApiV1ProjectManagementBannerReadResponse,
    }),
  );
}

export async function mockManagedProject({
  page,
  projectSlugId,
}: {
  page: Page;
  projectSlugId: string;
}) {
  await page.route("**/api/v1/project/management/list", (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            access: "managing",
            projectSlugId,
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
