<script lang="ts">
  import type { Snippet } from "svelte";

  import Text from "$ui/shared/text.svelte";

  let {
    heading,
    badge,
    statement,
    support,
    caption,
    children,
  }: {
    heading: string;
    badge: string;
    statement: string;
    support: string;
    caption?: string;
    children: Snippet;
  } = $props();
</script>

<figure
  class="
    min-w-0 overflow-hidden rounded-2xl border border-border bg-background
    shadow-[0_16px_40px_-16px_#5538ee40]
  "
>
  <div
    class="
      flex flex-wrap items-center justify-between gap-2 border-b border-border
      bg-sky-white px-4 py-3
      sm:px-5
    "
  >
    <Text size="sm" weight="bold">{heading}</Text>
    <span
      class="
        rounded-full bg-primary-lightest px-2.5 py-0.5 text-xs font-semibold
        text-primary-dark
      ">{badge}</span
    >
  </div>
  <div
    class="
      px-3 py-4
      sm:px-8 sm:py-5
    "
  >
    {@render children()}
  </div>
  <figcaption
    class="
      mx-3 mb-4 rounded-xl border border-primary-base/20 bg-sky-white px-3
      py-2.5 shadow-sm
      sm:mx-8 sm:mb-5
    "
  >
    {#if caption}<span class="sr-only">{caption}</span>{/if}
    <Text size="sm">“{statement}”</Text>
    <Text
      size="xs"
      weight="semibold"
      class="mt-1 flex items-center gap-1.5 text-primary-dark"
    >
      <span class="icon-[lucide--check] size-3.5 shrink-0" aria-hidden="true"
      ></span>
      {support}
    </Text>
  </figcaption>
</figure>
