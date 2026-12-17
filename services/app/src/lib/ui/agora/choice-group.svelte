<script lang="ts">
  import { RadioGroup } from "bits-ui";

  import ChoiceCard from "./choice-card.svelte";
  import type { ChoiceGroupProps } from "./view-types.js";

  let {
    label,
    items,
    selected,
    onselect,
    onread,
    detailsHeader,
    disabled = false,
    clearOnly = false,
    rootProps = {},
    ref = $bindable(null),
  }: ChoiceGroupProps = $props();

  function clearSelection() {
    onselect(undefined);
  }
</script>

<div class="@container/choices">
  <RadioGroup.Root
    orientation={onread ? "vertical" : "horizontal"}
    {...rootProps}
    bind:ref
    aria-label={label}
    bind:value={() => selected ?? "", onselect}
    class={[
      `
        grid grid-cols-1 gap-3
        compact-ballot:gap-2
      `,
      !onread && "@md/choices:grid-cols-2",
      rootProps.class,
    ]}
  >
    <!-- A disabled radiogroup also disables its disclosure and reader buttons
         for assistive technology. Only voting is unavailable. -->
    {#each items as item (item.value)}
      <ChoiceCard
        {item}
        disabled={disabled || (clearOnly && selected !== item.value)}
        {onread}
        {detailsHeader}
        onclear={selected === item.value && !disabled && !rootProps.readonly
          ? clearSelection
          : undefined}
      />
    {/each}
  </RadioGroup.Root>
</div>
