import { SvelteMap } from "svelte/reactivity";

import { organizationProfileSchema } from "$logic/agora/organization-profile.js";

import {
  type OrganizationCapability,
  type OrganizationRole,
  organizationRoleHasCapability,
  type ProjectCapability,
} from "../../../../../../shared/src/organizationAccess.js";
import {
  normalizeEmail,
  zodEmail,
} from "../../../../../../shared/src/types/zod-email.js";
import type { ExploreOrganization } from "../explore.js";
import { jamie } from "../preview-account.js";
import type { ProjectCreationOptions } from "../projects.js";
import { civic, harbour, riverside, trail } from "./organization-fixtures.js";

interface Member {
  userId: string;
  username: string;
  // Only the address shared through an accepted invitation to this membership.
  email?: string;
  role: OrganizationRole;
}
interface Organization extends Pick<ExploreOrganization, "image" | "tone"> {
  organizationSlug: string;
  name: string;
  description: string;
  listed: boolean;
  autoProvisionedForUserId?: string;
  // Uploaded assets live in memory, never in the persisted project snapshot.
  logo?: File;
  cover?: File;
  members: Member[];
}
type OrganizationView = Readonly<Omit<Organization, "members">> & {
  readonly members: readonly Readonly<Member>[];
};
interface MemberTarget {
  org: OrganizationView;
  member: Readonly<Member>;
}
interface PendingInvitation {
  id: string;
  createdAt: number;
  organizationSlug: string;
  role: OrganizationRole;
  email: string;
  expiresAt: number;
}

function fixtureMember({
  username,
  ...membership
}: Omit<Member, "userId">): Member {
  return {
    userId: `fixture:${username}`,
    username,
    ...membership,
  };
}

// This inbox belongs only to the explicitly selected preview account. A stable
// fixture locator works across tabs but is never itself evidence of identity.
const recipientInvitationId = "4bf263f2-fd00-8380-a21a-cd0bb2da4f44";

