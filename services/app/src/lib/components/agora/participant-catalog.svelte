<script lang="ts">
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";
  import { onMount, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import {
    type ExploreProjectPageInput,
    exploreProjectPagesOptions,
    exploreProjectShelvesOptions,
    type InitialExploreProjects,
  } from "#lib/api/explore-projects.js";
  import {
    type OrganizationInitialPage,
    organizationPages,
    organizationsFromPages,
  } from "#lib/api/organization-pages.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    exploreHref,
    exploreSearchHref,
    exploreSearchQuery,
    type ExploreSearchTab,
    exploreSearchTab,
    type ExploreShelf,
    exploreShelfHref,
    newShelfPreviewSize,
  } from "$logic/agora/participant-paths.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import DirectorySkeleton from "$ui/agora/directory-skeleton.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import Tabs from "$ui/shared/tabs.svelte";

  import ExploreOrganizations from "./explore-organizations.svelte";
  import {
    exploreProjectRows,
    projectShelfTitle,
  } from "./explore-project-rows.js";
  import ExploreProjectSection from "./explore-project-section.svelte";
  import { loadMoreLinks } from "./load-more-links.js";
  import { previousScreenState } from "./organization-navigation.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  type ProjectShelf = Exclude<ExploreShelf, "organizations">;
  let {
    searching = false,
    shelf,
    initial,
    initialProjects,
  }: {
    searching?: boolean;
    shelf?: ProjectShelf;
    initial?: OrganizationInitialPage;
    initialProjects?: InitialExploreProjects;
  } = $props();

  const layout = createCollectionLayout("explore");
  const desktop = new MediaQuery(desktopMediaQueries.md, true);
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  const viewportSize = $derived(desktop.current ? 4 : 2);
  const landing = $derived(!searching && !shelf);
  const locale = $derived(getDisplayLocale());
  const initialShelves = $derived(
    initialProjects?.kind === "shelves" && initialProjects.locale === locale
      ? initialProjects
      : undefined,
  );
  const shelfRequestSize = $derived(
    !mounted && initialShelves?.page
      ? initialShelves.previewSize
      : viewportSize,
  );
  const organizationPreviewSize = $derived(
    !mounted && initialShelves ? initialShelves.previewSize : viewportSize,
  );
  const query = $derived(searching ? exploreSearchQuery(page.url) : "");
  const tab = $derived(exploreSearchTab(page.url.searchParams.get("tab")));
  const shelfSize = $derived(
    newShelfPreviewSize(page.url.searchParams.get("previews")),
  );
  const visit = $derived(page.state.exploreShelf);
  const start = $derived(
    shelf && visit?.shelf === shelf && visit.start?.locale === locale
      ? visit.start.token
      : undefined,
  );
  const pageInput = $derived.by<ExploreProjectPageInput>(() => {
    if (searching) return { kind: "search", query };
    if (shelf === "newest")
      return start
        ? { kind: "new", after: start }
        : { kind: "new", previewSize: shelfSize };
    return start ? { kind: "active", after: start } : { kind: "active" };
  });
  const shelves = createQuery(() => ({
    ...exploreProjectShelvesOptions({
      locale,
      previewSize: shelfRequestSize,
      initial: initialProjects,
    }),
    enabled: browser && landing && shelfRequestSize === viewportSize,
  }));
  const projects = createInfiniteQuery(() => ({
    ...exploreProjectPagesOptions({
      locale,
      body: pageInput,
      initial: initialProjects,
    }),
    enabled:
      browser && (!!shelf || (searching && !!query && tab !== "organizations")),
  }));
  const organizations = createInfiniteQuery(() => ({
    ...organizationPages({ locale, query }, initial),
    enabled: browser && !shelf && (!searching || tab !== "projects"),
  }));
  const activeQueries = $derived(
    [shelves, projects, organizations].filter((read) => read.isEnabled),
  );
  const organizationRows = $derived(
    organizationsFromPages(organizations.data?.pages),
  );
  const organizationsFailed = $derived(
    showReadRetry(organizations) || organizations.data?.pages.length === 0,
  );
  const rows = $derived(exploreProjectRows(projects.data?.pages));
  const displayedShelves = $derived(
    shelves.data
      ? { page: shelves.data, previewSize: shelfRequestSize }
      : initialShelves,
  );
  const previewSize = $derived(displayedShelves?.previewSize ?? viewportSize);
  const active = $derived(displayedShelves?.page?.active);
  const newest = $derived(displayedShelves?.page?.newest);
  const activeRows = $derived(exploreProjectRows(active ? [active] : []));
  const newestRows = $derived(exploreProjectRows(newest ? [newest] : []));
  const tabs = $derived([
    { value: "all", label: m.resources_filter_all() },
    { value: "projects", label: m.app_nav_projects() },
    { value: "organizations", label: m.explore_organizations() },
  ] as const);
  const title = $derived(
    searching
      ? m.explore_results({ query })
      : shelf
        ? projectShelfTitle[shelf]()
        : m.app_nav_explore(),
  );
  let draft = $derived(query);
  let appendPending = $state(false);
  let restore = $state<{ pages: number; top: number }>();
  const catalogId = "explore-project-catalog";

  snapshot({
    id: "explore-search-draft",
    capture: () => draft,
    restore: (saved) => {
      draft = saved;
    },
  });
  snapshot({
    id: catalogId,
    capture: () =>
      shelf
        ? {
            pages: projects.data?.pages.length ?? 1,
            top:
              document.getElementById(catalogId)?.closest("main")?.scrollTop ??
              0,
          }
        : undefined,
    restore: (saved) => {
      restore = saved;
    },
    reset: () => {
      restore = visit?.shelf === shelf ? visit : undefined;
    },
  });

  function restoreShelf(element: HTMLElement) {
    if (!restore || !shelf || !projects.data?.pages[0]) return;
    if (projects.hasNextPage && projects.data.pages.length < restore.pages) {
      if (projects.isFetching || projects.isError) return;
      void projects.fetchNextPage({ cancelRefetch: false });
      return;
    }
    const saved = restore;
    const main = element.closest("main");
    void finishRestore();

    async function finishRestore() {
      await tick();
      if (restore !== saved || !main?.contains(element)) return;
      main.scrollTop = saved.top;
      restore = undefined;
    }
  }

  function submit() {
    const term = draft.slice(0, 200).trim();
    void goto(
      term ? exploreSearchHref({ query: term, tab: "all" }) : exploreHref(),
      {
        state: previousScreenState(page.route.id),
      },
    );
  }

  function selectTab(next: ExploreSearchTab) {
    if (tab !== next)
      void goto(exploreSearchHref({ query, tab: next }), {
        reset: false,
        replace: true,
        state: page.state,
      });
  }

  function viewAll({
    section,
    token,
  }: {
    section: ProjectShelf;
    token: string;
  }) {
    const href = exploreShelfHref({ shelf: section, previewSize });
    return {
      href,
      follow: (main: HTMLElement | null) => {
        void goto(href, {
          persistState: true,
          state: {
            ...previousScreenState(page.route.id),
            exploreShelf: {
              shelf: section,
              top: 0,
              pages: 1,
              landingTop: main?.scrollTop,
              start: { locale, token },
            },
          },
        });
      },
    };
  }

  async function loadMore() {
    if (appendPending || projects.isFetching || !projects.hasNextPage) return;
    appendPending = true;
    const input = pageInput;
    const loadedLocale = locale;
    const before = new Set(rows.map(({ href }) => href));
    try {
      const result = await projects.fetchNextPage({ cancelRefetch: false });
      if (result.isError || input !== pageInput || loadedLocale !== locale)
        return;
      return exploreProjectRows(result.data?.pages).find(
        ({ href }) => !before.has(href),
      )?.href;
    } finally {
      appendPending = false;
    }
  }

  async function retryProjects() {
    if (projects.isFetchNextPageError) return await loadMore();
    await projects.refetch();
    return undefined;
  }

  function loadOrganizations() {
    return organizations.fetchNextPage({ cancelRefetch: false });
  }

  function refreshCatalog() {
    return Promise.all(
      activeQueries.map((read) => read.refetch({ cancelRefetch: false })),
    );
  }

  async function retryShelves() {
    await shelves.refetch();
    return undefined;
  }
