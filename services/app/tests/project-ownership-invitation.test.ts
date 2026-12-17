import { expect, test } from "@playwright/test";
import { z } from "zod";

import type {
  PostApiV1ProjectManagementOwnershipIncomingResponse,
  PostApiV1ProjectManagementOwnershipReviewResponse,
} from "#lib/api/generated/types.gen.js";

import fr from "../messages/fr.json" with { type: "json" };
import {
  completeEmailLogin,
  expectBearerToken,
  mockEmptyProjectList,
  mockReturningLogin,
  mockSession,
  provisionSignedInDevice,
} from "./scenarios/workspace-session.js";

const ownership = "**/api/v1/project/management/ownership";
const emailInvitation = {
  invitationSlugId: "ownerInviteFixture000A",
  projectTitle: "River Access Project",
  sender: {
    organizationSlugId: "senderOrganization000A",
    name: "River Council",
    organizationHandle: "river_council",
  },
  createdAt: "2026-10-01T10:00:00.000Z",
  expiresAt: "2099-01-01T10:00:00.000Z",
} satisfies PostApiV1ProjectManagementOwnershipIncomingResponse[number];
const invitation = {
  ...emailInvitation,
  recipient: {
    organizationSlugId: "targetOrganization000A",
    name: "Access Association",
    organizationHandle: "access_association",
  },
} satisfies PostApiV1ProjectManagementOwnershipIncomingResponse[number];
const projectSlugId = "ownerPr";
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
        projectSlugId,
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
  await expect(page.getByText("@access_association")).toBeVisible();
  await expect(page.getByRole("main").getByRole("combobox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: fr.org_create })).toHaveCount(
    0,
  );
  await expect(page.getByText(fr.project_ownership_equal_rights)).toBeVisible();
  await expect(
    page.getByText(fr.project_ownership_no_side_effects),
  ).toBeVisible();
  expect(decisions).toEqual([]);
  await page
    .getByRole("banner")
    .getByRole("link", { name: fr.org_invitations_tab, exact: true })
    .click();
  await expect(page).toHaveURL(list);
  await expect(open).toBeFocused();
  await page.goForward();
  await expect(accept).toBeVisible();
  await accept.press("Enter");
  const openProject = page.getByRole("link", {
    name: fr.project_ownership_open_project,
  });
  await expect(openProject).toBeFocused();
  await expect(openProject).toHaveAccessibleDescription(
    fr.project_ownership_accepted,
  );
  expect(decisions).toEqual([
    { decision: "accept", invitationSlugId: invitation.invitationSlugId },
  ]);
  expect(confirmedReads).toBe(1);
  await expect(openProject).toHaveAttribute(
    "href",
    `/fr/manage/project/${projectSlugId}`,
  );
  await page.goto(legacyPath);
  await expect(page.getByText(fr.project_ownership_accepted)).toBeVisible();
  await expect(page).toHaveURL(legacyPath);
  expect(reviews).toContainEqual({ invitationSlugId: legacyId });
  await expect(accept).toHaveCount(0);
  expect(decisions).toHaveLength(1);
});

