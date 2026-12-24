<script lang="ts" generics="Item extends SelectItem">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import SearchField from "./search-field.svelte";
  import {
    createSelectionSearch,
    shouldShowSelectionSearch,
  } from "./selection.js";
  import { selectionClasses } from "./selection-classes.js";
  import type { SelectItem } from "./view-types.js";

  type Props = {
    items: readonly Item[];
    noResultsLabel?: string;
    option: Snippet<[Item]>;
  } & (
    | { mode: "inline"; label: string; viewport?: never; query?: never }
    | {
        mode: "external";
        query: string;
        viewport: Snippet<[Snippet, boolean]>;
        label?: never;
      }
  );
  let props: Props = $props();
  const resultsId = $props.id();
  let query = $state("");
  const inlineSearch = $derived(
    props.mode === "inline" && shouldShowSelectionSearch(props.items.length),
  );
  const queryText = $derived(
    props.mode === "external" ? props.query : inlineSearch ? query : "",
  );
  const searchItems = $derived(createSelectionSearch(props.items));
  const visible = $derived(
    queryText.trim() ? searchItems(queryText) : props.items,
  );
  function enterResults(event: KeyboardEvent) {
    if (
      event.key !== "ArrowDown" ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    // In-place search navigates native links/actions. An external combobox
    // instead owns its active descendant and keeps keyboard focus in its input.
    const first = document
      .getElementById(resultsId)
      ?.querySelector<HTMLElement>(
        "a[href]:not([aria-disabled=true]), button:enabled:not([aria-disabled=true])",
      );
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

{#snippet options()}
  {#each visible as item (item.value)}
    {@render props.option(item)}
  {:else}
    <p class={selectionClasses.status} role="status">
      {props.items.length || queryText.trim()
        ? (props.noResultsLabel ?? m.selector_no_results())
        : m.selector_empty()}
    </p>
  {/each}
{/snippet}

{#if props.mode === "external"}
  {@render props.viewport(options, visible.length > 0)}
{:else}
  {#if inlineSearch}
    <div
      class="
        shrink-0 px-2.5 pb-2 [--search-field-width:100%]
        [@media(max-height:360px)]:pb-1
      "
    >
      <SearchField
        label={props.label}
        aria-controls={resultsId}
        bind:value={query}
        onkeydown={enterResults}
      />
    </div>
  {/if}
  <div id={resultsId} class="min-h-11 overflow-y-auto overscroll-contain"
    >{@render options()}</div
  >
{/if}
