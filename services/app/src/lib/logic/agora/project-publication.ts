import { MAX_LENGTH_NAME_CREATOR } from "../../../../../shared/src/shared.js";
import {
  projectInvitationPrefix,
  projectSlugIdSchema,
} from "../../../../../shared/src/types/project-links.js";

export function suggestPublicProjectSlug(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, MAX_LENGTH_NAME_CREATOR)
      .replace(/-$/g, "") || "project"
  );
}

export function projectInvitationAddress(projectSlugId: string): string {
  return projectInvitationPrefix + projectSlugId;
}

export function projectInvitationId(address: string) {
  if (!address.startsWith(projectInvitationPrefix)) return undefined;
  return projectSlugIdSchema.safeParse(
    address.slice(projectInvitationPrefix.length),
  ).data;
}
