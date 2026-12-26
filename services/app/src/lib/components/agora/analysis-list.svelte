<script lang="ts" generics="T">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchField from "$ui/shared/search-field.svelte";

  import { createAnalysisSearch } from "./analysis-list.js";
  import { analysisListReading } from "./analysis-navigation.js";

  let {
    rows,
    text,
    compact,
    controls,
    filtered = false,
    resetKey,
    disclosure,
    empty,
    children,
  }: {
    rows: readonly T[];
    text: (row: T) => string | null | undefined;
    compact: boolean;
    controls?: Snippet;
    filtered?: boolean;
    resetKey?: string;
    disclosure?: { initialCount: number; label: string };
    empty?: Snippet;
    children: Snippet<[readonly T[]]>;
  } = $props();

  const resultsId = $props.id();
  const pageSize = 20;
  let input = $state.raw<HTMLInputElement | null>(null);
  const getReading = analysisListReading();
  const reading = $derived(getReading(compact));
  const query = $derived(compact ? "" : reading.search.trim());
  const findRows = $derived(createAnalysisSearch({ rows, text }));
  const filteredRows = $derived(query ? findRows(query) : rows);
  const browsing = $derived(query ? undefined : disclosure);
  const depth = $derived(browsing ? reading.browsing : reading.expanded);
  const saved = $derived(depth?.resetKey === resetKey ? depth : undefined);
  const collapsed = $derived(
    saved && "revealed" in saved && saved.revealed ? undefined : browsing,
  );
  const count = $derived(collapsed?.initialCount ?? filteredRows.length);
  const page = $derived({
    query,
    resetKey,
    limit: saved?.limit ?? pageSize,
  });
  const visible = $derived(
    filteredRows.slice(0, Math.min(count, compact ? 3 : page.limit)),
  );

  function setSearch(value: string) {
    if (value.trim() !== query) reading.expanded = undefined;
    reading.search = value;
  }

  function loadMore(reveal = false) {
    if (!reveal && visible.length >= count) return;
    if (browsing) {
      reading.browsing = {
        resetKey,
        limit: visible.length + pageSize,
        revealed: reveal || !collapsed,
      };
      return;
    }
    reading.expanded = { resetKey, limit: page.limit + pageSize };
  }

  async function loadManually({
    event,
    reveal = false,
  }: {
    event: MouseEvent;
    reveal?: boolean;
  }) {
    const firstNew = visible.length;
    const focused = event.currentTarget === document.activeElement;
    loadMore(reveal);
    if (!focused) return;
    await tick();
    const results = document.getElementById(resultsId);
    const checkbox = results?.querySelectorAll<
      HTMLInputElement | HTMLButtonElement
    >(
      'ol > li :is(button[role="checkbox"], input[type="checkbox"]):not([aria-hidden="true"])',
    )[firstNew];
    if (checkbox && !checkbox.disabled) {
      checkbox.focus();
      return;
    }
    const row =
      checkbox?.closest("li") ??
      results?.querySelectorAll<HTMLElement>("ol > li, article")[firstNew] ??
      results?.querySelectorAll<HTMLButtonElement>(
        'div > button[aria-haspopup="dialog"]:first-child',
      )[firstNew];
    if (!row) return;
    if (!row.hasAttribute("tabindex") && !(row instanceof HTMLButtonElement))
      row.tabIndex = -1;
    row.focus();
  }
</script>

<div class="grid min-w-0 gap-3">
  {#if !compact}
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      <div
        class="relative min-w-0 flex-[1_1_12rem] [--search-field-width:100%]"
      >
        <SearchField
          label={m.analysis_list_search()}
          bind:value={() => reading.search, setSearch}
          bind:ref={input}
          aria-controls={resultsId}
          class="
            pe-7
            [&::-webkit-search-cancel-button]:hidden
          "
        />
        {#if reading.search}
          <Button
            variant="quiet"
            size="icon"
            class="absolute inset-e-px top-px"
            aria-label={m.org_public_clear_search()}
            onclick={() => {
              setSearch("");
              input?.focus();
            }}
          >
            <span class="icon-[lucide--x] size-4" aria-hidden="true"></span>
          </Button>
        {/if}
      </div>
      {@render controls?.()}
      <p role="status" class="text-sm text-ink-light tabular-nums">
        {m.analysis_list_count({
          count: formatExactAmount(count),
        })}
      </p>
    </div>
  {/if}
  <div id={resultsId} class="grid min-w-0 gap-2">
    {#if !filteredRows.length && (query || filtered)}
      <p class="text-sm text-ink-base">{m.analysis_list_empty()}</p>
    {:else}
      {#if empty && (!filteredRows.length || browsing?.initialCount === 0)}
        {@render empty()}
      {/if}
      {#if filteredRows.length || !empty}
        {@render children(visible)}
      {/if}
    {/if}
  </div>
  {#if !compact && visible.length < count}
    {#key page}
      <InfiniteScroll
        more
        busy={false}
        loadingMore={false}
        failed={false}
        {loadMore}
        onmanual={(event: MouseEvent) => loadManually({ event })}
      />
    {/key}
  {:else if !compact && collapsed && collapsed.initialCount < rows.length}
    <Button
      class="max-w-full justify-self-center whitespace-normal"
      variant="secondary"
      size="control"
      aria-controls={resultsId}
      onclick={(event: MouseEvent) => loadManually({ event, reveal: true })}
      >{collapsed.label}</Button
    >
  {/if}
</div>
