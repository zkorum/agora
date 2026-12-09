<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    description,
    icon,
    children,
    mobileRow = false,
  }: {
    title: string;
    description: string;
    icon: Snippet;
    children?: Snippet;
    mobileRow?: boolean;
  } = $props();
  const headingId = $props.id();
</script>

<section
  aria-labelledby={headingId}
  class={[
    "@container/help-card flex min-w-0 flex-col wrap-anywhere",
    mobileRow
      ? `
        gap-1 py-2
        sm:gap-2 sm:rounded-xl sm:border sm:border-sky-lighter sm:bg-sky-white
        sm:p-3
      `
      : "gap-2 rounded-xl border border-sky-lighter bg-sky-white p-3",
  ]}
>
  <h3
    id={headingId}
    class="
      flex items-center gap-2.5 text-base/tight-lg font-semibold text-ink-darker
    "
  >
    <span
      class={[
        "grid shrink-0 place-items-center text-primary-dark",
        mobileRow
          ? `
            size-5
            sm:size-9 sm:rounded-[10px] sm:bg-primary-lightest
          `
          : "size-9 rounded-[10px] bg-primary-lightest",
      ]}
      aria-hidden="true"
    >
      {@render icon()}
    </span>
    {title}
  </h3>
  <p class="text-sm/tight-lg text-ink-light">{description}</p>
  {#if children}
    <div
      class="
        @container mt-1 min-w-0 flex-1
        @sm/help-card:rounded-lg @sm/help-card:border
        @sm/help-card:border-sky-lighter @sm/help-card:bg-sky-off-white
        @sm/help-card:p-3
      "
    >
      {@render children()}
    </div>
  {/if}
</section>
