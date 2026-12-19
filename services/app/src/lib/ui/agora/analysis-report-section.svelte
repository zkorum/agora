<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    headingId,
    title,
    action,
    children,
  }: {
    headingId: string;
    title: string | Snippet;
    action?:
      | { kind: "view-more"; sectionLabel: string; onselect: () => void }
      | { kind: "detail"; controls: Snippet };
    children: Snippet;
  } = $props();
</script>

<section aria-labelledby={headingId} class="min-w-0 space-y-3">
  <header
    class="
      flex flex-wrap items-center justify-between gap-2 border-b
      border-sky-lighter pb-2
    "
  >
    <h2
      id={headingId}
      tabindex="-1"
      class="
        text-lg font-semibold
        @min-[34rem]/report:text-xl
      "
    >
      {#if typeof title === "string"}{title}{:else}{@render title()}{/if}
    </h2>
    {#if action?.kind === "view-more"}
      <Button
        size="sm"
        variant="ghost"
        class="px-2"
        aria-label={m.polis_analysis_view_section({
          section: action.sectionLabel,
        })}
        trailingIcon="icon-[lucide--chevron-right] size-3.5 rtl:-scale-x-100"
        onclick={action.onselect}>{m.polis_analysis_view_more()}</Button
      >
    {:else if action?.kind === "detail"}
      {@render action.controls()}
    {/if}
  </header>
  {@render children()}
</section>
