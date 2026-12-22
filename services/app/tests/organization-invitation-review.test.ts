import { expect, test } from "@playwright/test";

import type {
  PostApiV1AuthSessionResponse,
  PostApiV1OrganizationInvitationsReviewResponse,
} from "#lib/api/generated/types.gen.js";

import fr from "../messages/fr.json" with { type: "json" };
import { provisionExistingDevice } from "./scenarios/existing-device.js";
import {
  expectBearerToken,
  provisionSignedInDevice,
  signedInSession as recipient,
} from "./scenarios/workspace-session.js";

const invitationSlugId = "inviteFixture00000001A";
const legacyId = "4bf263f2-fd00-8380-a21a-cd0bb2da4f44";
const organizationSlugId = "organizationFixture00A";
const reviewPath = "**/api/v1/organization/invitations/review";
const respondPath = "**/api/v1/organization/invitations/respond";
const pending = {
  status: "pending",
  invitationSlugId,
  organizationName: "River Access Association",
  email: "river.reader@example.org",
  role: "manager",
  expiresAt: "2099-01-01T00:00:00.000Z",
} satisfies PostApiV1OrganizationInvitationsReviewResponse;

test("a delivered invitation recovers a lost acceptance on the normal route", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const { promise: releaseRead, resolve: finishRead } =
    Promise.withResolvers<undefined>();
  let outage = true;
  let decisions = 0;
  let confirmedReads = 0;
  await page.route(reviewPath, async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      invitationReference: legacyId,
    });
    expectBearerToken(route.request());
    await releaseRead;
    if (outage)
      return route.fulfill({
        status: 503,
        headers: { "Retry-After": "90" },
      });
    if (!decisions) return route.fulfill({ json: pending });
    confirmedReads++;
    return route.fulfill({
      json: {
        status: "accepted",
        invitationSlugId,
        organizationSlugId,
      } satisfies PostApiV1OrganizationInvitationsReviewResponse,
    });
  });
  await page.route(respondPath, (route) => {
    expect(route.request().postDataJSON()).toEqual({
      invitationSlugId,
      decision: "accept",
    });
    expectBearerToken(route.request());
    decisions++;
    return route.abort("connectionreset");
  });

  const address = `/fr/invitations/${legacyId}`;
  const accept = page.getByRole("button", { name: fr.org_accept, exact: true });
  const retry = page.getByRole("button", { name: fr.auth_retry, exact: true });
  try {
    await page.goto(address);
    await expect(
      page.getByRole("heading", { name: fr.org_review }),
    ).toBeVisible();
    await expect(accept).toHaveCount(0);
  } finally {
    finishRead(undefined);
  }
  await expect(retry).toBeVisible();
  expect(decisions).toBe(0);
  outage = false;
  await retry.click();
  await expect(page.getByText(pending.organizationName)).toBeVisible();
  await accept.click();
  await expect(page.getByText(fr.org_accepted)).toBeFocused();
  await expect(page).toHaveURL(address);
  expect(decisions).toBe(1);
  expect(confirmedReads).toBe(1);
  await expect(page.getByRole("link", { name: fr.org_view })).toHaveAttribute(
    "href",
    `/fr/organizations/${organizationSlugId}`,
  );
  await page.reload();
  await expect(page.getByText(fr.org_accepted)).toBeVisible();
  expect(decisions).toBe(1);
});

test("logout clears a pending invitation in both tabs and a different account sees no details", async ({
  page,
  context,
}) => {
  await provisionExistingDevice(page);
  let session: PostApiV1AuthSessionResponse = recipient;
  await context.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: session }),
  );
  await context.route("**/api/v1/user/profile/get", (route) =>
    route.fulfill({
      json: {
        username: "river_reader",
        activePostCount: 0,
        createdAt: "2026-10-01T00:00:00Z",
        isSiteModerator: false,
        isSiteOrgAdmin: false,
        organizationList: [],
      },
    }),
  );
  await context.route(reviewPath, (route) =>
    route.fulfill({
      json: session === recipient ? pending : { status: "unavailable" },
    }),
  );
  await context.route("**/api/v1/auth/logout", (route) => {
    session = { kind: "visitor" };
    return route.fulfill({ status: 200 });
  });
  const decisions: string[] = [];
  await context.route(respondPath, (route) => {
    decisions.push(route.request().method());
    return route.abort();
  });
  const address = `/fr/invitations/${invitationSlugId}`;
  const second = await context.newPage();
  await page.goto(address);
  await second.goto(address);
  const tabs = [page, second];
  for (const tab of tabs)
    await expect(tab.getByText(pending.email, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /river_reader/u }).click();
  await page.getByRole("menuitem", { name: fr.app_account_logout }).click();
  await expect(page.getByText(fr.auth_logout_done)).toBeVisible();
  for (const tab of tabs) {
    await expect(
      tab.getByRole("region", { name: fr.auth_login_required }),
    ).toBeVisible();
    await expect(tab.getByText(pending.email)).toHaveCount(0);
    await expect(tab.getByText(fr.auth_session_ended)).toHaveCount(0);
    await expect(tab).toHaveURL(address);
  }
  await expect(second.getByText(fr.auth_logout_done)).toHaveCount(0);
  session = {
    kind: "signed-in",
    userId: "347e313a-0a79-4628-b0a2-9053fd1f733f",
  };
  await second.reload();
  await expect(second.getByText(fr.org_invitation_unavailable)).toBeVisible();
  await expect(second.getByText(pending.organizationName)).toHaveCount(0);
  await expect(second.getByText(pending.email)).toHaveCount(0);
  await expect(
    second.getByRole("button", { name: fr.org_accept, exact: true }),
  ).toHaveCount(0);
  expect(decisions).toEqual([]);
});
