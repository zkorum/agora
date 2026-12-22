import { expect, test } from "@playwright/test";

import { organizationInvitationEmailCheckRequest } from "../../shared/src/types/organization-roster.js";
import messages from "../messages/en.json" with { type: "json" };
import fr from "../messages/fr.json" with { type: "json" };
import { provisionExistingDevice } from "./scenarios/existing-device.js";
import {
  completeEmailLogin,
  expectBearerToken,
  mockEmptyProjectList,
  mockReturningLogin,
  provisionSignedInDevice,
  signedInSession,
} from "./scenarios/workspace-session.js";

const organizationSlugId = "test-organization-slug";
const membersPath = `/organizations/${organizationSlugId}/members`;

test.beforeEach(async ({ page }) => {
  await mockEmptyProjectList(page);
  await page.route("**/api/v1/organization/memberships/status", (route) =>
    route.fulfill({ json: { status: "unavailable" } }),
  );
});

test("login resumes a localized roster bookmark without exposing private data before authorization", async ({
  page,
}) => {
  await mockReturningLogin(page);
  let privateReads = 0;
  const rosterReply = Promise.withResolvers<undefined>();
  const memberEmail = "shared@example.org";
  await page.route("**/api/v1/organization/members/get", async (route) => {
    privateReads++;
    await rosterReply.promise;
    await route.fulfill({
      json: {
        organizationSlugId,
        name: "Town council",
        viewerRole: "manager",
        members: [
          {
            username: "alex",
            role: "manager",
            isViewer: true,
            email: memberEmail,
          },
        ],
      },
    });
  });
  await page.route("**/api/v1/auth/phone/policy", (route) =>
    route.fulfill({ json: { mode: "disabled" } }),
  );

  try {
    const bookmark = `/fr${membersPath}`;
    const document = await page.goto(bookmark);
    expect(await document?.text()).not.toContain(memberEmail);
    const gate = page.getByRole("region", { name: fr.auth_login_required });
    await expect(gate).toBeVisible();
    expect(privateReads).toBe(0);
    await gate.getByRole("button", { name: fr.app_account_login }).click();
    await completeEmailLogin({ page, labels: fr });
    await expect.poll(() => privateReads).toBe(1);
    await expect(page).toHaveURL(bookmark);
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: fr.org_members }),
    ).toBeVisible();
    await expect(main.getByRole("status")).toHaveText(
      fr.project_create_options_loading,
    );
    await expect(main.getByText(memberEmail)).toHaveCount(0);
    rosterReply.resolve(undefined);
    await expect(main.getByText(memberEmail)).toBeVisible();
    await expect(page).toHaveURL(bookmark);
  } finally {
    rosterReply.resolve(undefined);
  }
});

