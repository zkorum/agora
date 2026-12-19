import { projects } from "#lib/mock-data.js";
import type { WorkspaceProjectLink } from "$ui/agora/view-types.js";

export const workspaceProjects: WorkspaceProjectLink[] = projects.map(
  (project) => ({
    value: project.id,
    label: project.title,
    managingOrganizationNames:
      project.id === "youth"
        ? ["Civic Tomorrow Collective", "Youth Council", "Open Civic Lab"]
        : ["City Forum"],
    href: undefined,
  }),
);
