<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import type { ConversationPageRead } from "#lib/api/conversation-page-query.js";
  import { refreshExploreProjects } from "#lib/api/explore-projects.js";
  import { refreshOrganizationProjectListings } from "#lib/api/organization-pages.js";
  import { refreshProjectInvitation } from "#lib/api/participant-project-page.js";
  import { projectManagementListKey } from "#lib/api/project-management-cache.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
  } from "#lib/api/project-management-settings.js";
  import {
    type ListingChange,
    projectShareOptions,
    saveProjectListing,
    type ShareSettings,
  } from "#lib/api/project-share.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";

  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectShareControl from "./project-share-control.svelte";

  let {
    projectManagementSlugId,
    projectTitle,
    userId,
  }: {
    projectManagementSlugId: string;
    projectTitle: string;
    userId: string;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const locale = $derived(getDisplayLocale());
  let open = $state<boolean>(false);
  let checking = $state<
    Pick<
      Extract<ShareSettings, { shareable: true }>,
      "directoryVisibility" | "publicSlug"
    > & { previousSlug?: string }
  >();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const current = () => mounted && session.userId === userId;
  const options = $derived(
    projectShareOptions({
      client: session.client,
      userId,
      projectManagementSlugId,
      current,
      onSessionError: session.reportSessionError,
      locale,
    }),
  );
  const shareKey = $derived(options.queryKey.slice(0, -1));
  const query = createQuery(() => ({
    ...options,
    enabled: open && !!session.client && session.userId === userId,
  }));
  const settings = $derived(query.data?.shareable ? query.data : undefined);

  function refreshViews(
    project: Extract<ShareSettings, { shareable: true }>,
    previousSlug?: string,
  ) {
    const retired =
      previousSlug !== project.publicSlug ? previousSlug : undefined;
    const discovery = {
      cache,
      unlistedPublicSlug:
        project.directoryVisibility === "unlisted"
          ? project.publicSlug
          : retired,
    };
    void refreshExploreProjects(discovery);
    void refreshOrganizationProjectListings(discovery);
    void cache.invalidateQueries({
      queryKey: [projectManagementListKey, userId],
    });
    refreshProjectInvitation({
      cache,
      projectAddress: projectInvitationAddress(project.projectSlugId),
      directoryVisibility: project.directoryVisibility,
    });
    for (const slug of [retired, project.publicSlug]) {
      if (!slug) continue;
      const publicPage = {
        queryKey: ["participant-project-page", slug],
      };
      const brandedPages = {
        queryKey: ["branded-conversation-page", slug],
      };
      if (slug === retired || project.directoryVisibility === "unlisted") {
        // Back or a transient error must not restore formerly public branding.
        // Drop the known-stale project and branded pages before the next read.
        void cache.cancelQueries(publicPage);
        cache.setQueriesData(publicPage, () => ({
          pages: [{ kind: "unavailable" }],
          pageParams: [undefined],
        }));
        void cache.cancelQueries(brandedPages);
        cache.setQueriesData<ConversationPageRead>(brandedPages, (entry) =>
          entry?.kind === "available" ? { kind: "standalone" } : entry,
        );
        const brandedStandalone = {
          queryKey: ["conversation-page"],
          predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => {
            const entry = cache.getQueryData<ConversationPageRead>(queryKey);
            return (
              entry?.kind === "available" &&
              entry.conversation.publicProjectSlug === slug
            );
          },
        };
        void cache.cancelQueries(brandedStandalone);
        cache.setQueriesData<ConversationPageRead>(
          brandedStandalone,
          (entry) =>
            entry?.kind === "available"
              ? {
                  ...entry,
                  conversation: {
                    ...entry.conversation,
                    publicProjectSlug: undefined,
                  },
                }
              : entry,
        );
      }
      void cache.invalidateQueries(publicPage);
      void cache.invalidateQueries(brandedPages);
    }
    void cache.invalidateQueries({ queryKey: ["conversation-page"] });
  }

  async function check() {
    const change = checking;
    const result = await query.refetch();
    if (!current() || result.isError || !result.data?.shareable) return false;
    checking = undefined;
    if (!change) return true;
    const matches =
      result.data.directoryVisibility === change.directoryVisibility &&
      result.data.publicSlug === change.publicSlug;
    refreshViews(result.data, change.previousSlug);
    return matches;
  }

  async function save(change: ListingChange) {
    const previous = settings;
    if (!session.client || !current() || !previous || checking) return false;
    await cache.cancelQueries({ queryKey: shareKey });
    if (!current()) return false;
    try {
      const data = await saveProjectListing({
        client: session.client,
        locale,
        projectManagementSlugId,
        change,
      });
      if (!current()) return false;
      // Only replace an extant, authorized result. A concurrent access denial
      // must win over a late acknowledgement.
      cache.setQueriesData<ShareSettings | null>(
        { queryKey: shareKey },
        (entry) => (entry?.shareable ? { ...entry, ...data } : entry),
      );
      refreshViews({ ...previous, ...data }, previous.publicSlug);
      return true;
    } catch (error) {
      if (!current()) return false;
      session.reportSessionError(error);
      if (isUncertainWrite(error)) {
        checking =
          change.kind === "rename"
            ? {
                directoryVisibility: previous.directoryVisibility,
                publicSlug: change.publicSlug,
                previousSlug: change.expectedPublicSlug,
              }
            : change.kind === "publish"
              ? { directoryVisibility: "listed", publicSlug: change.publicSlug }
              : {
                  directoryVisibility: "unlisted",
                  publicSlug: previous.publicSlug,
                };
        return await check();
      }
      if (isProjectSettingsUnavailable(error)) {
        clearUnavailableProjectSettings({
          cache,
          userId,
          projectManagementSlugId,
        });
      } else if (hasHttpStatus(error, 409)) {
        const result = await query.refetch();
        if (current() && result.data?.shareable)
          refreshViews(result.data, previous.publicSlug);
      }
      return false;
    }
  }
</script>

{#if query.data !== null && query.data?.shareable !== false}
  <ProjectShareControl
    bind:open
    project={settings}
    {projectTitle}
    direction={getTextDirection()}
    pending={!!checking}
    readFailed={query.isError || (!!checking && !query.isFetching)}
    oncheck={check}
    onDirectoryVisibilityChange={save}
  />
{/if}