test("an invitee with no memberships can create an organization without accepting or selecting it", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  await mockEmptyProjectList(page);
  const creations: string[] = [];
  const decisions: unknown[] = [];
  let receiptAvailable = false;
  let receiptTarget: string | undefined;
  const organization = {
    name: "Association des rives",
    organizationHandle: "association-des-rives",
  };
  await page.route("**/api/v1/organization/handle/suggest", (route) =>
    route.fulfill({
      json: { organizationHandle: organization.organizationHandle },
    }),
  );
  await page.route("**/api/v1/organization/invitations/received", (route) =>
    route.fulfill({ json: { invitations: [] } }),
  );
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({
      json: {
        organizations: creations.map((organizationSlugId) => ({
          ...organization,
          organizationSlugId,
          role: "admin",
        })),
      },
    }),
  );
  await page.route("**/api/v1/organization/management/create", (route) => {
    expectBearerToken(route.request());
    const { organizationSlugId } = z
      .object({
        organizationSlugId: z.string(),
        displayName: z.literal(organization.name),
        organizationHandle: z.literal(organization.organizationHandle),
      })
      .parse(route.request().postDataJSON());
    creations.push(organizationSlugId);
    return route.abort("connectionreset");
  });
  await page.route(`${ownership}/incoming`, (route) =>
    route.fulfill({ json: decisions.length ? [] : [emailInvitation] }),
  );
  await page.route(`${ownership}/review`, (route) => {
    expectBearerToken(route.request());
    if (decisions.length && !receiptAvailable)
      return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: decisions.length
        ? {
            status: "accepted",
            invitationSlugId: invitation.invitationSlugId,
            projectSlugId,
            targetSlugId: receiptTarget,
          }
        : ({
            ...emailInvitation,
            status: "pending",
            organizations: creations.map((organizationSlugId) => ({
              ...organization,
              organizationSlugId,
              alreadyOwner: false,
            })),
          } satisfies PostApiV1ProjectManagementOwnershipReviewResponse),
    });
  });
  await page.route(`${ownership}/decide`, (route) => {
    expectBearerToken(route.request());
    decisions.push(route.request().postDataJSON());
    return route.abort("connectionreset");
  });

  await page.goto("/fr/organizations");
  const main = page.getByRole("main");
  const create = main.getByRole("button", { name: fr.org_create, exact: true });
  await expect(main.getByText(fr.org_no_memberships)).toBeVisible();
  await expect(create).toBeVisible();
  await main.getByRole("tab", { name: fr.org_invitations_tab }).click();
  await expect(main.getByText("@river_council")).toBeVisible();
  await expect(main.getByText(fr.project_ownership_choose_owner)).toBeVisible();
  await main.getByRole("link", { name: fr.project_ownership_review }).click();
  const accept = main.getByRole("button", {
    name: fr.project_ownership_accept,
  });
  await expect(accept).toBeDisabled();
  await expect(
    main.getByRole("button", { name: fr.project_ownership_decline }),
  ).toBeEnabled();
  await create.press("Enter");
  const dialog = page.getByRole("dialog", { name: fr.org_create });
  await expect(
    dialog.getByRole("textbox", { name: fr.org_name }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await create.click();
  await dialog
    .getByRole("textbox", { name: fr.org_name })
    .fill(organization.name);
  await dialog
    .getByRole("button", { name: fr.org_create, exact: true })
    .click();
  const picker = main.getByRole("combobox", {
    name: fr.project_ownership_target_organization,
  });
  await expect(picker).toBeFocused();
  await expect(page).toHaveURL(slugPath);
  await expect(picker).toContainText(fr.project_create_choose_organization);
  await expect(accept).toBeDisabled();
  await picker.click();
  await page
    .getByRole("option", { name: `@${organization.organizationHandle}` })
    .click();
  await expect(accept).toBeEnabled();
  expect(creations).toHaveLength(1);
  expect(decisions).toEqual([]);
  await accept.click();
  await expect(main.getByText(fr.project_ownership_unconfirmed)).toBeVisible();
  await expect(accept).toBeDisabled();
  await expect(picker).toBeDisabled();
  const check = main.getByRole("button", {
    name: fr.project_create_check_again,
  });
  const openProject = main.getByRole("link", {
    name: fr.project_ownership_open_project,
  });
  receiptAvailable = true;
  // The first receipt omits the target; another names a different organization.
  // Neither can stand in for the submitted choice, even after the picker is gone.
  for (const target of [undefined, invitation.recipient.organizationSlugId]) {
    receiptTarget = target;
    const read = page.waitForResponse(`${ownership}/review`);
    await check.press("Enter");
    await read;
    await expect(picker).toHaveCount(0);
    await expect(check).toBeEnabled();
    await expect(
      main.getByText(fr.project_ownership_unconfirmed),
    ).toBeVisible();
    await expect(main.getByText(fr.project_ownership_accepted)).toHaveCount(0);
    await expect(openProject).toHaveCount(0);
  }
  receiptTarget = creations[0];
  await check.press("Enter");
  await expect(main.getByText(fr.project_ownership_accepted)).toBeVisible();
  await expect(openProject).toBeFocused();
  expect(decisions).toEqual([
    {
      decision: "accept",
      invitationSlugId: invitation.invitationSlugId,
      targetSlugId: creations[0],
    },
  ]);
  await expect(openProject).toHaveAttribute(
    "href",
    `/fr/manage/project/${projectSlugId}`,
  );
});

