import * as m from "#lib/paraglide/messages.js";
import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";

export const organizationsHref = () =>
  localizeHref(resolve("/(agora)/organizations"));
export const membershipHref = (organizationSlugId: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]", {
      organizationSlug: organizationSlugId,
    }),
  );
export const membersHref = (organizationSlugId: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]/members", {
      organizationSlug: organizationSlugId,
    }),
  );
export const profileHref = (organizationSlugId: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]/profile", {
      organizationSlug: organizationSlugId,
    }),
  );
export const organizationSettingsHref = (organizationSlugId: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]/settings", {
      organizationSlug: organizationSlugId,
    }),
  );
export const organizationInvitationHref = (invitationId: string) =>
  localizeHref(
    resolve("/(agora)/invitations/[invitationId]", { invitationId }),
  );
export const projectOwnershipOfferHref = (offerId: string) =>
  localizeHref(
    resolve("/(agora)/invitations/project-ownership/[offerId]", { offerId }),
  );
export const roleLabel = {
  admin: m.org_admin,
  manager: m.org_manager,
  moderator: m.org_moderator,
};
