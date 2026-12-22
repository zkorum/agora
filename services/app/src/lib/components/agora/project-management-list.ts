import { createContext, type Snippet } from "svelte";

import type { ManagedProject } from "#lib/api/project-management-query.js";
import type { WorkspaceLoginTarget } from "$ui/agora/view-types.js";

export interface ProjectListFilters {
  query: string;
  visibility: "all" | ManagedProject["directoryVisibility"];
  access: "all" | ManagedProject["access"];
}

interface ProjectManagementList {
  openCreation?: (opener: HTMLElement) => void;
  readonly sessionRecovery: Snippet | undefined;
  readonly accountFilters: ProjectListFilters | undefined;
  readonly projects: readonly ManagedProject[] | undefined;
  readonly denied: boolean;
  readonly failed: boolean;
  readonly showRetry: boolean;
  readonly rechecking: boolean;
  readonly fetching: boolean;
  readonly login: ((target: WorkspaceLoginTarget) => void) | undefined;
  readonly loginOpener: HTMLElement | undefined;
  retry: () => Promise<{ isError: boolean }>;
}

export const [getProjectManagementList, provideProjectManagementList] =
  createContext<ProjectManagementList>();
