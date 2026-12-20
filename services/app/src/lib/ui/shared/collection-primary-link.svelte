<script lang="ts">
  import type { Snippet } from "svelte";

  import Button from "./button.svelte";

  let {
    href,
    label,
    variant = "row",
    children,
  }: {
    href: string;
    label?: string;
    variant?: "row" | "card";
    children: Snippet;
  } = $props();
</script>

<Button
  {href}
  aria-label={label}
  variant="unstyled"
  data-collection-primary-link
  class={[
    `
      inline-flex w-fit max-w-full min-w-0 items-center gap-2 rounded-sm
      text-start font-semibold wrap-anywhere
      after:absolute
    `,
    variant === "card"
      ? `
        group/card-link cursor-pointer text-inherit no-underline
        after:-inset-px after:z-1 after:rounded-xl
        hover:after:shadow-md hover:after:ring-1
        hover:after:ring-primary-lighter
        focus-visible:outline-none
        focus-visible:after:outline-2 focus-visible:after:outline-offset-2
        focus-visible:after:outline-primary-base
        active:after:bg-primary-base/5 active:after:shadow-none
        active:after:inset-shadow-sm
        motion-safe:after:transition
      `
      : `
        after:inset-0
        hover:underline
        focus-visible:outline-2 focus-visible:outline-primary-base
      `,
  ]}
>
  {@render children()}
  {#if variant === "card"}
    <span
      aria-hidden="true"
      class="
        icon-[lucide--arrow-right] size-4 shrink-0
        motion-safe:transition-transform
        motion-safe:group-active/card-link:translate-x-1
        rtl:rotate-180
        rtl:motion-safe:group-active/card-link:-translate-x-1
      "
    ></span>
  {/if}
</Button>