test("existing membership opens the roster, recovers on reconnect, and clears cached rows on denial", async ({
  context,
  page,
}) => {
  await mockReturningLogin(page);
  const organization = {
    organizationSlugId,
    name: "Town council",
    role: "manager",
  };
  await page.route("**/api/v1/organization/memberships/list", async (route) => {
    expectBearerToken(route.request());
    await route.fulfill({ json: { organizations: [organization] } });
  });
  let responseStatus = 200;
  let rosterReads = 0;
  await page.route("**/api/v1/organization/members/get", async (route) => {
    expectBearerToken(route.request());
    expect(route.request().postDataJSON()).toEqual({ organizationSlugId });
    rosterReads++;
    await route.fulfill({
      status: responseStatus,
      json:
        responseStatus === 200
          ? {
              organizationSlugId,
              name: organization.name,
              viewerRole: "manager",
              members: [
                { username: "alex", role: "manager", isViewer: true },
                {
                  username: "robin",
                  role: "manager",
                  isViewer: false,
                  email: "shared@example.org",
                },
              ],
            }
          : {},
    });
  });

  await page.goto("/manage");
  const sidebar = page.getByRole("complementary");
  await sidebar
    .getByRole("button", { name: messages.app_account_login })
    .click();
  await completeEmailLogin({ page, labels: messages });
  await sidebar
    .getByRole("button", { name: messages.app_account_menu })
    .click();
  await page
    .getByRole("menuitem", { name: messages.app_account_organizations })
    .click();
  await expect(page).toHaveURL("/organizations");
  await page.getByRole("link", { name: "Open Town council" }).click();
  expect(rosterReads).toBe(0);
  await page
    .getByRole("link", { name: messages.org_members, exact: true })
    .click();
  await expect(page).toHaveURL(membersPath);
  const memberEmail = page.getByText("shared@example.org");
  await expect(memberEmail).toBeVisible();
  await expect(page.getByText("@alex")).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.org_invite }),
  ).toHaveCount(0);

  await page.goBack();
  await expect(
    page.getByRole("link", { name: messages.org_members }),
  ).toBeVisible();
  responseStatus = 503;
  await page.goForward();
  await expect(page).toHaveURL(membersPath);
  await expect(memberEmail).toBeVisible();
  const retry = page.getByRole("button", {
    name: messages.auth_retry,
    exact: true,
  });
  await expect(retry).toBeVisible();
  await expect(memberEmail).toBeVisible();

  await context.setOffline(true);
  responseStatus = 200;
  await context.setOffline(false);
  await expect(retry).toHaveCount(0);
  await expect(memberEmail).toBeVisible();

  await page.goBack();
  await expect(
    page.getByRole("link", { name: messages.org_members }),
  ).toBeVisible();
  responseStatus = 503;
  await page.goForward();
  await expect(retry).toBeVisible();

  responseStatus = 403;
  await page.route("**/api/v1/organization/memberships/status", (route) =>
    route.fulfill({ json: { status: "membership_ended" } }),
  );
  await retry.click();
  await expect(memberEmail).toHaveCount(0);
  await expect(page.getByText(messages.org_membership_ended)).toBeVisible();
  await page.route("**/api/v1/organization/memberships/list", (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await page.goBack();
  await expect(page).toHaveURL(`/organizations/${organizationSlugId}`);
  await expect(retry).toBeVisible();
  await expect(page.getByText(messages.org_unavailable)).toHaveCount(0);
  await expect(page.getByText(messages.org_membership_ended)).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: messages.org_members }),
  ).toHaveCount(0);
  await page.goForward();
  await page.reload();
  await expect(page.getByText(messages.org_membership_ended)).toBeVisible();
  await expect(memberEmail).toHaveCount(0);
});

