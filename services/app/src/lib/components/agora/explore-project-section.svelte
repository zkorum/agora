<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { navigating } from "$app/state";
  import { isSameTabClick } from "$components/agora/organization-navigation.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import DirectorySkeleton from "$ui/agora/directory-skeleton.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import CollectionReading from "./collection-reading.svelte";
  import type { exploreProjectRows } from "./explore-project-rows.js";
  import ParticipantProjectCollection from "./participant-project-collection.svelte";

  let {
    title,
    rows,
    layout,
    pending,
    failed,
    busy,
    loadingMore = false,
    interactive,
    retry,
    refresh,
    readScope,
    loadMore,
    viewAll,
    showWeekly = false,
    showHeading = true,
    showEmpty = true,
    autoLoad = false,
  }: {
    title: string;
    rows: ReturnType<typeof exploreProjectRows>;
    layout: "grid" | "list";
    pending: boolean;
    failed: boolean;
    busy: boolean;
    loadingMore?: boolean;
    interactive: boolean;
    retry: () => Promise<string | undefined>;
    refresh: () => Promise<{ isError: boolean }>;
    readScope: string;
    loadMore?: () => Promise<string | undefined>;
    viewAll?: { href: string; follow: (main: HTMLElement | null) => void };
    showWeekly?: boolean;
    showHeading?: boolean;
    showEmpty?: boolean;
    autoLoad?: boolean;
  } = $props();

  let section: HTMLElement | undefined;

  async function loadWithFocus(load: () => Promise<string | undefined>) {
    const button = document.activeElement;
    const href = await load();
    if (!href) return;
    await tick();
    if (
      document.activeElement !== button &&
      document.activeElement !== document.body
    )
      return;
    section
      ?.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)
      ?.focus();
  }
</script>

<section
  bind:this={section}
  class="grid min-w-0 gap-3"
  aria-label={title}
  aria-busy={pending || loadingMore}
>
  {#if showHeading}
    <h2 class="text-lg font-semibold">
      {#if viewAll}
        <a
          href={viewAll.href}
          onclick={(event) => {
            if (!isSameTabClick(event)) return;
            event.preventDefault();
            viewAll.follow(event.currentTarget.closest("main"));
          }}
          class="
            group flex items-baseline justify-between gap-3 text-ink-dark
            no-underline
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-primary-base
          "
        >
          <span class="min-w-0 wrap-anywhere">{title}</span>
          <span
            class="
              inline-flex shrink-0 items-center gap-1 text-sm font-medium
              text-ink-light
            "
          >
            <span class="group-hover:underline">{m.explore_view_all()}</span>
            <Icon name="chevronForward" size={14} />
          </span>
        </a>
      {:else}
        {title}
      {/if}
    </h2>
  {/if}
  {#if rows.length}
    <ParticipantProjectCollection {rows} {layout} {showWeekly}>
      {#snippet reading(
        row: (typeof rows)[number],
        renderText: CollectionTextSnippet,
      )}
        <CollectionReading
          text={{
            title: row.project.title,
            bodyPlainText: row.project.description,
          }}
          translation={row.translation}
          subject={{ kind: "project", projectAddress: row.project.id }}
          locale={getDisplayLocale()}
          {readScope}
          {refresh}
          {renderText}
        />
      {/snippet}
    </ParticipantProjectCollection>
  {:else if pending}
    <DirectorySkeleton view="compact-projects" {layout} />
  {:else if !failed && showEmpty}
    <p role="status" class="text-ink-light">{m.project_create_search_empty()}</p
    >
  {/if}
  {#if failed}
    <ReadRetry
      message={m.authoring_action_failed()}
      loading={busy}
      disabled={!interactive}
      retry={() => void loadWithFocus(retry)}
    />
  {:else if interactive && loadMore}
    <InfiniteScroll
      more
      {busy}
      {loadingMore}
      {failed}
      auto={autoLoad && !navigating.to}
      loadMore={() => void loadMore()}
      onmanual={() => void loadWithFocus(loadMore)}
    />
  {/if}
</section>
