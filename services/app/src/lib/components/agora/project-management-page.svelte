<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { projectManagementNavigationOptions } from "#lib/api/project-management-navigation.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import ProjectConversationCard from "$ui/agora/project-conversation-card.svelte";

  import LiveProjectManagementOverview from "./live-project-management-overview.svelte";
  import { managementConversationHref } from "./management-navigation.js";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectReadState from "./project-read-state.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId,
    settingsOpen,
  }: { projectSlugId: string; settingsOpen: boolean } = $props();
  const session = getProjectManagementSession();
  const list = getProjectManagementList();
  const cache = useQueryClient();
  const listedAccess = $derived(
    list.projects?.find((row) => row.projectSlugId === projectSlugId)?.access,
  );
  // A new project or a direct bookmark may not yet be in the sidebar.
  // Only a signed capability decision can mount the full editor.
  const options = $derived(
    projectManagementNavigationOptions({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      locale: getDisplayLocale(),
      projectSlugId:
        listedAccess === "managing" || (!list.projects && !list.failed)
          ? undefined
          : projectSlugId,
    }),
  );
  const query = createQuery(() => options);
  const showRetry = $derived(showReadRetry(query));
  const project = $derived(
    session.userId &&
      query.data === cache.getQueryData(options.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const managing = $derived(
    session.userId &&
      (listedAccess === "managing" ||
        (!listedAccess && project?.access === "managing")),
  );
  const missing = $derived(
    (project === null && !showRetry) ||
      list.rechecking ||
      (settingsOpen && (listedAccess ?? project?.access) === "moderating"),
  );
  const moderationProject = $derived(
    !missing && project?.access === "moderating" ? project : undefined,
  );
</script>

<svelte:head>
  {#if !managing}
    <title
      >{project?.title ?? m.project_create_projects_heading()} · Agora</title
    >
  {/if}
</svelte:head>

{#if managing}
  {#key `${session.userId}:${projectSlugId}`}
    <LiveProjectManagementOverview {projectSlugId} {settingsOpen} />
  {/key}
{:else}
  <div
    class="
      mx-auto grid max-w-[1008px] grid-cols-1 gap-6 px-[clamp(16px,3vw,24px)]
      pt-6 pb-12
      max-md:gap-4 max-md:pt-4
    "
  >
    <ProjectReadState
      view="management"
      {missing}
      ready={!!moderationProject}
      failed={showRetry}
      loading={query.isFetching}
      retry={() => void query.refetch()}
    />
    {#if moderationProject}
      <header class="grid gap-2">
        <WorkspacePageHeading
          title={moderationProject.title}
          onrefresh={() => query.refetch({ cancelRefetch: false })}
        />
        <p class="text-sm text-ink-light">{m.org_moderator()}</p>
      </header>
      {#each moderationProject.conversations as conversation (conversation.conversationSlugId)}
        <ProjectConversationCard
          {conversation}
          credit={undefined}
          href={managementConversationHref(
            conversation.conversationSlugId,
            "moderation",
          )}
          dir={getTextDirection()}
        />
      {:else}
        <p role="status">{m.participant_project_empty()}</p>
      {/each}
    {/if}
  </div>
{/if}
