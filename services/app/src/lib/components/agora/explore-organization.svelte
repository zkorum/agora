<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { projectHttpsUrlSchema } from "$logic/agora/project-fields.js";
  import { fileImagePreview } from "$logic/shared/file-image-preview.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";

  import { exploreDirectory, exploreMatches } from "./explore-directory.js";
  import { getExploreQueries } from "./explore-queries.js";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
  import ParticipantProjectCollection from "./participant-project-collection.svelte";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { organizationSlug }: { organizationSlug: string } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const layout = createCollectionLayout("explore-organization");
  const queries = getExploreQueries();
  const query = $derived(queries.get(organizationSlug) ?? "");
  let searchInput = $state<HTMLInputElement | null>(null);
  const org = $derived(
    exploreDirectory(workspace).organizations.find(
      (item) => item.organizationSlug === organizationSlug,
    ),
  );
  const matches = $derived(exploreMatches(query));
  const website = $derived(
    org?.website && projectHttpsUrlSchema.safeParse(org.website).data,
  );
  const rows = $derived(
    org?.projects.filter(
      ({ project }) => matches(project.title) || matches(project.description),
    ) ?? [],
  );
</script>

<svelte:head
  ><title>{org?.name ?? m.explore_organizations()} · Agora</title></svelte:head
>

<div
  class="
    grid min-w-0 grid-cols-1 content-start gap-6 p-4
    md:p-10
  "
>
  {#if workspace.status.kind !== "ready"}
    <ProjectWorkspaceStatus {workspace} />
  {:else if org}
    <header
      class="
        grid min-w-0 grid-cols-1 justify-items-start gap-3 rounded-xl border
        border-sky-lighter bg-sky-white p-5
        md:p-8
      "
    >
      {#if org.coverFile}<img
          alt=""
          class="h-40 w-full rounded-lg object-cover"
          {@attach fileImagePreview(org.coverFile)}
        />{/if}
      <ParticipantCreditMark credit={org} size="tile" />
      <WorkspacePageHeading title={org.name} />
      {#if org.about}<p
          dir="auto"
          class="max-w-prose wrap-anywhere text-ink-light">{org.about}</p
        >{/if}
      {#if website}<Button
          variant="unstyled"
          class="max-w-full wrap-anywhere text-primary-base underline"
          href={website}
          rel="noopener noreferrer"
          target="_blank"><bdi>{website}</bdi></Button
        >{/if}
    </header>
    <section class="grid min-w-0 gap-4">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-lg font-semibold"
          >{m.explore_public_projects()} ({formatAmount(
            org.projects.length,
          )})</h2
        >
        {#if query.trim()}
          <p role="status" class="text-sm text-ink-light"
            >{formatAmount(rows.length)} / {formatAmount(
              org.projects.length,
            )}</p
          >
        {/if}
      </div>
      <CollectionToolbar
        label={m.explore_org_search()}
        bind:searchRef={searchInput}
        bind:query={
          () => query, (value: string) => queries.set(organizationSlug, value)
        }
        layout={layout.value}
        onlayoutchange={layout.set}
      />
      {#if rows.length}
        <ParticipantProjectCollection
          {rows}
          layout={layout.value}
          {organizationSlug}
        />
      {:else}
        <p role="status"
          >{query.trim()
            ? m.project_create_search_empty()
            : m.explore_org_empty()}</p
        >
        {#if query.trim()}<Button
            variant="neutral"
            size="control"
            class="w-fit"
            onclick={() => {
              queries.delete(organizationSlug);
              searchInput?.focus();
            }}>{m.history_clear()}</Button
          >{/if}
      {/if}
    </section>
  {:else}
    <p role="status">{m.explore_org_unavailable()}</p>
  {/if}
</div>