test("admin checks both interrupted writes without replay and reloads the saved results", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const memberSlugId = "test-membership-id-002";
  const invitedEmail = "invitee@example.org";
  const disposableEmail = "disposable@example.org";
  const lateEmail = "late@example.org";
  const lateCheck = Promise.withResolvers<undefined>();
  let invitationCreated = false;
  let memberRole = "manager";
  let inviteWrites = 0;
  let roleWrites = 0;
  await page.route("**/api/v1/organization/members/get", (route) =>
    route.fulfill({
      json: {
        organizationSlugId,
        name: "Town council",
        viewerRole: "admin",
        members: [
          {
            username: "alex",
            role: "admin",
            isViewer: true,
            edit: {
              organizationMembershipSlugId: "test-membership-id-001",
              canChangeRole: false,
            },
          },
          {
            username: "robin",
            role: memberRole,
            isViewer: false,
            edit: {
              organizationMembershipSlugId: memberSlugId,
              canChangeRole: true,
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/organization/invitations/pending", (route) =>
    route.fulfill({
      json: {
        invitations: invitationCreated
          ? [
              {
                invitationSlugId: "test-invitation-id-001",
                email: invitedEmail,
                role: "manager",
                expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
              },
            ]
          : [],
      },
    }),
  );
  await page.route(
    "**/api/v1/organization/invitations/check-email",
    async (route) => {
      expectBearerToken(route.request());
      const { email } = organizationInvitationEmailCheckRequest.parse(
        route.request().postDataJSON(),
      );
      if (email === lateEmail) await lateCheck.promise;
      await route.fulfill({
        json: {
          status: email === invitedEmail ? "allowed" : "disposable",
        },
      });
    },
  );
  await page.route(
    "**/api/v1/organization/invitations/create",
    async (route) => {
      expectBearerToken(route.request());
      expect(route.request().postDataJSON()).toEqual({
        organizationSlugId,
        email: invitedEmail,
        role: "manager",
      });
      inviteWrites++;
      await route.abort("connectionreset");
    },
  );
  await page.route(
    "**/api/v1/organization/members/change-role",
    async (route) => {
      expectBearerToken(route.request());
      expect(route.request().postDataJSON()).toEqual({
        organizationSlugId,
        organizationMembershipSlugId: memberSlugId,
        expectedRole: "manager",
        role: "moderator",
      });
      roleWrites++;
      memberRole = "moderator";
      await route.abort("connectionreset");
    },
  );

  await page.goto(membersPath);
  await expect(
    page.getByText(messages.org_last_admin, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Role for @alex")).toHaveCount(0);
  const emailField = page.getByRole("textbox", { name: messages.org_email });
  await emailField.fill("incomplete");
  await expect(page.getByText(messages.org_invite_email_invalid)).toBeVisible();
  await emailField.fill(disposableEmail);
  await emailField.press("Tab");
  await expect(page.getByText(messages.auth_disposable)).toBeVisible();
  const staleRequest = page.waitForRequest(
    (request) =>
      request.url().endsWith("/organization/invitations/check-email") &&
      organizationInvitationEmailCheckRequest.parse(request.postDataJSON())
        .email === lateEmail,
  );
  await emailField.fill(lateEmail);
  await emailField.press("Tab");
  await staleRequest;
  await emailField.fill(invitedEmail);
  lateCheck.resolve(undefined);
  await expect(page.getByText(messages.auth_disposable)).toHaveCount(0);
  await page
    .getByRole("button", { name: messages.org_invite, exact: true })
    .click();
  const pending = page.getByRole("list", { name: messages.org_pending });
  const checkAgain = page.getByRole("button", {
    name: messages.org_check_again,
  });
  await expect(checkAgain).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: messages.org_email }),
  ).toHaveValue(invitedEmail);
  invitationCreated = true;
  await checkAgain.click();
  await expect(pending.getByText(invitedEmail)).toBeVisible();

  const role = page.getByLabel("Role for @robin");
  const chooseRole = async () => {
    await role.click();
    await page.getByRole("option", { name: messages.org_moderator }).click();
  };
  await chooseRole();
  const confirmation = page.getByRole("dialog");
  await expect(confirmation).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await expect(role).toBeFocused();
  expect(roleWrites).toBe(0);
  await chooseRole();
  await confirmation
    .getByRole("button", {
      name: messages.org_change_role,
    })
    .click();
  await expect(role).toHaveText(messages.org_moderator);

  await page.reload();
  await expect(pending.getByText(invitedEmail)).toHaveCount(1);
  await expect(role).toHaveText(messages.org_moderator);
  await expect(
    page
      .getByRole("list", { name: messages.org_members })
      .getByText(invitedEmail),
  ).toHaveCount(0);
  // Losing access on blur must clear the previously visible pending address
  // even if the admin never presses Invite again.
  await page.route("**/api/v1/organization/invitations/check-email", (route) =>
    route.fulfill({ status: 403, json: {} }),
  );
  await page.route("**/api/v1/organization/members/get", (route) =>
    route.fulfill({ status: 403, json: {} }),
  );
  await emailField.fill("another@example.org");
  await emailField.press("Tab");
  await expect(page.getByText(messages.org_unavailable)).toBeVisible();
  await expect(page.getByText(invitedEmail)).toHaveCount(0);
  expect(inviteWrites).toBe(1);
  expect(roleWrites).toBe(1);
});

test("lost removal and revocation replies never target a rejoined member or a replacement invitation", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const original = "test-membership-id-002";
  const invitationSlugId = "test-invitation-id-001";
  const email = "invitee@example.org";
  let removals = 0;
  let revocations = 0;
  let canCheck = false;
  await page.route("**/organization/members/get", (route) =>
    route.fulfill({
      json: {
        organizationSlugId,
        name: "Town council",
        viewerRole: "admin",
        members: [
          {
            username: "alex",
            role: "admin",
            isViewer: true,
            edit: {
              organizationMembershipSlugId: "test-membership-id-001",
              canChangeRole: false,
            },
          },
          {
            username: "robin",
            role: "manager",
            isViewer: false,
            edit: {
              organizationMembershipSlugId: removals
                ? "test-membership-id-003"
                : original,
              canChangeRole: true,
            },
          },
        ],
      },
    }),
  );
  await page.route("**/organization/invitations/pending", (route) =>
    route.fulfill({
      json: {
        invitations: [
          {
            invitationSlugId: revocations
              ? "test-invitation-id-002"
              : invitationSlugId,
            email,
            role: "manager",
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          },
        ],
      },
    }),
  );
  await page.route("**/organization/members/remove", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      organizationSlugId,
      organizationMembershipSlugId: original,
      expectedRole: "manager",
    });
    removals++;
    await route.abort("connectionreset");
  });
  await page.route("**/organization/invitations/revoke", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      organizationSlugId,
      invitationSlugId,
    });
    revocations++;
    await route.abort("connectionreset");
  });
  await page.route("**/organization/invitations/status", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      organizationSlugId,
      invitationSlugId,
    });
    if (!canCheck) await route.fulfill({ status: 503, json: {} });
    else await route.fulfill({ json: { status: "accepted" } });
  });
  await page.goto(membersPath);
  const dialog = page.getByRole("dialog");
  const remove = page.getByRole("button", { name: "Remove @robin" });
  await remove.click();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  expect(removals).toBe(0);
  await remove.click();
  await dialog.getByRole("button", { name: messages.org_remove }).click();
  await expect(page.getByText(messages.org_member_removed)).toBeVisible();
  await expect(remove).toBeVisible();
  const pending = page.getByRole("list", { name: messages.org_pending });
  await pending.getByRole("button", { name: messages.org_revoke }).click();
  await dialog.getByRole("button", { name: messages.org_revoke }).click();
  await expect(page.getByText(messages.org_write_uncertain)).toBeVisible();
  canCheck = true;
  await page.getByRole("button", { name: messages.org_check_again }).click();
  await expect(page.getByText(messages.org_already_accepted)).toBeVisible();
  await expect(pending.getByText(email)).toBeVisible();
  expect(removals).toBe(1);
  expect(revocations).toBe(1);
});