test("a denied email choice hides private details even if the fresh review fails", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const decisions: unknown[] = [];
  await page.route(`${ownership}/review`, (route) =>
    decisions.length
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: {
            ...emailInvitation,
            status: "pending",
            organizations: [{ ...invitation.recipient, alreadyOwner: false }],
          } satisfies PostApiV1ProjectManagementOwnershipReviewResponse,
        }),
  );
  await page.route(`${ownership}/decide`, (route) => {
    decisions.push(route.request().postDataJSON());
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto(slugPath);
  const main = page.getByRole("main");
  await main
    .getByRole("combobox", {
      name: fr.project_ownership_target_organization,
    })
    .click();
  await page.getByRole("option", { name: "@access_association" }).click();
  await main.getByRole("button", { name: fr.project_ownership_accept }).click();
  await expect(main.getByRole("button", { name: fr.auth_retry })).toBeVisible();
  await expect(main.getByText(emailInvitation.projectTitle)).toHaveCount(0);
  await expect(main.getByText("@access_association")).toHaveCount(0);
  await expect(main.getByText(fr.project_ownership_accepted)).toHaveCount(0);
  expect(decisions).toHaveLength(1);
});

test("the searchable picker prevents choosing an owner and a decline never sends the selection", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const decisions: unknown[] = [];
  const organizations = [
    { ...invitation.sender, alreadyOwner: true },
    { ...invitation.recipient, alreadyOwner: false },
    ...Array.from({ length: 6 }, (_, index) => ({
      organizationSlugId: String(index).padStart(22, "a"),
      name: `District ${String(index)}`,
      alreadyOwner: false,
    })),
  ];
  await page.route(`${ownership}/review`, (route) =>
    route.fulfill({
      json: decisions.length
        ? { status: "declined", invitationSlugId: invitation.invitationSlugId }
        : { ...emailInvitation, status: "pending", organizations },
    }),
  );
  await page.route(`${ownership}/decide`, (route) => {
    decisions.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: "declined" } });
  });
  await page.goto(slugPath);
  const picker = page.getByRole("combobox", {
    name: fr.project_ownership_target_organization,
  });
  const accept = page.getByRole("button", {
    name: fr.project_ownership_accept,
  });
  await picker.fill("@RIVER");
  const match = page.getByRole("option");
  await expect(match).toHaveCount(1);
  await expect(match).toBeDisabled();
  await expect(match).toContainText(fr.project_ownership_already_owner);
  await expect(accept).toBeDisabled();
  await picker.fill("association");
  await expect(match).toContainText("@access_association");
  await match.click();
  await expect(accept).toBeEnabled();
  await page
    .getByRole("button", { name: fr.project_ownership_decline })
    .click();
  await expect(page.getByText(fr.project_ownership_declined)).toBeFocused();
  expect(decisions).toEqual([
    { decision: "decline", invitationSlugId: invitation.invitationSlugId },
  ]);
});

test("signing in at an email invitation returns to the exact address and leaves the sole organization unselected", async ({
  page,
}) => {
  await mockReturningLogin(page);
  await mockEmptyProjectList(page);
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({ json: { mode: "disabled" } }),
  );
  const reads: unknown[] = [];
  const decisions: unknown[] = [];
  await page.route(`${ownership}/review`, (route) => {
    expectBearerToken(route.request());
    reads.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        ...emailInvitation,
        status: "pending",
        organizations: [{ ...invitation.recipient, alreadyOwner: false }],
      } satisfies PostApiV1ProjectManagementOwnershipReviewResponse,
    });
  });
  await page.route(`${ownership}/decide`, (route) => {
    decisions.push(route.request().postDataJSON());
    return route.abort();
  });
  const address = `${slugPath}?source=email#review`;
  await page.goto(address);
  await expect(page.getByText(fr.project_ownership_login_hint)).toBeVisible();
  await page
    .getByRole("region", { name: fr.auth_login_required })
    .getByRole("button", { name: fr.app_account_login })
    .click();
  expect(reads).toEqual([]);
  await completeEmailLogin({ page, labels: fr });
  await expect(
    page.getByRole("combobox", {
      name: fr.project_ownership_target_organization,
    }),
  ).toContainText(fr.project_create_choose_organization);
  await expect(page).toHaveURL(address);
  await expect(
    page.getByRole("button", { name: fr.project_ownership_accept }),
  ).toBeDisabled();
  expect(reads).toContainEqual({
    invitationSlugId: invitation.invitationSlugId,
  });
  expect(decisions).toEqual([]);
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
    page
      .getByRole("banner")
      .getByRole("link", { name: fr.org_invitations_tab }),
  ).toHaveAttribute("href", list);
  await expect(page.getByText(invitation.projectTitle)).toHaveCount(0);
  expect(requests).toEqual([]);
});
