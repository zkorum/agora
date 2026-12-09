import * as m from "#lib/paraglide/messages.js";
import type { ParticipantDestination } from "$logic/agora/participant-paths.js";

import type { ExploreOrganization, ExploreProject } from "./explore.js";
import { loadProjectsMock } from "./load-projects-mock.js";
import type { createPublicParticipantCatalog } from "./mock/explore.js";
import type { previewLink, readPreview } from "./mock/participant-preview.js";
import type { OrganizationWorkspace } from "./organization-workspace.js";
import type { ParticipantShareSource } from "./participant-project.js";
import type { ProjectsApi, ProjectWorkspaceSnapshot } from "./projects.js";

type ParticipantPreview = NonNullable<Awaited<ReturnType<typeof readPreview>>> &
  Partial<Pick<ExploreProject, "createdAt" | "weeklyParticipantCount">>;

export interface ProjectsRuntime {
  historyExamples?: Readonly<
    ReturnType<typeof createPublicParticipantCatalog>["historyExamples"]
  >;
  explore?: {
    projects: readonly ExploreProject[];
    organizations: readonly ExploreOrganization[];
  };
  api: ProjectsApi;
  resetMock: (() => ProjectWorkspaceSnapshot) | undefined;
  participantPreview?: ParticipantPreview;
  publicParticipantPreview?: (
    projectSlug: string,
  ) => ParticipantPreview | undefined;
  previewLink?: typeof previewLink;
  participantShareDestination?: (
    source: ParticipantShareSource,
  ) => ParticipantDestination | undefined;
}

/** Call only after hydration. No browser storage or shared mutable SSR state. */
export async function createProjectsRuntime({
  mockDelayMs = 300,
  participantSlug,
  readOrganizations = () => undefined,
}: {
  mockDelayMs?: number;
  participantSlug?: string;
  readOrganizations?: () => OrganizationWorkspace | undefined;
} = {}): Promise<ProjectsRuntime | undefined> {
  if (!loadProjectsMock || typeof window === "undefined") return undefined;
  const { createMockProjectsApi, preview, createPublicParticipantCatalog } =
    await loadProjectsMock();
  const catalog = createPublicParticipantCatalog();
  const storage = window.sessionStorage;
  const { api, reset } = createMockProjectsApi({
    storage,
    delayMs: mockDelayMs,
    readOrganizations,
    personalWorkspace: {
      organizationName: m.project_mock_personal_organization(),
      projectTitle: m.project_mock_default_project(),
    },
  });
  return {
    api,
    historyExamples: catalog.historyExamples,
    explore: {
      projects: catalog.directory.projects,
      get organizations() {
        const workspace = readOrganizations();
        return workspace
          ? catalog.directory.organizations.map((org) => {
              const profile = workspace.publicProfile(org.organizationSlug);
              return profile
                ? {
                    ...org,
                    name: profile.name,
                    initials: profile.initials,
                    about: profile.description,
                    logoFile: profile.logo,
                    coverFile: profile.cover,
                  }
                : org;
            })
          : catalog.directory.organizations;
      },
    },
    resetMock() {
      preview.clearPreview(storage);
      return reset();
    },
    previewLink: preview.previewLink,
    participantShareDestination: catalog.destination,
    publicParticipantPreview: catalog.previewFor,
    participantPreview:
      (participantSlug ? catalog.previewFor(participantSlug) : undefined) ??
      (await preview.readPreview({
        projectSlug: participantSlug,
        storage,
      })),
  };
}