export function createOrganizationWorkspace(
  readUsername: () => string = () => jamie.username,
) {
  const userId = jamie.userId;
  const self = ({ role, email }: Pick<Member, "role" | "email">): Member => ({
    userId,
    role,
    email,
    get username() {
      return readUsername();
    },
  });
  // Fixture order is creation order, including the provisioned unlisted owner.
  const organizations = $state<Organization[]>([
    {
      organizationSlug: "personal-organization",
      get name() {
        return readUsername();
      },
      autoProvisionedForUserId: jamie.userId,
      description: "",
      listed: false,
      members: [self({ role: "admin" })],
    },
    {
      organizationSlug: civic.organizationSlug,
      name: civic.name,
      image: civic.image,
      tone: civic.tone,
      description: civic.about,
      listed: true,
      members: [
        self({ role: "admin", email: "jamie@example.org" }),
        fixtureMember({
          username: "alex",
          role: "manager",
          email: "alex@example.org",
        }),
        fixtureMember({ username: "morgan", role: "moderator" }),
      ],
    },
    {
      organizationSlug: riverside.organizationSlug,
      name: riverside.name,
      description: riverside.about,
      listed: true,
      members: [
        self({ role: "manager", email: "jamie@example.org" }),
        fixtureMember({ username: "robin", role: "admin" }),
      ],
    },
    {
      organizationSlug: harbour.organizationSlug,
      name: harbour.name,
      description: harbour.about,
      listed: true,
      members: [
        self({ role: "moderator" }),
        fixtureMember({ username: "blair", role: "admin" }),
      ],
    },
    {
      organizationSlug: trail.organizationSlug,
      name: trail.name,
      description: trail.about,
      listed: true,
      members: [fixtureMember({ username: "casey", role: "admin" })],
    },
  ]);
  const offerLifetime = 7 * 24 * 60 * 60 * 1000;
  const createdAt = Date.now() - 15 * 60_000;
  const expiresAt = createdAt + offerLifetime;
  const invitations = $state<PendingInvitation[]>([
    {
      id: crypto.randomUUID(),
      createdAt,
      organizationSlug: civic.organizationSlug,
      email: "taylor@example.org",
      expiresAt,
      role: "manager",
    },
    {
      id: recipientInvitationId,
      createdAt,
      organizationSlug: trail.organizationSlug,
      email: jamie.email,
      expiresAt,
      role: "manager",
    },
  ]);
  // Only live memberships can reopen an accepted review. The address itself
  // belongs to the membership, not to the receipt or the notification feed.
  const acceptedInvitations = new SvelteMap<string, string>();
  // Keep the inbox current even in an open tab. Actions also check the clock:
  // browsers can suspend a tab past the deadline before delivering its timer.
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  function pruneOffers() {
    clearTimeout(expiryTimer);
    const now = Date.now();
    let next = Infinity;
    for (let i = invitations.length - 1; i >= 0; i--) {
      const offer = invitations[i];
      if (offer.expiresAt <= now) invitations.splice(i, 1);
      else next = Math.min(next, offer.expiresAt);
    }
    if (Number.isFinite(next))
      expiryTimer = setTimeout(pruneOffers, next - now);
  }
  pruneOffers();
  const organizationsBySlug = $derived(
    new SvelteMap(organizations.map((org) => [org.organizationSlug, org])),
  );
  const incomingInvitations = $derived<
    readonly Readonly<PendingInvitation & { organizationName: string }>[]
  >(
    invitations.flatMap((offer) => {
      if (offer.email !== jamie.email) return [];
      const org = organizationsBySlug.get(offer.organizationSlug);
      return org ? [{ ...offer, organizationName: org.name }] : [];
    }),
  );
  let preference = $state<string>();
  const roleFor = (org: OrganizationView) =>
    org.members.find((member) => member.userId === userId)?.role;
  const isPersonalProjectOwner = (org: OrganizationView) =>
    !org.listed && org.autoProvisionedForUserId === userId;
  const memberships = $derived(organizations.filter((org) => roleFor(org)));
  const managementMemberships = $derived(
    memberships.filter((org) => org.listed || !org.autoProvisionedForUserId),
  );
  const eligible = $derived(
    memberships.filter((org) => {
      const role = roleFor(org);
      return (
        org.listed &&
        role &&
        organizationRoleHasCapability({ role, capability: "project_create" })
      );
    }),
  );
  const preferred = $derived(
    eligible.find((org) => org.organizationSlug === preference)
      ?.organizationSlug,
  );
  function managedFor({
    slug,
    capability,
  }: {
    slug: string;
    capability: OrganizationCapability;
  }) {
    const org = managementMemberships.find(
      (org) => org.organizationSlug === slug,
    );
    const role = org && roleFor(org);
    return role && organizationRoleHasCapability({ role, capability })
      ? org
      : undefined;
  }
  const memberAdministration = (slug: string) =>
    managedFor({ slug, capability: "organization_manage_members" });
  const profileAdministration = (slug: string) =>
    managedFor({ slug, capability: "organization_manage_profile" });
  const defaultSlug = $derived(preferred ?? eligible.at(0)?.organizationSlug);
  const projectIdentity = ({ organizationSlug, name }: Organization) => ({
    organizationSlug,
    name,
    initials:
      [civic, riverside, harbour, trail].find(
        (item) =>
          item.organizationSlug === organizationSlug && item.name === name,
      )?.initials ??
      name
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map((part) => Array.from(part)[0])
        .join("")
        .toUpperCase(),
  });
  function soleAdminId(org: OrganizationView) {
    const admins = org.members.filter((member) => member.role === "admin");
    return admins.length === 1 ? admins[0].userId : undefined;
  }
  function editableMember({ org, member }: MemberTarget) {
    const managed = memberAdministration(org.organizationSlug);
    if (managed !== org) return;
    const current = managed.members.find((entry) => entry === member);
    if (
      !current ||
      (current.role === "admin" && soleAdminId(managed) === current.userId)
    )
      return;
    return { org: managed, member: current };
  }
  function hasProjectCapability({
    ownerSlugs,
    capability,
  }: {
    ownerSlugs: readonly string[];
    capability: ProjectCapability;
  }) {
    return ownerSlugs.some((slug) => {
      const org = organizationsBySlug.get(slug);
      const role = org && roleFor(org);
      return role && organizationRoleHasCapability({ role, capability });
    });
  }
  return {
    userId,
    hasProjectCapability,
    deletionBlocker() {
      // The unlisted personal fixture owns only its provisioned project.
      // Pending invitations are not memberships and cannot replace an admin.
      const blocker = memberships.find(
        (org) => !isPersonalProjectOwner(org) && soleAdminId(org) === userId,
      );
      if (blocker)
        return {
          organizationSlug: blocker.organizationSlug,
          name: blocker.name,
        };
    },
    dispose() {
      clearTimeout(expiryTimer);
      // Retire the private scope as well as its timer. A retained callback from
      // the previous account must not reopen an offer or schedule another one.
      invitations.length = 0;
      organizations.length = 0;
      acceptedInvitations.clear();
    },
    get organizations(): readonly OrganizationView[] {
      return managementMemberships;
    },
    get personalProjectOwner() {
      const personal = memberships.find(isPersonalProjectOwner);
      return (
        personal && {
          organizationSlug: personal.organizationSlug,
          username: personal.name,
        }
      );
    },
    get incomingInvitations() {
      return incomingInvitations;
    },
    getInvitationReview(id: string) {
      const offer = incomingInvitations.find((offer) => offer.id === id);
      if (offer) return { status: "pending", ...offer } as const;
      const org = memberships.find(
        (org) => acceptedInvitations.get(org.organizationSlug) === id,
      );
      if (org)
        return {
          status: "accepted",
          organizationSlug: org.organizationSlug,
          organizationName: org.name,
        } as const;
    },
    get invitationNotifications() {
      return incomingInvitations.map(({ id, organizationName, createdAt }) => ({
        id,
        organizationName,
        createdAt,
      }));
    },
    pendingInvitations(
      organizationSlug: string,
    ): readonly Readonly<PendingInvitation>[] {
      return memberAdministration(organizationSlug)
        ? invitations.filter((inv) => inv.organizationSlug === organizationSlug)
        : [];
    },
    roleFor,
    canManageMembers: (org: OrganizationView) =>
      memberAdministration(org.organizationSlug) === org,
    canEditProfile: (org: OrganizationView) =>
      profileAdministration(org.organizationSlug) === org,
    usernameInUse(username: string) {
      return organizations.some((org) =>
        org.members.some(
          (member) => member.userId !== userId && member.username === username,
        ),
      );
    },
    soleAdminId,
    canManageOwners(ownerSlugs: readonly string[]) {
      return hasProjectCapability({
        ownerSlugs,
        capability: "project_manage_owner_organizations",
      });
    },
    get eligibleOrganizations(): readonly Readonly<
      Pick<Organization, "organizationSlug" | "name">
    >[] {
      return eligible.map(({ organizationSlug, name }) => ({
        organizationSlug,
        name,
      }));
    },
    get preferredOrganizationSlug() {
      return preferred;
    },
    get defaultOrganizationSlug() {
      return defaultSlug;
    },
    get projectCreationOptions(): ProjectCreationOptions {
      return {
        defaultOwnerOrganizationSlug: defaultSlug,
        organizations: eligible.map(projectIdentity),
        publicOrganizations: organizations
          .filter((org) => org.listed)
          .map(projectIdentity),
      };
    },
    publicProfile(organizationSlug: string) {
      const org = organizationsBySlug.get(organizationSlug);
      if (!org?.listed) return undefined;
      // The public page never consumes the member roster or invitations.
      return {
        ...projectIdentity(org),
        description: org.description,
        logo: org.logo,
        cover: org.cover,
      };
    },
    setPreference(slug: string | undefined) {
      if (
        slug === undefined ||
        eligible.some((org) => org.organizationSlug === slug)
      )
        preference = slug;
    },
    invite({
      organizationSlug,
      email: input,
      role,
    }: {
      organizationSlug: string;
      email: string;
      role: OrganizationRole;
    }): "pending" | "role-conflict" | "invalid" {
      const email = normalizeEmail(input);
      const org = memberAdministration(organizationSlug);
      pruneOffers();
      if (!org || !zodEmail.safeParse(email).success) return "invalid";
      const existing = invitations.find(
        (offer) =>
          offer.organizationSlug === organizationSlug && offer.email === email,
      );
      if (existing) return existing.role === role ? "pending" : "role-conflict";
      // Check only this private roster's shared addresses, never an account directory.
      if (org.members.some((member) => member.email === email))
        return "invalid";
      const createdAt = Date.now();
      invitations.push({
        id: crypto.randomUUID(),
        createdAt,
        organizationSlug,
        email,
        expiresAt: createdAt + offerLifetime,
        role,
      });
      pruneOffers();
      return "pending";
    },
    revoke(id: string) {
      const index = invitations.findIndex((inv) => inv.id === id);
      if (index < 0) return;
      const inv = invitations[index];
      if (memberAdministration(inv.organizationSlug))
        invitations.splice(index, 1);
    },
    respond({ id, accept }: { id: string; accept: boolean }) {
      pruneOffers();
      const index = invitations.findIndex(
        (inv) => inv.id === id && inv.email === jamie.email,
      );
      if (index < 0) return false;
      const inv = invitations[index];
      const org = organizationsBySlug.get(inv.organizationSlug);
      if (!org || (accept && roleFor(org))) return false;
      if (accept) {
        org.members.push(self({ role: inv.role, email: inv.email }));
        acceptedInvitations.set(org.organizationSlug, id);
      }
      invitations.splice(index, 1);
      return true;
    },
    changeRole({
      org,
      member,
      role,
    }: MemberTarget & { role: OrganizationRole }) {
      const target = editableMember({ org, member });
      if (target) target.member.role = role;
    },
    removeMember(input: MemberTarget) {
      const target = editableMember(input);
      if (!target) return;
      const { org, member } = target;
      org.members = org.members.filter((other) => other !== member);
      if (member.userId === userId)
        acceptedInvitations.delete(org.organizationSlug);
    },
    saveProfile({
      organizationSlug,
      ...profile
    }: {
      organizationSlug: string;
      name: string;
      description: string;
      logo: File | undefined;
      cover: File | undefined;
    }) {
      const org = profileAdministration(organizationSlug);
      if (!org) return false;
      const parsed = organizationProfileSchema.safeParse(profile);
      if (!parsed.success) return false;
      Object.assign(org, parsed.data);
      return true;
    },
  } as const;
}
