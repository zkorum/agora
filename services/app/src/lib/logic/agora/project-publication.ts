import {
  projectInvitationPrefix,
  projectSlugIdSchema,
} from "../../../../../shared/src/types/project-links.js";

export function projectInvitationAddress(projectSlugId: string): string {
  return projectInvitationPrefix + projectSlugId;
}

export function projectInvitationId(address: string) {
  if (!address.startsWith(projectInvitationPrefix)) return undefined;
  return projectSlugIdSchema.safeParse(
    address.slice(projectInvitationPrefix.length),
  ).data;
}