test("a demotion confirmed while checking an interrupted exit clears private invitations", async ({
  page,
}) => {
  await provisionSignedInDevice(page);
  const name = "Town council";
  const email = "pending@example.org";
  let attempts = 0;
  await page.route("**/organization/members/get", (route) =>
    route.fulfill({
      json: {
        organizationSlugId,
        name,
        viewerRole: attempts ? "manager" : "admin",
        members: ["alex", "robin"].map((username, index) => ({
          username,
          isViewer: index === 0,
          role: attempts && index === 0 ? "manager" : "admin",
          edit: attempts
            ? undefined
            : {
                organizationMembershipSlugId: `test-membership-id-00${String(index)}`,
                canChangeRole: true,
              },
        })),
      },
    }),
  );
  await page.route("**/organization/invitations/pending", (route) =>
    route.fulfill({
      json: {
        invitations: [
          {
            invitationSlugId: "test-invitation-id-001",
            email,
            role: "manager",
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          },
        ],
      },
    }),
  );
  await page.route("**/organization/members/remove", async (route) => {
    attempts++;
    await route.abort("connectionreset");
  });
  await page.route("**/organization/memberships/list", (route) =>
    route.fulfill({
      json: { organizations: [{ organizationSlugId, name, role: "manager" }] },
    }),
  );
  await page.goto(membersPath);
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole("button", { name: messages.org_leave }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: messages.org_leave })
    .click();
  await expect(page.getByText(email)).toHaveCount(0);
  await expect(
    page.getByText(messages.org_manager, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: messages.org_leave }),
  ).toHaveCount(0);
  expect(attempts).toBe(1);
});

test("switching accounts discards a cached roster before the next account's reply", async ({
  context,
  page,
}) => {
  await provisionExistingDevice(page);
  let sessionUser = signedInSession.userId;
  const secondUser = "527927e2-f493-45b0-a6f6-6fbbd242f986";
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { kind: "signed-in", userId: sessionUser } }),
  );
  const memberEmail = "first-account@example.org";
  const releaseReply = Promise.withResolvers<undefined>();
  let needsSessionRecheck = false;
  let nextAccountRead = false;
  await page.route("**/api/v1/organization/members/get", async (route) => {
    if (needsSessionRecheck) {
      needsSessionRecheck = false;
      await route.fulfill({ status: 401, json: {} });
      return;
    }
    if (sessionUser === secondUser) {
      nextAccountRead = true;
      await releaseReply.promise;
      await route.fulfill({ status: 403, json: {} });
      return;
    }
    await route.fulfill({
      json: {
        organizationSlugId,
        name: "Town council",
        viewerRole: "admin",
        members: [
          {
            username: "alex",
            role: "admin",
            isViewer: true,
            email: memberEmail,
          },
        ],
      },
    });
  });
  try {
    await page.goto(membersPath);
    await expect(page.getByText(memberEmail)).toBeVisible();
    await context.setOffline(true);
    sessionUser = secondUser;
    needsSessionRecheck = true;
    await context.setOffline(false);
    await expect.poll(() => nextAccountRead).toBe(true);
    await expect(page.getByText(memberEmail)).toHaveCount(0);
    releaseReply.resolve(undefined);
    await expect(page.getByText(messages.org_unavailable)).toBeVisible();
    await expect(page).toHaveURL(membersPath);
  } finally {
    releaseReply.resolve(undefined);
  }
});
