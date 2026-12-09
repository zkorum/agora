<script lang="ts">
  import Button from "./button.svelte";
  import Icon from "./icon.svelte";
  import type { ButtonNativeProps } from "./view-types.js";

  let {
    label,
    iconOnly = false,
    ref = $bindable(null),
    id,
    onclick,
  }: Pick<ButtonNativeProps, "id" | "ref"> & {
    label: string;
    iconOnly?: boolean;
    onclick: NonNullable<ButtonNativeProps["onclick"]>;
  } = $props();
</script>

<Button
  {id}
  bind:ref
  {onclick}
  variant={iconOnly ? "neutral" : "quiet"}
  size={iconOnly ? "icon" : "control"}
  class={iconOnly
    ? undefined
    : `
      min-h-11 w-fit max-w-40 min-w-11
      md:max-w-56
      [&&]:gap-1 [&&]:px-2
    `}
  aria-label={iconOnly ? label : undefined}
  title={label}
>
  <Icon name="back" size={iconOnly ? 20 : 16} />
  {#if !iconOnly}<span dir="auto" class="min-w-0 truncate">{label}</span>{/if}
</Button>
