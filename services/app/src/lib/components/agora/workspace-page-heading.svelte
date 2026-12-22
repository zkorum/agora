<script lang="ts">
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import RefreshButton from "$ui/shared/refresh-button.svelte";

  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    title,
    parentTitle,
    count,
    onrefresh,
    size = "responsive",
  }: {
    title: string;
    parentTitle?: string;
    count?: number;
    onrefresh?: () => Promise<unknown>;
    size?: "responsive" | "small" | "large";
  } = $props();
  const observeTitle = getWorkspaceTitleObserver();
</script>

{#snippet heading()}
  <h1
    {@attach observeTitle({ title, parentTitle })}
    dir="auto"
    class={[
      "font-semibold wrap-anywhere text-ink-dark",
      size === "small" ? "text-title-sm" : "text-title-md",
      size !== "large" && "max-md:text-title-xs",
      count !== undefined && "flex items-center gap-3",
    ]}
  >
    {title}
    {#if count !== undefined}
      <span
        class="
          rounded-sm bg-sky-lighter px-[5px] py-0.5 text-sm font-normal
          text-ink-light
        "
      >
        <AnimatedAmount amount={count} />
      </span>
    {/if}
  </h1>
{/snippet}

{#if onrefresh}
  <div class="flex min-w-0 items-center justify-between gap-2">
    {@render heading()}
    <RefreshButton {onrefresh} />
  </div>
{:else}
  {@render heading()}
{/if}