</script>

{#snippet organizationSection()}
  <section class="grid gap-3" aria-label={m.explore_organizations()}>
    <h2 class="text-lg font-semibold">
      <a
        href={exploreShelfHref({
          shelf: "organizations",
          organizationQuery: query,
        })}
      >
        {m.explore_organizations()}
      </a>
    </h2>
    {#if organizationRows.length}
      <ExploreOrganizations
        organizations={searching
          ? organizationRows
          : organizationRows.slice(0, organizationPreviewSize)}
        layout={layout.value}
      />
    {:else if organizations.isPending && !organizationsFailed}
      <p role="status" class="sr-only">{m.project_create_options_loading()}</p>
      <DirectorySkeleton view="organizations" layout={layout.value} />
    {:else if !organizationsFailed}
      <p role="status" class="text-ink-light">{m.explore_no_organizations()}</p>
    {/if}
    {#if organizationsFailed && (!searching || !organizations.isFetchNextPageError)}
      <ReadRetry
        message={m.authoring_action_failed()}
        loading={organizations.isFetching}
        retry={() => void organizations.refetch()}
      />
    {:else if searching}
      {#if organizationsFailed}
        <p role="status">{m.authoring_action_failed()}</p>
      {/if}
      <InfiniteScroll
        more={organizations.hasNextPage}
        busy={organizations.isFetching}
        loadingMore={organizations.isFetchingNextPage}
        failed={organizations.isFetchNextPageError}
        auto={tab === "organizations"}
        loadMore={loadOrganizations}
        onmanual={(event: MouseEvent) =>
          void loadMoreLinks({ event, load: loadOrganizations })}
      />
    {/if}
  </section>
{/snippet}

{#snippet projectPage(label: string, full: boolean)}
  {@const failed = showReadRetry(projects) || projects.data?.pages[0] === null}
  {@const pending = (!searching || !!query) && projects.isPending && !failed}
  {#if pending}
    <p role="status" class="sr-only">{m.project_create_loading()}</p>
  {/if}
  <ExploreProjectSection
    title={label}
    {rows}
    layout={layout.value}
    {pending}
    busy={projects.isFetching || appendPending}
    loadingMore={projects.isFetchingNextPage || appendPending}
    interactive={mounted}
    {failed}
    retry={retryProjects}
    refresh={() => projects.refetch({ cancelRefetch: false })}
    readScope={JSON.stringify(["explore-page", pageInput])}
    loadMore={projects.hasNextPage ? loadMore : undefined}
    autoLoad={full && !restore}
    showWeekly={shelf === "active"}
    showHeading={!full}
  />
{/snippet}

<svelte:head
  ><title>{searching ? m.explore_search() : title} · Agora</title></svelte:head
>

<div
  id={catalogId}
  {@attach restoreShelf}
  class="
    @container grid min-w-0 grid-cols-1 content-start gap-6 p-4
    md:p-10
  "
>
  <WorkspacePageHeading
    {title}
    onrefresh={mounted && activeQueries.length ? refreshCatalog : undefined}
  />
  {#if landing}<p class="text-base text-ink-light">{m.explore_intro()}</p>{/if}
  <CollectionToolbar
    label={m.explore_search_hint()}
    searchSubmit={{ label: m.explore_search(), onsubmit: submit }}
    bind:query={draft}
    layout={layout.value}
    onlayoutchange={layout.set}
  />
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
          {#if selected !== "projects"}{@render organizationSection()}{/if}
          {#if selected !== "organizations"}{@render projectPage(
              m.app_nav_projects(),
              false,
            )}{/if}
        </div>
      {/snippet}
    </Tabs>
  {:else if shelf}
    {@render projectPage(title, true)}
  {:else}
    {@const failed = showReadRetry(shelves) || shelves.data === null}
    {@const pending = shelves.isPending && !displayedShelves?.page && !failed}
    {#if pending}
      <p role="status" class="sr-only">{m.project_create_loading()}</p>
    {/if}
    <ExploreProjectSection
      title={projectShelfTitle.active()}
      rows={activeRows}
      layout={layout.value}
      {pending}
      busy={shelves.isFetching}
      interactive={mounted}
      failed={false}
      showEmpty={false}
      retry={retryShelves}
      refresh={() => shelves.refetch({ cancelRefetch: false })}
      readScope={JSON.stringify(["explore-shelves", previewSize])}
      viewAll={active?.start
        ? viewAll({ section: "active", token: active.start })
        : undefined}
      showWeekly
    />
    <ExploreProjectSection
      title={projectShelfTitle.newest()}
      rows={newestRows}
      layout={layout.value}
      {pending}
      busy={shelves.isFetching}
      interactive={mounted}
      {failed}
      retry={retryShelves}
      refresh={() => shelves.refetch({ cancelRefetch: false })}
      readScope={JSON.stringify(["explore-shelves", previewSize])}
      viewAll={newest?.start
        ? viewAll({ section: "newest", token: newest.start })
        : undefined}
    />
    {@render organizationSection()}
  {/if}
</div>
