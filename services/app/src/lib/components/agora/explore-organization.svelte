<script lang="ts">
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";

  import { organizationHandleAccess } from "#lib/api/organization-handle.js";
  import {
    type OrganizationInitialPage,
    organizationPages,
    organizationsFromPages,
  } from "#lib/api/organization-pages.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    exploreSearchQuery,
    participantProjectHref,
  } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import ExploreOrganizations from "./explore-organizations.svelte";
  import { loadMoreLinks } from "./load-more-links.js";
  import { profileHref } from "./organization-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";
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
  const session = getProjectManagementSession();
  const search = $derived(exploreSearchQuery(page.shallow?.url ?? page.url));
  let draft = $derived(search);
  function submit() {
    const value = draft.trim().slice(0, 200);
    draft = value;
    if (value === search) return;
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
  const failed = $derived(result.isError || result.data?.pages.length === 0);
  function loadMore() {
    return result.fetchNextPage({ cancelRefetch: false });
  }
  const first = $derived(pages.at(0));
  const latest = $derived(pages.at(-1));
  const unavailable = $derived(latest && "found" in latest && !latest.found);
  const profile = $derived(
    latest && "found" in latest && latest.found ? latest.profile : undefined,
  );
  const organizations = $derived(organizationsFromPages(pages));
  const projects = $derived(
    pages.flatMap((p) => ("found" in p && p.found ? p.projects : [])),
  );
  const permission = createQuery(() =>
    organizationHandleAccess({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      organizationSlugId: profile?.organizationSlugId,
    }),
  );
  const title = $derived(profile?.displayName ?? m.explore_organizations());
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>
<div
  data-paged-links
  class="
    mx-auto grid w-full max-w-5xl grid-cols-1 content-start gap-5 p-4
    md:p-10
  "
>
  <WorkspacePageHeading {title} />
  {#if unavailable}
    <p role="status">{m.org_public_unavailable()}</p>
  {:else}
    {#if profile}
      <header
        class="
          grid grid-cols-1 justify-items-start gap-2 rounded-xl border
          border-sky-lighter bg-sky-white p-5 wrap-anywhere
        "
      >
        {#if profile.coverImageUrl}
          <img
            src={profile.coverImageUrl}
            alt=""
            class="aspect-3/1 w-full rounded-lg object-cover"
          />
        {/if}
        {#if profile.imageUrl}<img
            src={profile.imageUrl}
            alt=""
            class="size-16 rounded-lg object-cover"
          />{/if}
        <div class="flex max-w-full items-center gap-2">
          <bdi>{profile.organizationHandle}</bdi>
          <AbuseMenu
            target={{
              kind: "organization",
              organizationSlugId: profile.organizationSlugId,
              organizationHandle: profile.organizationHandle,
              field: "other",
            }}
            displayedText={[
              profile.displayName,
              profile.description,
              profile.websiteUrl,
            ].join("\n")}
          />
        </div>
        {#if profile.description}<p dir="auto">{profile.description}</p>{/if}
        {#if profile.websiteUrl}<Button
            variant="unstyled"
            dir="ltr"
            class="max-w-full text-primary-base underline"
            href={profile.websiteUrl}
            rel="noopener noreferrer"
            target="_blank">{profile.websiteUrl}</Button
          >{/if}
        {#if session.userId && permission.data && (!permission.isError || isTransientReadFailure(permission.error))}
          <Button
            href={profileHref(profile.organizationSlugId)}
            size="control"
            class="max-w-full"
            variant="outline"
          >
            <span class="whitespace-normal">{m.org_profile_edit()}</span>
          </Button>
        {/if}
        {#if session.userId && permission.isError}
          <p role="status">{m.authoring_action_failed()}</p>
          <Button
            variant="neutral"
            loading={permission.isFetching}
            onclick={() => void permission.refetch()}>{m.auth_retry()}</Button
          >
        {/if}
      </header>
      <h2 class="text-lg font-semibold"
        >{m.explore_public_projects()} ({formatExactAmount(
          profile.projectCount,
        )})</h2
      >
    {/if}
    <CollectionToolbar
      label={organizationHandle
        ? m.explore_org_search()
        : m.explore_search_organizations()}
      searchSubmit={{ label: m.explore_search(), onsubmit: submit }}
      bind:query={draft}
      layout={layout.value}
      onlayoutchange={layout.set}
    />
    {#if result.isPending}
      <p class="sr-only" role="status">{m.project_create_options_loading()}</p>
      <Skeleton class="h-24 w-full" />
    {/if}
    {#if first}
      {#if organizations.length}
        <ExploreOrganizations {organizations} layout={layout.value} />
      {/if}
      {#if projects.length}
        <ul
          class={layout.value === "grid"
            ? `
              grid gap-3
              md:grid-cols-2
            `
            : "grid gap-2"}
        >
          {#each projects as project (project.publicSlug)}
            <li
              class="
                min-w-0 rounded-xl border border-sky-lighter p-4 wrap-anywhere
              "
            >
              <Button
                variant="unstyled"
                class="text-primary-base underline"
                href={participantProjectHref(project.publicSlug)}
                ><bdi>{project.title}</bdi></Button
              >
              <AbuseMenu
                target={{
                  kind: "project",
                  projectAddress: project.publicSlug,
                  sourceVersion: project.sourceVersion,
                  field: "other",
                }}
                displayedText={[project.title, project.description].join("\n")}
              />
              {#if project.description}<p dir="auto">{project.description}</p
                >{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if !projects.length && !organizations.length && !result.hasNextPage && !failed}
        <p role="status"
          >{profile
            ? search
              ? m.project_create_search_empty()
              : m.explore_org_empty()
            : m.explore_no_organizations()}</p
        >
      {/if}
    {/if}
  {/if}
  {#if failed}
    <p role="status">{m.authoring_action_failed()}</p>
  {/if}
  {#if failed && !result.isFetchNextPageError}
    <Button
      variant="neutral"
      loading={result.isFetching}
      onclick={() => void result.refetch()}>{m.auth_retry()}</Button
    >
  {:else if !unavailable}
    <InfiniteScroll
      more={result.hasNextPage}
      busy={result.isFetching}
      failed={result.isFetchNextPageError}
      {loadMore}
      onmanual={(event: MouseEvent) =>
        void loadMoreLinks({ event, load: loadMore })}
    />
  {/if}
</div>
