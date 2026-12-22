<script lang="ts">
  import type { Snippet } from "svelte";

  import Button from "./button.svelte";
  import Icon from "./icon.svelte";

  let {
    href,
    title,
    description,
    label,
    children,
    onclick,
  }: {
    href: string;
    label?: string;
    onclick?: (event: MouseEvent) => void;
  } & (
    | { title: string; description?: string; children?: never }
    | { children: Snippet; title?: never; description?: never }
  ) = $props();
</script>

<Button
  variant="unstyled"
  {href}
  {onclick}
  aria-label={label}
  class={[
    `
      flex min-h-12 w-full min-w-0 items-center rounded-lg text-start
      no-underline
      hover:bg-sky-lightest
      focus-visible:outline-2 focus-visible:outline-primary-base
    `,
    !children && "gap-3 px-4 py-3",
  ]}
>
  {#if children}
    {@render children()}
  {:else}
    <span class="grid min-w-0 flex-1 gap-1 wrap-anywhere">
      <bdi class="text-sm font-semibold text-ink-dark">{title}</bdi>
      {#if description}<span class="text-sm text-ink-light">{description}</span
        >{/if}
    </span>
  {/if}
  <span
    class={[
      "grid shrink-0 place-items-center text-ink-light",
      children && "size-[44px]",
    ]}
  >
    <Icon name="chevronForward" size={16} />
  </span>
</Button>
