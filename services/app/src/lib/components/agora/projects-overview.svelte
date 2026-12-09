<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import type { ProjectView } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import { createProjectOwnerPresentation } from "./project-owner-presentation.svelte.js";
  import ProjectOwnerSummary from "./project-owner-summary.svelte";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const { projects: workspace, openCreateProject } = getWorkspaceProjects();
  const presentOwner = createProjectOwnerPresentation();
  const title = $derived(m.project_create_projects_heading());
  let query = $state("");
  let searchInput = $state<HTMLInputElement | null>(null);
  const layout = createCollectionLayout("projects");
  type VisibilityFilter = "all" | WorkspaceProject["directoryVisibility"];
  let filter = $state<VisibilityFilter>("all");
  const filters = $derived([
    { value: "all", label: m.resources_filter_all() },
    { value: "listed", label: m.project_workspace_published() },
    { value: "unlisted", label: m.collection_unlisted() },
  ] as const satisfies readonly { value: VisibilityFilter; label: string }[]);
  const normalizedQuery = $derived(query.trim().toLocaleLowerCase(getLocale()));
  const namesFormat = $derived(new Intl.ListFormat(getLocale()));
  const projectRows = $derived(
    [...workspace.projects]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((project) => {
        const owners = project.ownerOrganizations.map(presentOwner);
        const names = owners.map(({ organization }) => organization.name);
        return {
          searchTerms: [project.projectTitle, ...names].map((text) =>
            text.toLocaleLowerCase(getLocale()),
          ),
          project: {
            id: project.projectSlug,
            title: project.projectTitle,
            description: getProjectBodyExcerpt(project.body),
            directoryVisibility: project.directoryVisibility,
            organization: namesFormat.format(names),
            coverImageSrc: project.headerBackgroundImageSrc,
            conversationCount: workspace.getActivityCount(project.projectSlug),
          } satisfies ProjectView,
          href: localizeHref(`/project/${project.projectSlug}`),
          owners,
        };
      }),
  );
  const filteredProjects = $derived(
    projectRows.filter(
      (row) =>
        (filter === "all" || row.project.directoryVisibility === filter) &&
        row.searchTerms.some((text) => text.includes(normalizedQuery)),
    ),
  );

  function openCreateProjectFromButton(event: MouseEvent): void {
    // Some browsers don't focus buttons on tap; give the dialog a return target.
    if (event.currentTarget instanceof HTMLButtonElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    openCreateProject();
  }
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    flex min-h-full flex-col p-10 [--project-card-min-height:360px]
    max-md:px-4 max-md:py-7
  "
>
  <header
    class="
      flex items-center justify-between gap-4
      max-md:flex-wrap
    "
  >
    <WorkspacePageHeading
      {title}
      count={workspace.status.kind === "ready"
        ? workspace.projects.length
        : undefined}
    />
    {#if workspace.status.kind === "ready" && workspace.projects.length > 0}
      <Button
        variant="solid"
        size="control"
        class="max-w-full shrink-0 text-start wrap-anywhere whitespace-normal"
        data-workspace-floating-action
        aria-haspopup="dialog"
        onclick={openCreateProjectFromButton}
        ><Icon name="plus" size={20} />{m.project_create_title()}</Button
      >
    {/if}
  </header>
  {#if workspace.status.kind !== "ready"}
    <ProjectWorkspaceStatus {workspace} />
  {:else if workspace.projects.length > 0}
    <div class="mt-7 mb-6 max-w-full border-b border-sky-lighter pb-6">
      <CollectionToolbar
        label={m.project_create_search()}
        bind:query
        bind:searchRef={searchInput}
        bind:filter
        {filters}
        layout={layout.value}
        onlayoutchange={layout.set}
      />
    </div>
    {#if filteredProjects.length}
      <ProjectCollection
        rows={filteredProjects}
        layout={layout.value}
        creditLabel={m.project_create_owner_heading()}
      >
        {#snippet organization(row: (typeof projectRows)[number])}
          <ProjectOwnerSummary owners={row.owners} />
        {/snippet}
      </ProjectCollection>
    {:else}<p class="m-0 text-ink-light" role="status">
        {m.project_create_search_empty()}
      </p>
      <Button
        variant="neutral"
        size="control"
        class="mt-3 self-start"
        onclick={() => {
          query = "";
          filter = "all";
          searchInput?.focus();
        }}>{m.history_clear()}</Button
      >
    {/if}
  {:else}
    <div class="flex min-h-100 flex-1 items-center justify-center">
      <EmptyState
        title={m.project_create_empty()}
        description={m.project_create_empty_description()}
      >
        {#snippet actions()}
          <Button
            variant="solid"
            size="control"
            data-workspace-floating-action
            aria-haspopup="dialog"
            onclick={openCreateProjectFromButton}
            ><Icon name="plus" size={20} />{m.project_create_title()}</Button
          >
        {/snippet}
      </EmptyState>
    </div>
  {/if}
</div>
