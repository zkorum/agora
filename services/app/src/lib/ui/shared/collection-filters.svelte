<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";

  import Button from "./button.svelte";
  import Chip from "./chip.svelte";
  import type { CollectionFilter } from "./collection-filter.js";
  import Popover from "./popover.svelte";
  import SegmentedControl from "./segmented-control.svelte";

  let {
    filters,
    dir = getTextDirection(),
  }: {
    filters: readonly CollectionFilter[];
    dir?: "rtl" | "ltr";
  } = $props();

  let open = $state(false);
  let triggerRef = $state.raw<HTMLButtonElement | null>(null);
  let closeRef = $state.raw<HTMLButtonElement | null>(null);
  const active = $derived(
    filters.flatMap((filter) =>
      filter.activeLabel === undefined
        ? []
        : [{ filter, name: filter.activeLabel }],
    ),
  );

  function clear() {
    closeRef?.focus();
    for (const filter of filters) filter.reset();
  }
</script>

{#if filters.length}
  <Popover
    raised
    bind:open
    bind:triggerRef
    label={m.collection_filters()}
    triggerProps={{
      dir,
      class: "max-w-full min-h-10.5 pointer-coarse:min-h-11",
    }}
    contentProps={{ dir, class: "flex w-80 flex-col overscroll-contain" }}
  >
    {#snippet trigger()}
      <span
        class="icon-[lucide--list-filter] size-4 shrink-0"
        aria-hidden="true"
      ></span>
      <span class="wrap-anywhere whitespace-normal"
        >{m.collection_filters()}</span
      >
      {#if active.length}
        <span class="rounded-full bg-sky-lighter px-1.5 text-xs text-ink-dark">
          {formatExactAmount(active.length)}
        </span>
      {/if}
      <span
        class={[
          "icon-[lucide--chevron-down] size-4 shrink-0",
          open && "rotate-180",
        ]}
        aria-hidden="true"
      ></span>
    {/snippet}
    <div class="flex items-center justify-between gap-2 p-2">
      <Button
        variant="quiet"
        size="control"
        class="pointer-coarse:min-h-11"
        disabled={!active.some(({ filter }) => !filter.disabled)}
        onclick={clear}
      >
        <span class="wrap-anywhere whitespace-normal">{m.selector_clear()}</span
        >
      </Button>
      <Button
        bind:ref={closeRef}
        variant="quiet"
        size="icon"
        class="pointer-coarse:size-11"
        aria-label={m.workspace_dialog_close()}
        onclick={() => (open = false)}
      >
        <span class="icon-[lucide--x] size-5" aria-hidden="true"></span>
      </Button>
    </div>
    <div class="grid gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
      {#each filters as filter (filter.label)}
        <div class="min-w-0">
          <h3 class="mb-1.5 text-sm font-medium wrap-anywhere"
            >{filter.label}</h3
          >
          <SegmentedControl
            appearance="list"
            rootProps={{ dir }}
            label={filter.label}
            items={filter.items}
            value={filter.value}
            disabled={filter.disabled}
            onchange={filter.onchange}
          />
        </div>
      {/each}
    </div>
  </Popover>
{/if}

{#if active.length}
  <div {dir} class="order-last flex min-w-0 basis-full flex-wrap gap-2">
    {#each active as { filter, name } (filter.label)}
      <Button
        variant="unstyled"
        class="
          group inline-flex max-w-full cursor-pointer items-center rounded-chip
          text-start
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
          disabled:cursor-not-allowed disabled:opacity-60
          pointer-coarse:min-h-11
        "
        aria-label={m.selector_remove_selection({ name })}
        disabled={filter.disabled}
        onclick={() => {
          filter.reset();
          triggerRef?.focus();
        }}
      >
        <Chip
          variant="tinted"
          class="
            max-w-full
            group-hover:bg-primary-lighter
          "
        >
          <span class="leading-5 wrap-anywhere">{name}</span>
          <span class="icon-[lucide--x] size-4 shrink-0" aria-hidden="true"
          ></span>
        </Chip>
      </Button>
    {/each}
  </div>
{/if}
