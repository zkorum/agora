import * as m from "#lib/paraglide/messages.js";
import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";

export const organizationsHref = () =>
  localizeHref(resolve("/(agora)/organizations"));
export const membershipHref = (organizationSlug: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]", { organizationSlug }),
  );
export const membersHref = (organizationSlug: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]/members", {
      organizationSlug,
    }),
  );
export const profileHref = (organizationSlug: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]/profile", {
      organizationSlug,
    }),
  );
export const organizationSettingsHref = (organizationSlug: string) =>
  localizeHref(
    resolve("/(agora)/organizations/[organizationSlug]/settings", {
      organizationSlug,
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
