<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import Select from "$ui/shared/select.svelte";

  import type { Comparison } from "./vote-breakdown.js";
  let {
    items,
    selected,
    presentation,
    onchange,
  }: {
    items: readonly { value: Comparison; label: string }[];
    selected: Comparison;
    presentation: "arrows" | "compact" | "select" | "segments";
    onchange: (value: Comparison) => void;
  } = $props();
  const index = $derived(items.findIndex((item) => item.value === selected));
  function choose(value: string | undefined) {
    const option = items.find((item) => item.value === value);
    if (option) onchange(option.value);
  }
</script>

{#snippet arrow(step: -1 | 1)}
  {@const target = items[(index + step + items.length) % items.length]}
  {#if target}
    <Button
      variant="unstyled"
      class={[
        `
          grid shrink-0 cursor-pointer place-items-center rounded-full
          text-ink-dark
          hover:bg-sky-lighter
          focus-visible:outline-2 focus-visible:outline-primary-base
          pointer-coarse:relative
          pointer-coarse:before:absolute pointer-coarse:before:size-10
        `,
        presentation === "compact"
          ? "size-6"
          : `
            size-7
            @max-[15rem]/report:max-w-[24px]
          `,
      ]}
      aria-label={step === -1
        ? m.polis_analysis_prev_scope({ scope: target.label })
        : m.polis_analysis_next_scope({ scope: target.label })}
      onclick={() => {
        onchange(target.value);
      }}
    >
      <span
        aria-hidden="true"
        class={[
          `
            size-4
            rtl:-scale-x-100
          `,
          step === -1
            ? "icon-[lucide--chevron-left]"
            : "icon-[lucide--chevron-right]",
        ]}
      ></span>
    </Button>
  {/if}
{/snippet}
{#if presentation === "select"}
  <Select
    type="single"
    {items}
    value={selected}
    dir={getTextDirection()}
    placeholder={m.polis_analysis_scope()}
    triggerProps={{ "aria-label": m.polis_analysis_scope() }}
    triggerClass="max-w-full"
    onValueChange={choose}
  />
{:else if presentation === "segments"}
  <SegmentedControl
    label={m.polis_analysis_scope()}
    rootProps={{ dir: getTextDirection() }}
    {items}
    value={selected}
    {onchange}
  />
{:else}
  <div
    role="group"
    aria-label={m.polis_analysis_scope()}
    class="flex min-w-0 items-center gap-0.5"
  >
    {@render arrow(-1)}
    <span
      aria-live="polite"
      title={items[index]?.label}
      class={[
        "min-w-0 text-center font-medium text-ink-dark",
        presentation === "compact"
          ? "truncate text-[.8rem]/[1.1]"
          : `
            text-[.85rem]/[1.2] text-balance
            @max-[21rem]/report:text-[.8rem]
          `,
      ]}>{items[index]?.label}</span
    >
    {@render arrow(1)}
  </div>
{/if}
