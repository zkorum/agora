<script lang="ts">
  import type { Snippet } from "svelte";

  import { page } from "$app/state";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Panel from "$ui/shared/panel.svelte";

  import { contributionsId } from "./published-contributions.js";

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

  // A repair link from a project card can arrive before Setup has loaded.
  function focusContributions(panel: HTMLElement) {
    if (page.url.hash !== `#${contributionsId}`) return;
    const frame = requestAnimationFrame(() => {
      const target =
        panel.querySelector<HTMLElement>('[role="switch"]:enabled') ??
        document.getElementById(headingId);
      target?.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start" });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
</script>

<Panel appearance="activity" labelledby={headingId}>
  <div
    id={contributionsId}
    class="grid min-w-0 scroll-mt-4 grid-cols-1 gap-3"
    {@attach focusContributions}
  >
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
