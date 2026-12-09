import { SvelteMap } from "svelte/reactivity";

import * as m from "#lib/paraglide/messages.js";
import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
import type { ProjectOrganization } from "$logic/agora/project-creation.js";
import { getOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";
import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

import { membershipHref } from "./organization-links.js";

export interface ProjectOwnerChoice {
  organization: ProjectOrganization;
  personalOwnerUsername?: string;
  href: string | undefined;
  logoFile?: File;
}

/** Resolve private owner identities only for facilitator controls, never in the
 * project records used to construct participant previews or public credits. */
export function createProjectOwnerPresentation() {
  const readOrganizations = getOrganizationWorkspace();
  const { projects } = getWorkspaceProjects();
  const personal = $derived(readOrganizations()?.personalProjectOwner);
  const memberships = $derived(
    new SvelteMap(
      readOrganizations()?.organizations.map((org) => [
        org.organizationSlug,
        org.name,
      ]),
    ),
  );
  return (owner: ProjectOrganization): ProjectOwnerChoice => {
    const slug = owner.organizationSlug;
    if (slug === personal?.organizationSlug)
      return {
        organization: {
          ...owner,
          name: m.project_personal_organization_name({
            username: personal.username,
          }),
          initials:
            Array.from(personal.username)[0]?.toUpperCase() ?? owner.initials,
        },
        personalOwnerUsername: personal.username,
        href: undefined,
      };
    const memberName = memberships.get(slug);
    const listed = projects.getExploreOrganization(slug);
    return {
      organization: {
        ...owner,
        name: memberName ?? listed?.name ?? owner.name,
        initials: listed?.initials ?? owner.initials,
        logo:
          owner.logo ??
          (listed?.image && listed.tone
            ? { src: listed.image, tone: listed.tone }
            : undefined),
      },
      logoFile: listed?.logoFile,
      href:
        memberName !== undefined
          ? membershipHref(slug)
          : listed && exploreOrganizationHref(slug),
    };
  };
}
