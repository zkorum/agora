<script lang="ts" generics="Value extends string">
  import { RadioGroup } from "bits-ui";

  import { formatAmount } from "$logic/shared/format-amount.js";

  import type { SegmentedControlProps } from "./view-types.js";
  let {
    label,
    items,
    value,
    onchange,
    appearance = "pill",
    disabled = false,
    rootProps = {},
    ref = $bindable(null),
    itemContent,
  }: SegmentedControlProps<Value> = $props();

  function select(next: string) {
    if (disabled || rootProps.readonly || next === value) return;
    const item = items.find((item) => item.value === next);
    if (item && !item.disabled) onchange(item.value);
  }
</script>

<RadioGroup.Root
  orientation={appearance === "list" ? "vertical" : "horizontal"}
  {...rootProps}
  bind:ref
  {disabled}
  bind:value={() => value, select}
  aria-label={label}
  class={[
    appearance !== "unstyled" &&
      appearance !== "stretch" &&
      appearance !== "list" &&
      "flex w-fit max-w-full flex-wrap items-center",
    appearance === "list" &&
      `
        flex w-full min-w-0 flex-col divide-y divide-sky-lighter overflow-hidden
        rounded-xl border border-sky-light
      `,
    appearance === "stretch" &&
      "flex w-full items-stretch rounded-full bg-sky-lighter p-0.5",
    appearance === "underline" && "min-w-0 border-b border-sky-lighter",
    appearance === "pill" && "gap-1 rounded-full bg-sky-lighter p-0.75",
    appearance === "icon" &&
      "gap-0.5 rounded-lg border border-sky-lighter bg-sky-white p-1",
    rootProps.class,
  ]}
>
  {#each items as item (item.value)}
    <RadioGroup.Item
      value={item.value}
      disabled={item.disabled}
      title={appearance === "icon" ? item.label : undefined}
      aria-label={appearance === "icon" ? item.label : undefined}
      class={[
        `
          inline-flex cursor-pointer items-center text-sm
          focus-visible:outline-3 focus-visible:outline-primary-light
          disabled:cursor-not-allowed disabled:opacity-60
        `,
        appearance === "list"
          ? `
            min-h-11 w-full justify-start gap-3 px-4 py-2.5 text-start
            wrap-anywhere whitespace-normal text-ink-dark
            before:size-4 before:shrink-0 before:rounded-full before:border-2
            before:border-ink-light before:bg-clip-content before:p-0.5
            focus-visible:-outline-offset-3
            aria-checked:bg-ink-dark/5
            aria-checked:before:border-ink-dark aria-checked:before:bg-ink-dark
            enabled:aria-[checked=false]:hover:bg-sky-lightest
          `
          : `
            justify-center gap-1.75 text-ink-light
            focus-visible:outline-offset-2
          `,
        appearance === "stretch" &&
          `
            min-h-9 flex-1 rounded-full px-2 text-base
            aria-checked:bg-sky-white aria-checked:text-ink-dark
            aria-checked:shadow-sm
          `,
        appearance === "icon" &&
          `
            size-8 rounded-sm
            hover:bg-sky-lightest
            aria-checked:bg-sky-lightest aria-checked:text-ink-dark
            pointer-coarse:size-11
          `,
        appearance === "underline" &&
          `
            min-h-11 max-w-full flex-wrap border-b-2 border-transparent px-2.5
            py-2 wrap-anywhere whitespace-normal
            hover:text-ink-darker
            aria-checked:border-current aria-checked:text-ink-darker
          `,
        appearance === "pill" &&
          `
            rounded-full bg-transparent px-4.5 py-2.25
            aria-checked:bg-sky-white aria-checked:text-ink-dark
            aria-checked:shadow-[0_1px_3px_#33323808]
            max-md:px-3
          `,
      ]}
      >{#if itemContent}{@render itemContent(
          item,
        )}{:else}{item.label}{#if item.count !== undefined}<span
            class="rounded-sm bg-sky-lighter px-1 text-[11px] text-ink-light"
            >{formatAmount(item.count)}</span
          >{/if}{/if}</RadioGroup.Item
    >
  {/each}
</RadioGroup.Root>
