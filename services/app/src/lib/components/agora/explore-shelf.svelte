<script lang="ts">
  import { onMount, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import {
    exploreOrganizationHref,
    type ExplorePreviewSize,
    type ExploreShelf,
    exploreShelfHref,
  } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import {
    type exploreDirectory,
    exploreMatches,
    shelfPageLimit,
    shelfTitle,
    shelfWindow,
  } from "./explore-directory.js";
  import ExploreOrganizations from "./explore-organizations.svelte";
  import ParticipantProjectCollection from "./participant-project-collection.svelte";

  let {
    shelf,
    directory,
    previewSize,
    full,
    layout,
    organizationQuery = "",
  }: {
    shelf: ExploreShelf;
    directory: ReturnType<typeof exploreDirectory>;
    previewSize: ExplorePreviewSize;
    full: boolean;
    layout: "grid" | "list";
    organizationQuery?: string;
  } = $props();
  const pages = $derived(page.state.exploreShelf?.pages ?? 1);
  const limit = $derived(full ? shelfPageLimit(pages) : previewSize);
  const organizations = $derived.by(() => {
    if (!organizationQuery.trim()) return directory.organizations;
    const matches = exploreMatches(organizationQuery);
    return directory.organizations.filter((org) => matches(org.name));
  });
  const visible = $derived(
    shelf === "organizations"
      ? {
          kind: "organizations" as const,
          ...shelfWindow({ items: organizations, limit }),
        }
      : {
          kind: "projects" as const,
          ...shelfWindow({ items: directory.shelves[shelf], limit }),
        },
  );
  const title = $derived(shelfTitle[shelf]());
  const total = $derived(
    shelf === "organizations"
      ? organizations.length
      : directory.shelves[shelf].length,
  );
  let autoLoad = $state(false);
  onMount(() => {
    autoLoad = typeof IntersectionObserver === "function";
  });

  async function appendPage() {
    await goto((page.shallow?.url ?? page.url).href, {
      shallow: true,
      replace: true,
      // The pane's scroll snapshot may point beyond the first page on reload.
      persistState: true,
      state: {
        ...page.state,
        exploreShelf: {
          top: 0,
          ...page.state.exploreShelf,
          shelf,
          pages: pages + 1,
        },
      },
    });
  }

  function observeEnd(marker: HTMLElement) {
    // Re-arm for each filtered window, including when a short page does not
    // move the marker outside the pane. Never race a pending navigation.
    const observed = visible;
    if (navigating.to || !observed.hasMore) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          !active ||
          observed !== visible ||
          navigating.to ||
          !entries.some((entry) => entry.isIntersecting)
        )
          return;
        active = false;
        observer.disconnect();
        void appendPage();
      },
      { root: marker.closest("main"), rootMargin: "0px 0px 96px 0px" },
    );
    observer.observe(marker);
    return () => {
      active = false;
      observer.disconnect();
    };
  }

  async function loadManually(
    event: MouseEvent & { currentTarget: HTMLButtonElement },
  ) {
    if (!visible.hasMore || navigating.to) return;
    const container = event.currentTarget.closest("section");
    const next =
      shelf === "organizations"
        ? organizations[limit]
        : directory.shelves[shelf][limit];
    const href =
      "organizationSlug" in next
        ? exploreOrganizationHref(next.organizationSlug)
        : next.href;
    await appendPage();
    await tick();
    container
      ?.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)
      ?.focus();
  }
</script>

{#if visible.items.length || full}
  <section class="grid min-w-0 gap-3" aria-label={title}>
    {#if !full}
      <h2 class="text-lg font-semibold">
        {#if visible.hasMore}
          <a
            href={exploreShelfHref({ shelf, previewSize })}
            class="
              group flex items-baseline justify-between gap-3 bg-transparent
              text-start text-ink-dark no-underline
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
              <span class="group-hover:underline">{m.explore_view_all()}</span
              ><Icon name="chevronForward" size={14} /></span
            >
          </a>
        {:else}{title}{/if}
      </h2>
    {/if}
    {#if !visible.items.length}<p role="status"
        >{shelf === "organizations" && organizationQuery.trim()
          ? m.explore_no_organizations()
          : m.project_create_search_empty()}</p
      >
    {:else if visible.kind === "organizations"}
      <ExploreOrganizations organizations={visible.items} {layout} />
    {:else}
      <ParticipantProjectCollection
        rows={visible.items}
        {layout}
        showWeekly={shelf === "active"}
      />
    {/if}
    {#if full && total}
      <p class="sr-only" role="status"
        >{m.explore_results_shown({
          shown: formatExactAmount(visible.items.length),
          total: formatExactAmount(total),
        })}</p
      >
      {#if visible.hasMore}
        {#if autoLoad}
          <div class="h-px" aria-hidden="true" {@attach observeEnd}></div>
        {:else}
          <Button
            variant="neutral"
            size="control"
            class="justify-self-center"
            onclick={loadManually}>{m.explore_load_more()}</Button
          >
        {/if}
      {/if}
    {/if}
  </section>
{/if}
