<script lang="ts" generics="Value extends string">
  import Button from "./button.svelte";
  import FieldLabel from "./field-label.svelte";
  import Icon from "./icon.svelte";
  import SegmentedControl from "./segmented-control.svelte";
  import type { SegmentedControlItem } from "./view-types.js";

  let {
    label,
    items,
    automatic,
    value,
    disabled = false,
    onValueChange,
  }: {
    label: string;
    items: readonly { value: Value; label: string; class: string }[];
    automatic?: { value: Value; label: string };
    value: Value | undefined;
    disabled?: boolean;
    onValueChange: (value: Value) => void;
  } = $props();

  function option(key: string) {
    return items.find((item) => item.value === key);
  }

  function select(key: string) {
    const item = option(key);
    if (item && !disabled) onValueChange(item.value);
  }
</script>

<div class="@container grid min-w-0 gap-3">
  <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
    <FieldLabel text={label} />
    {#if automatic}
      {@const auto = automatic}
      <Button
        type="button"
        variant="unstyled"
        class="
          inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1.5
          rounded-full border border-sky-lighter px-3 py-1 text-sm font-medium
          wrap-anywhere text-ink-light
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
          enabled:hover:bg-primary-lightest
          disabled:cursor-not-allowed disabled:opacity-60
          aria-pressed:border-primary-light aria-pressed:bg-primary-lightest
          aria-pressed:text-primary-dark
          motion-safe:transition-colors
        "
        aria-pressed={value === auto.value}
        {disabled}
        onclick={() => {
          onValueChange(auto.value);
        }}
      >
        {#if value === auto.value}
          <Icon name="check" size={16} />
        {:else}
          <span
            class="icon-[lucide--sparkles] size-4 shrink-0"
            aria-hidden="true"
          ></span>
        {/if}
        {auto.label}
      </Button>
    {/if}
  </div>
  <SegmentedControl
    {label}
    {items}
    {disabled}
    value={value === automatic?.value ? "" : (value ?? "")}
    onchange={select}
    appearance="unstyled"
    rootProps={{
      class:
        "grid grid-cols-2 gap-3 @2xs:grid-cols-3 [&>button]:min-w-0 [&>button]:items-start [&>button]:rounded-xl",
    }}
  >
    {#snippet itemContent(item: SegmentedControlItem)}
      {@const selected = item.value === value}
      <span class="grid w-full min-w-0 gap-1.5 text-center">
        <span
          aria-hidden="true"
          class={[
            `
              relative block h-12 rounded-xl ring-inset
              motion-safe:transition-shadow
              @sm:h-14
            `,
            option(item.value)?.class,
            selected ? "ring-2 ring-primary-base" : "ring-1 ring-ink-dark/5",
            !disabled && !selected && "hover:ring-primary-light",
          ]}
        >
          {#if selected}
            <span
              class="
                absolute inset-e-2 top-2 grid size-5 place-items-center
                rounded-full bg-primary-base text-sky-white
              "
            >
              <Icon name="check" size={14} />
            </span>
          {/if}
        </span>
        <span
          class={[
            "text-sm/5 wrap-anywhere",
            selected ? "font-semibold text-primary-dark" : "text-ink-base",
          ]}>{item.label}</span
        >
      </span>
    {/snippet}
  </SegmentedControl>
</div>
