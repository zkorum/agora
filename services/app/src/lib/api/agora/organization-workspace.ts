import type { createOrganizationWorkspace } from "./mock/organization-workspace.svelte.js";

export type OrganizationWorkspace = ReturnType<
  typeof createOrganizationWorkspace
>;
export type Organization = OrganizationWorkspace["organizations"][number];
