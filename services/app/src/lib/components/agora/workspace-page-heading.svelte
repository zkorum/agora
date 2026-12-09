<script lang="ts">
  import { formatAmount } from "$logic/shared/format-amount.js";

  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    title,
    count,
    size = "responsive",
  }: {
    title: string;
    count?: number;
    size?: "responsive" | "large";
  } = $props();
  const observeTitle = getWorkspaceTitleObserver();
</script>

<h1
  {@attach observeTitle({ title })}
  dir="auto"
  class={[
    "text-title-md font-semibold wrap-anywhere text-ink-dark",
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
