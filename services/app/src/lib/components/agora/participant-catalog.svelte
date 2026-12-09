<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    exploreHref,
    exploreSearchHref,
    type ExploreSearchTab,
    exploreSearchTab,
    type ExploreShelf,
    exploreShelfHref,
    exploreShelves,
    newShelfPreviewSize,
  } from "$logic/agora/participant-paths.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import Tabs from "$ui/shared/tabs.svelte";

  import {
    exploreDirectory,
    searchExplore,
    shelfTitle,
  } from "./explore-directory.js";
  import ExploreOrganizations from "./explore-organizations.svelte";
  import ExploreShelfSection from "./explore-shelf.svelte";
  import ParticipantProjectCollection from "./participant-project-collection.svelte";
  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    searching = false,
    shelf,
  }: { searching?: boolean; shelf?: ExploreShelf } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const layout = createCollectionLayout("explore");
  const desktop = new MediaQuery(desktopMediaQueries.md);
  const previewSize = $derived(
    shelf
      ? newShelfPreviewSize(page.url.searchParams.get("previews"))
      : desktop.current
        ? 4
        : 2,
  );
  const directory = $derived(
    exploreDirectory({
      exploreProjects: workspace.exploreProjects,
      exploreOrganizations: workspace.exploreOrganizations,
      previewSize,
    }),
  );
  const query = $derived(
    searching ? (page.url.searchParams.get("q") ?? "") : "",
  );
  const organizationQuery = $derived(
    (page.shallow?.url ?? page.url).searchParams.get("q") ?? "",
  );
  let draft = $derived(query);
  const tab = $derived(exploreSearchTab(page.url.searchParams.get("tab")));
  const results = $derived(searchExplore({ directory, query }));
  const tabs = $derived([
    { value: "all", label: m.resources_filter_all() },
    {
      value: "projects",
      label: m.app_nav_projects(),
      count: formatAmount(results.projects.length),
    },
    {
      value: "organizations",
      label: m.explore_organizations(),
      count: formatAmount(results.organizations.length),
    },
  ] as const);
  const title = $derived(
    searching
      ? m.explore_results({ query })
      : shelf
        ? shelfTitle[shelf]()
        : m.app_nav_explore(),
  );

  function submit() {
    const term = draft.trim();
    void goto(
      term ? exploreSearchHref({ query: term, tab: "all" }) : exploreHref(),
    );
  }
  function selectTab(next: ExploreSearchTab) {
    if (tab !== next)
      void goto(exploreSearchHref({ query, tab: next }), { reset: false });
  }
  function filterOrganizations(organizationQuery: string) {
    void goto(exploreShelfHref({ shelf: "organizations", organizationQuery }), {
      shallow: true,
      replace: true,
      persistState: true,
      state: {
        ...page.state,
        exploreShelf: {
          ...page.state.exploreShelf,
          shelf: "organizations",
          pages: 1,
          top: 0,
        },
      },
    });
  }
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    @container grid min-w-0 grid-cols-1 content-start gap-6 p-4
    md:p-10
  "
>
  <WorkspacePageHeading {title} />
  {#if !searching && !shelf}<p class="text-base text-ink-light"
      >{m.explore_intro()}</p
    >{/if}
  {#if workspace.status.kind !== "ready"}
    <ProjectWorkspaceStatus {workspace} />
  {:else}
    {#if shelf === "organizations"}
      <CollectionToolbar
        label={m.explore_search_organizations()}
        bind:query={() => organizationQuery, filterOrganizations}
        layout={layout.value}
        onlayoutchange={layout.set}
      />
    {:else}
      <CollectionToolbar
        label={m.explore_search_hint()}
        searchSubmit={{ label: m.explore_search(), onsubmit: submit }}
        bind:query={draft}
        layout={layout.value}
        onlayoutchange={layout.set}
      />
    {/if}
    {#if searching}
      <Tabs
        value={tab}
        onValueChange={selectTab}
        {tabs}
        label={m.explore_search()}
        rootProps={{ dir: getTextDirection() }}
      >
        {#snippet panel(selected)}
          <div class="grid min-w-0 gap-6 pt-6">
            {#if selected !== "projects" && results.organizations.length}
              <section class="grid gap-3"
                ><h2 class="text-lg font-semibold"
                  >{m.explore_organizations()}</h2
                >
                <ExploreOrganizations
                  organizations={results.organizations}
                  layout={layout.value}
                />
              </section>
            {/if}
            {#if selected !== "organizations" && results.projects.length}
              <section class="grid gap-3"
                ><h2 class="text-lg font-semibold">{m.app_nav_projects()}</h2>
                <ParticipantProjectCollection
                  rows={results.projects}
                  layout={layout.value}
                />
              </section>
            {/if}
            {#if (selected === "projects" || !results.organizations.length) && (selected === "organizations" || !results.projects.length)}
              <p role="status" class="text-ink-light"
                >{m.explore_no_results()}</p
              >
            {/if}
          </div>
        {/snippet}
      </Tabs>
    {:else if shelf}
      <ExploreShelfSection
        {shelf}
        {directory}
        {previewSize}
        full
        {organizationQuery}
        layout={layout.value}
      />
    {:else}
      {#each exploreShelves as section (section)}
        <ExploreShelfSection
          shelf={section}
          {directory}
          {previewSize}
          full={false}
          layout={layout.value}
        />
      {/each}
    {/if}
  {/if}
</div>
