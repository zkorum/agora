<script lang="ts">
  import Button from "./button.svelte";
  import Icon from "./icon.svelte";
  import type { ButtonNativeProps } from "./view-types.js";

  let {
    label,
    disabled = false,
    ref = $bindable(null),
    id,
    onclick,
  }: Pick<ButtonNativeProps, "id" | "ref" | "disabled"> & {
    label: string;
    onclick: NonNullable<ButtonNativeProps["onclick"]>;
  } = $props();
</script>

<Button
  {id}
  {disabled}
  bind:ref
  {onclick}
  variant="quiet"
  size="control"
  class="
    min-h-[44px] w-fit max-w-full min-w-[44px]
    md:min-h-9.5 md:min-w-9.5
    [&&]:gap-1 [&&]:px-2
  "
  aria-label={label}
  title={label}
>
  <Icon name="back" size={20} />
  <span
    dir="auto"
    class="
      min-w-0 truncate
      group-data-compact/dialog-nav:hidden
    ">{label}</span
  >
</Button>
