<script lang="ts">
  import { formatAmount } from "$logic/shared/format-amount.js";

  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    title,
    parentTitle,
    count,
    size = "responsive",
  }: {
    title: string;
    parentTitle?: string;
    count?: number;
    size?: "responsive" | "small" | "large";
  } = $props();
  const observeTitle = getWorkspaceTitleObserver();
</script>

<h1
  {@attach observeTitle({ title, parentTitle })}
  dir="auto"
  class={[
    "font-semibold wrap-anywhere text-ink-dark",
    size === "small" ? "text-title-sm" : "text-title-md",
    size === "responsive" && "max-md:text-title-sm",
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
      {formatAmount(count)}
    </span>
  {/if}
</h1>
