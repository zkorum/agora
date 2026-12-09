import { expect, test, vi } from "vitest";

import { createOrganizationWorkspace } from "./organization-workspace.svelte.js";

test("retry preserves the original offer; a different role requires revocation", ({
  onTestFinished,
}) => {
  const workspace = createOrganizationWorkspace();
  onTestFinished(() => {
    workspace.dispose();
  });
  const organizationSlug = "civic-tomorrow";
  const [original] = workspace.pendingInvitations(organizationSlug);
  const { id, createdAt, expiresAt, role } = original;
  const request = {
    organizationSlug,
    email: ` ${original.email.toUpperCase()} `,
  };
  expect(workspace.invite({ ...request, role })).toBe("pending");
  expect(workspace.invite({ ...request, role: "admin" })).toBe("role-conflict");
  expect(workspace.pendingInvitations(organizationSlug)).toMatchObject([
    { id, createdAt, expiresAt, role },
  ]);
  workspace.revoke(id);
  expect(workspace.invite({ ...request, role: "admin" })).toBe("pending");
  const [replacement] = workspace.pendingInvitations(organizationSlug);
  expect(replacement.role).toBe("admin");
  expect(replacement.id).not.toBe(id);
});

test("the preview offer is stable across tabs, and a declined invitation cannot be replayed", ({
  onTestFinished,
}) => {
  const recipient = createOrganizationWorkspace();
  const newTab = createOrganizationWorkspace();
  onTestFinished(() => {
    recipient.dispose();
    newTab.dispose();
  });
  const [offer] = recipient.incomingInvitations;
  expect(newTab.incomingInvitations[0].id).toBe(offer.id);
  recipient.respond({ id: offer.id, accept: false });
  recipient.respond({ id: offer.id, accept: true });
  expect(
    recipient.organizations.some(
      (org) => org.organizationSlug === offer.organizationSlug,
    ),
  ).toBe(false);
  expect(recipient.getInvitationReview(offer.id)).toBeUndefined();
  expect(recipient.invitationNotifications).toHaveLength(0);
});

test("acceptance shares the offered address only on that membership and retires its notice", ({
  onTestFinished,
}) => {
  const workspace = createOrganizationWorkspace();
  onTestFinished(() => {
    workspace.dispose();
  });
  const [offer] = workspace.incomingInvitations;
  expect(workspace.invitationNotifications[0]).not.toHaveProperty("email");
  expect(workspace.respond({ id: offer.id, accept: true })).toBe(true);
  expect(workspace.incomingInvitations).toHaveLength(0);
  expect(workspace.invitationNotifications).toHaveLength(0);
  expect(workspace.getInvitationReview(offer.id)).toEqual({
    status: "accepted",
    organizationSlug: "valley-trails",
    organizationName: "Valley Trails Association",
  });
  const rosterEntry = (slug: string) =>
    workspace.organizations
      .find((org) => org.organizationSlug === slug)
      ?.members.find((member) => member.userId === workspace.userId);
  expect(rosterEntry("valley-trails")).toMatchObject({
    role: "manager",
    email: offer.email,
  });
  expect(rosterEntry("harbour-energy")?.role).toBe("moderator");
  expect(rosterEntry("harbour-energy")?.email).toBeUndefined();
  expect(workspace.publicProfile("valley-trails")).not.toHaveProperty(
    "members",
  );
});

test("the preference falls back to the earliest eligible owner when a membership loses project creation", ({
  onTestFinished,
}) => {
  const workspace = createOrganizationWorkspace();
  onTestFinished(() => {
    workspace.dispose();
  });
  const civic = workspace.organizations.find(
    (org) => org.organizationSlug === "civic-tomorrow",
  );
  if (!civic) throw new Error("Missing Civic fixture");
  const self = civic.members.find(
    (member) => member.userId === workspace.userId,
  );
  const alex = civic.members.find((member) => member.username === "alex");
  if (!self || !alex) throw new Error("Missing Civic members");
  workspace.setPreference(civic.organizationSlug);
  workspace.changeRole({ org: civic, member: self, role: "moderator" });
  expect(workspace.preferredOrganizationSlug).toBe(civic.organizationSlug);
  expect(self.role).toBe("admin"); // Cannot demote the last admin.
  workspace.changeRole({ org: civic, member: alex, role: "admin" });
  workspace.changeRole({ org: civic, member: self, role: "moderator" });
  expect(workspace.preferredOrganizationSlug).toBeUndefined();
  expect(workspace.projectCreationOptions.defaultOwnerOrganizationSlug).toBe(
    "riverside-trust",
  );
  expect(workspace.pendingInvitations(civic.organizationSlug)).toHaveLength(0);
  expect(workspace.canEditProfile(civic)).toBe(false);
  expect(workspace.canManageMembers(civic)).toBe(false);
});

test("a suspended preview cannot accept an expired offer before its timer runs", () => {
  vi.useFakeTimers();
  try {
    const workspace = createOrganizationWorkspace();
    const [offer] = workspace.incomingInvitations;
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    workspace.respond({ id: offer.id, accept: true });
    expect(workspace.incomingInvitations).toHaveLength(0);
    expect(
      workspace.organizations.some(
        (org) => org.organizationSlug === offer.organizationSlug,
      ),
    ).toBe(false);
    workspace.dispose();
  } finally {
    vi.useRealTimers();
  }
});
