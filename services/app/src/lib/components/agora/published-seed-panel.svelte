<script lang="ts">
  import type { Snippet } from "svelte";

  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Panel from "$ui/shared/panel.svelte";

  let {
    headingId,
    title,
    count,
    description,
    children,
  }: {
    headingId: string;
    title: string;
    count: number | undefined;
    description?: string;
    children: Snippet;
  } = $props();
</script>

<Panel appearance="activity" labelledby={headingId}>
  <div class="grid min-w-0 grid-cols-1 gap-3">
    <header class="grid gap-1.5">
      <h2
        id={headingId}
        tabindex="-1"
        class="text-panel-title font-semibold wrap-anywhere"
      >
        {title}
        {#if count !== undefined}
          <span class="ms-1 text-base font-normal text-ink-light"
            >{formatExactAmount(count)}</span
          >
        {/if}
      </h2>
      {#if description}<p class="text-sm text-ink-light">{description}</p>{/if}
    </header>
    {@render children()}
  </div>
</Panel>
