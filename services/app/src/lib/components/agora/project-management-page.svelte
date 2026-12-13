<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { projectManagementNavigationOptions } from "#lib/api/project-management-navigation.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import ProjectConversationCard from "$ui/agora/project-conversation-card.svelte";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import LiveProjectManagementOverview from "./live-project-management-overview.svelte";
  import { managementConversationHref } from "./management-navigation.js";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectManagementSlugId,
    settingsOpen,
  }: { projectManagementSlugId: string; settingsOpen: boolean } = $props();
  const session = getProjectManagementSession();
  const list = getProjectManagementList();
  const cache = useQueryClient();
  const listedAccess = $derived(
    list.projects?.find(
      (row) => row.projectManagementSlugId === projectManagementSlugId,
    )?.access,
  );
  // A new project or a direct bookmark may not yet be in the sidebar.
  // Only a signed capability decision can mount the full editor.
  const options = $derived(
    projectManagementNavigationOptions({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      locale: getDisplayLocale(),
      projectManagementSlugId:
        listedAccess === "managing" || (!list.projects && !list.failed)
          ? undefined
          : projectManagementSlugId,
    }),
  );
  const query = createQuery(() => options);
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
</script>

<svelte:head>
  {#if !managing}
    <title
      >{project?.title ?? m.project_create_projects_heading()} · Agora</title
    >
  {/if}
</svelte:head>

{#if managing}
  <LiveProjectManagementOverview {projectManagementSlugId} {settingsOpen} />
{:else}
  <div
    class="
      mx-auto grid max-w-[960px] gap-6 p-10
      max-md:px-4 max-md:py-7
    "
  >
    {#if query.isError}
      <div class="flex flex-wrap items-center gap-3">
        <p role="status">{m.project_create_workspace_error()}</p>
        <Button
          variant="neutral"
          loading={query.isFetching}
          onclick={() => void query.refetch()}
          >{m.project_create_retry()}</Button
        >
      </div>
    {/if}
    {#if project === null || list.rechecking || (settingsOpen && (listedAccess ?? project))}
      <p role="status">{m.project_create_not_found()}</p>
    {:else if project?.access === "moderating"}
      <header class="grid gap-2">
        <WorkspacePageHeading title={project.title} />
        <p class="text-sm text-ink-light">{m.org_moderator()}</p>
      </header>
      {#each project.conversations as conversation (conversation.conversationSlugId)}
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
    {:else if !query.isError}
      <p class="sr-only" role="status">{m.project_create_loading()}</p>
      <Skeleton class="h-24 rounded-xl" />
    {/if}
  </div>
{/if}
