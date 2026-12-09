// Guard the import itself so Vite never emits the mock chunk in production.
export const workspaceMockLoaders =
  import.meta.env.DEV ||
  (import.meta.env.VITE_STAGING === "true" &&
    import.meta.env.VITE_PROJECTS_MOCK === "true")
    ? {
        organizations: () => import("./mock/organization-workspace.svelte.js"),
        profile: () => import("./mock/preview-profile.svelte.js"),
        notifications: () => import("./mock/notifications.js"),
        projects: async () => {
          const [projects, preview, explore] = await Promise.all([
            import("./mock/projects.js"),
            import("./mock/participant-preview.js"),
            import("./mock/explore.js"),
          ]);
          return {
            createMockProjectsApi: projects.createMockProjectsApi,
            preview,
            createPublicParticipantCatalog:
              explore.createPublicParticipantCatalog,
          };
        },
      }
    : undefined;

export const loadProjectsMock = workspaceMockLoaders?.projects;
