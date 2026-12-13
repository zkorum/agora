import { expect, test } from "@playwright/test";

import type {
  PostApiV1ProjectManagementOwnershipIncomingResponse,
  PostApiV1ProjectManagementOwnershipReviewResponse,
} from "#lib/api/generated/types.gen.js";

import fr from "../messages/fr.json" with { type: "json" };
import {
  expectBearerToken,
  mockSession,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const ownership = "**/api/v1/project/management/ownership";
const invitation = {
  invitationSlugId: "ownerInviteFixture000A",
  projectTitle: "River Access Project",
  sender: {
    organizationSlugId: "senderOrganization000A",
    name: "River Council",
  },
  recipient: {
    organizationSlugId: "targetOrganization000A",
    name: "Access Association",
  },
  createdAt: "2026-10-01T10:00:00.000Z",
  expiresAt: "2099-01-01T10:00:00.000Z",
} satisfies PostApiV1ProjectManagementOwnershipIncomingResponse[number];
const projectManagementSlugId = "ownerProjectFixture00A";
const legacyId = "c26506aa-e301-4374-a38d-3d3157ed2421";
const list = "/fr/organizations?tab=invitations";
const slugPath = `/fr/invitations/project-ownership/${invitation.invitationSlugId}`;
const legacyPath = `/fr/invitations/project-ownership/${legacyId}`;

test("the ownership invitation list opens a signed review and recovers a lost acceptance", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({ json: { organizations: [] } }),
  );
  const decisions: unknown[] = [];
  const reviews: unknown[] = [];
  let confirmedReads = 0;
  await page.route(`${ownership}/incoming`, (route) => {
    expectBearerToken(route.request());
    return route.fulfill({ json: decisions.length ? [] : [invitation] });
  });
  await page.route(`${ownership}/review`, (route) => {
    expectBearerToken(route.request());
    reviews.push(route.request().postDataJSON());
    if (!decisions.length)
      return route.fulfill({
        json: {
          ...invitation,
          status: "pending",
        } satisfies PostApiV1ProjectManagementOwnershipReviewResponse,
      });
    confirmedReads++;
    return route.fulfill({
      json: {
        invitationSlugId: invitation.invitationSlugId,
        projectManagementSlugId,
        status: "accepted",
      } satisfies PostApiV1ProjectManagementOwnershipReviewResponse,
    });
  });
  await page.route(`${ownership}/decide`, (route) => {
    expectBearerToken(route.request());
    decisions.push(route.request().postDataJSON());
    return route.abort("connectionreset");
  });

  await page.goto(list);
  const open = page.getByRole("link", {
    name: fr.project_ownership_review,
    exact: true,
  });
  await expect(open).toHaveAttribute("href", slugPath);
  await open.press("Enter");
  await expect(page).toHaveURL(slugPath);
  const accept = page.getByRole("button", {
    name: fr.project_ownership_accept,
    exact: true,
  });
  await expect(accept).toBeVisible();
  await expect(page.getByText(fr.project_ownership_equal_rights)).toBeVisible();
  expect(decisions).toEqual([]);
  await page
    .getByRole("banner")
    .getByRole("link", { name: fr.org_mine, exact: true })
    .click();
  await expect(page).toHaveURL(list);
  await expect(open).toBeFocused();
  await page.goForward();
  await expect(accept).toBeVisible();
  await accept.click();
  await expect(page.getByText(fr.project_ownership_accepted)).toBeFocused();
  expect(decisions).toEqual([
    { decision: "accept", invitationSlugId: invitation.invitationSlugId },
  ]);
  expect(confirmedReads).toBe(1);
  await expect(
    page.getByRole("link", { name: fr.project_ownership_open_project }),
  ).toHaveAttribute("href", `/fr/manage/project/${projectManagementSlugId}`);
  await page.goto(legacyPath);
  await expect(page.getByText(fr.project_ownership_accepted)).toBeVisible();
  await expect(page).toHaveURL(legacyPath);
  expect(reviews).toContainEqual({ invitationSlugId: legacyId });
  await expect(accept).toHaveCount(0);
  expect(decisions).toHaveLength(1);
});

test("opening and cancelling sign-in preserves a legacy ownership address without a decision", async ({
  page,
}) => {
  await mockSession({ page, session: { kind: "visitor" } });
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({ json: { mode: "disabled" } }),
  );
  const requests: string[] = [];
  await page.route(`${ownership}/**`, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto(legacyPath);
  const opener = page
    .getByRole("region", { name: fr.auth_login_required })
    .getByRole("button", { name: fr.app_account_login });
  await opener.press("Enter");
  const dialog = page.getByRole("dialog", { name: fr.app_account_login });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page).toHaveURL(legacyPath);
  await expect(
    page.getByRole("banner").getByRole("link", { name: fr.org_mine }),
  ).toHaveAttribute("href", list);
  await expect(page.getByText(invitation.projectTitle)).toHaveCount(0);
  expect(requests).toEqual([]);
});
