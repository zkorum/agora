<script lang="ts">
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import type { ButtonNativeProps, IconName } from "$ui/shared/view-types.js";

  let {
    icon,
    label,
    compact,
    loading = false,
    ref = $bindable(null),
    ...button
  }: Omit<ButtonNativeProps, "children" | "variant" | "size" | "class"> & {
    icon: IconName;
    label: string;
    compact: boolean;
  } = $props();
</script>

<Button
  {...button}
  bind:ref
  {loading}
  variant="unstyled"
  size={compact ? "icon" : "md"}
  aria-label={label}
  title={compact ? label : undefined}
  class={[
    `
      flex min-h-11 w-full min-w-11 cursor-pointer items-center gap-3 rounded-xl
      bg-transparent px-3 py-2 text-start text-sm/5.25 font-medium tracking-ui
      text-ink-light
      hover:bg-sky-lighter
      focus-visible:outline-2 focus-visible:outline-offset-2
      focus-visible:outline-primary-base
      disabled:cursor-not-allowed
    `,
    compact && "justify-center",
  ]}
>
  {#if !loading}<Icon name={icon} size={compact ? 20 : 16} />{/if}
  {#if !compact}<span>{label}</span>{/if}
</Button>
