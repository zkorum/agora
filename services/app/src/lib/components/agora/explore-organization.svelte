<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import { onMount } from "svelte";

  import {
    type OrganizationInitialPage,
    organizationPages,
    organizationsFromPages,
  } from "#lib/api/organization-pages.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import {
    exploreOrganizationHref,
    exploreSearchQuery,
  } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import DirectorySkeleton from "$ui/agora/directory-skeleton.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import ExploreControls from "./explore-controls.svelte";
  import ExploreOrganizations from "./explore-organizations.svelte";
  import { exploreProjectRows } from "./explore-project-rows.js";
  import ExploreProjectSection from "./explore-project-section.svelte";
  import PublicOrganizationHeader from "./public-organization-header.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    organizationHandle,
    locale,
    initial,
  }: {
    organizationHandle?: string;
    locale: Locale;
    initial?: OrganizationInitialPage;
  } = $props();
  const layout = createCollectionLayout("explore-organization");
  let interactive = $state(false);
  onMount(() => {
    interactive = true;
  });
  const search = $derived(exploreSearchQuery(page.shallow?.url ?? page.url));
  let draft = $derived(search);
  let searchInput = $state<HTMLInputElement | null>(null);
  snapshot({
    id: "organization-search-draft",
    capture: () => draft,
    restore: (saved) => {
      draft = saved;
    },
  });
  function submit() {
    const value = draft.trim().slice(0, 200);
    draft = value;
    if (value === search) return;
    if (organizationHandle && profile)
      retained = { organizationHandle, locale, profile };
    const url = new URL((page.shallow?.url ?? page.url).href);
    if (value) url.searchParams.set("q", value);
    else url.searchParams.delete("q");
    void goto(url, {
      state: page.state,
      shallow: true,
      replace: true,
      persistState: true,
    });
  }
  const result = createInfiniteQuery(() => ({
    ...organizationPages(
      { organizationHandle, locale, query: search },
      initial,
    ),
    enabled: browser,
  }));
  const pages = $derived(result.data?.pages ?? []);
  const failed = $derived(
    showReadRetry(result) || result.data?.pages.length === 0,
  );
  const pending = $derived(result.isPending && !failed);
  function refresh() {
    return result.refetch({ cancelRefetch: false });
  }
  function loadMore() {
    return result.fetchNextPage({ cancelRefetch: false });
  }
  const latest = $derived(pages.at(-1));
  const unavailable = $derived(latest && "found" in latest && !latest.found);
  const confirmedProfile = $derived(
    latest && "found" in latest && latest.found ? latest.profile : undefined,
  );
  // A search replaces the project query, not the identity above it.
  let retained = $state.raw<{
    organizationHandle: string;
    locale: Locale;
    profile: NonNullable<typeof confirmedProfile>;
  }>();
  const profile = $derived(
    !latest &&
      retained?.organizationHandle === organizationHandle &&
      retained?.locale === locale
      ? retained.profile
      : confirmedProfile,
  );
  const organizations = $derived(organizationsFromPages(pages));
  const rows = $derived(
    exploreProjectRows(pages.filter((p) => "projects" in p)),
  );
  const title = $derived(profile?.displayName ?? m.explore_organizations());
  const readScope = $derived(
    JSON.stringify(["organization", organizationHandle, locale, search]),
  );
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>
{#snippet toolbar(label: string)}
  <CollectionToolbar
    {label}
    searchSubmit={{ label: m.explore_search(), onsubmit: submit }}
    bind:searchRef={searchInput}
    bind:query={draft}
    layout={layout.value}
    onlayoutchange={layout.set}
  />
{/snippet}

<div
  data-explore-results
  tabindex="-1"
  class={[
    `
      grid min-w-0 grid-cols-1 content-start p-4
      md:p-10
    `,
    organizationHandle ? "gap-6" : "mx-auto w-full max-w-5xl gap-5",
  ]}
>
  {#if unavailable}
    <WorkspacePageHeading {title} onrefresh={refresh} />
    {#if !failed}
      <p role="status">{m.org_public_unavailable()}</p>
    {/if}
  {:else if organizationHandle}
    {#if profile}
      <PublicOrganizationHeader {profile} onrefresh={refresh} />
    {:else if pending}
      <div
        aria-hidden="true"
        class="
          grid gap-3 rounded-xl border border-sky-lighter bg-sky-white p-5
          md:p-8
        "
      >
        <Skeleton class="size-14" />
        <Skeleton class="h-8 w-1/3" />
        <Skeleton class="w-1/4" />
        <Skeleton class="w-3/4" />
      </div>
    {:else}
      <WorkspacePageHeading {title} onrefresh={refresh} />
    {/if}
    <div class="grid min-w-0 gap-4">
      {#if profile}
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-lg font-semibold">
            {m.explore_public_projects()} ({formatExactAmount(
              profile.projectCount,
            )})
          </h2>
          {#if search && !pending && !failed && !result.hasNextPage}
            <p role="status" class="text-sm text-ink-light">
              {formatExactAmount(rows.length)} / {formatExactAmount(
                profile.projectCount,
              )}
            </p>
          {/if}
        </div>
      {:else if pending}
        <Skeleton class="h-7 w-48 max-w-full" />
      {/if}
      {@render toolbar(m.explore_org_search())}
      {#if pending}
        <p class="sr-only" role="status">{m.project_create_loading()}</p>
      {/if}
      <ExploreProjectSection
        title={m.explore_public_projects()}
        showHeading={false}
        showEmpty={false}
        {rows}
        layout={layout.value}
        {pending}
        failed={false}
        busy={result.isFetching}
        {interactive}
        {refresh}
        {readScope}
      />
      {#if profile && !rows.length && !pending && !failed && !result.hasNextPage}
        <p role="status" class="text-ink-light">
          {search ? m.project_create_search_empty() : m.explore_org_empty()}
        </p>
        {#if search}
          <Button
            variant="neutral"
            size="control"
            class="w-fit"
            onclick={() => {
              draft = "";
              submit();
              searchInput?.focus();
            }}>{m.org_public_clear_search()}</Button
          >
        {/if}
      {/if}
    </div>
  {:else}
    <WorkspacePageHeading {title} onrefresh={refresh} />
    {@render toolbar(m.explore_search_organizations())}
    {#if pending}
      <p class="sr-only" role="status">{m.project_create_options_loading()}</p>
      <DirectorySkeleton view="organizations" layout={layout.value} />
    {:else if organizations.length}
      <ExploreOrganizations {organizations} layout={layout.value} />
    {:else if !result.hasNextPage && !failed}
      <p role="status">{m.explore_no_organizations()}</p>
    {/if}
  {/if}
  <ExploreControls
    hrefs={organizationHandle
      ? rows.map(({ href }) => href)
      : organizations.map((org) =>
          exploreOrganizationHref(org.organizationHandle),
        )}
    failure={!failed || result.isFetchNextPageError
      ? undefined
      : profile
        ? m.explore_projects_load_failed()
        : organizationHandle
          ? m.explore_organization_load_failed()
          : m.project_create_options_error()}
    pagingFailure={result.isFetchNextPageError
      ? organizationHandle
        ? m.explore_more_projects_failed()
        : m.explore_more_organizations_failed()
      : undefined}
    busy={result.isFetching}
    loadingMore={result.isFetchingNextPage}
    {interactive}
    {refresh}
    loadMore={result.hasNextPage ? loadMore : undefined}
  />
</div>
