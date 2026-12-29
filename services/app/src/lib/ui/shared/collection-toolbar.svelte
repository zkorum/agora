<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";

  import CollectionFilters from "./collection-filters.svelte";
  import Icon from "./icon.svelte";
  import SearchField from "./search-field.svelte";
  import SearchForm from "./search-form.svelte";
  import SegmentedControl from "./segmented-control.svelte";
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
    filters = [],
    dir = getTextDirection(),
    layout,
    onlayoutchange,
  }: CollectionToolbarProps = $props();
</script>

<div
  {dir}
  class="
    @container/collection-toolbar flex min-w-0 flex-wrap items-center gap-2
    max-sm:[--search-field-width:100%]
    sm:gap-3
  "
>
  <div
    class="
      me-auto max-w-full min-w-0
      max-sm:w-full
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
  </div>
  <CollectionFilters {filters} {dir} />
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
      onchange={onlayoutchange}
    >
      {#snippet itemContent(item: SegmentedControlItem<typeof layout>)}
        <Icon name={item.value} size={20} />
      {/snippet}
    </SegmentedControl>
  {/if}
</div>
