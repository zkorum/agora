<script lang="ts" generics="Filter extends string">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";

  import Icon from "./icon.svelte";
  import SearchField from "./search-field.svelte";
  import SearchForm from "./search-form.svelte";
  import SegmentedControl from "./segmented-control.svelte";
  import Select from "./select.svelte";
  import type {
    CollectionToolbarProps,
    SegmentedControlItem,
  } from "./view-types.js";

  let {
    label,
    hideLayout = false,
    searchSubmit,
    searchRef = $bindable(null),
    query = $bindable(""),
    filter = $bindable(),
    filters = [],
    dir = getTextDirection(),
    layout,
    onlayoutchange,
  }: CollectionToolbarProps<Filter> = $props();
</script>

<div
  class="
    @container/collection-toolbar flex min-w-0 flex-wrap items-center
    justify-between gap-3
    max-sm:[--search-field-width:100%]
  "
>
  {#if searchSubmit}
    <SearchForm
      {label}
      bind:value={query}
      bind:ref={searchRef}
      submitLabel={searchSubmit.label}
      onsubmit={searchSubmit.onsubmit}
    />
  {:else}
    <SearchField {label} bind:value={query} bind:ref={searchRef} />
  {/if}
  {#if filters.length || !hideLayout}
    <div
      class="
        flex max-w-full flex-wrap items-center gap-2
        sm:gap-3
      "
    >
      {#if filters.length}
        <Select
          type="single"
          items={filters}
          {dir}
          value={filter ?? filters[0]?.value}
          onValueChange={(next: Filter | undefined) => {
            if (next) filter = next;
          }}
          placeholder={m.collection_filter()}
          triggerProps={{ "aria-label": m.collection_filter() }}
          triggerClass="min-h-10.5 sm:min-w-40"
        >
          {#snippet leading()}<span
              class="icon-[lucide--list-filter] size-4"
              aria-hidden="true"
            ></span>{/snippet}
        </Select>
      {/if}
      {#if !hideLayout}
        <SegmentedControl
          appearance="icon"
          rootProps={{ dir }}
          value={layout}
          label={m.collection_layout()}
          items={[
            { value: "grid", label: m.collection_grid() },
            { value: "list", label: m.collection_list() },
          ]}
          onchange={(next: string) => {
            if (next === "grid" || next === "list") onlayoutchange(next);
          }}
        >
          {#snippet itemContent(item: SegmentedControlItem)}<Icon
              name={item.value === "grid" ? "grid" : "list"}
              size={20}
            />{/snippet}
        </SegmentedControl>
      {/if}
    </div>
  {/if}
</div>
