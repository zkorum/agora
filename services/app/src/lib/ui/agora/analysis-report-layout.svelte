<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    controls,
    totals,
    actions,
    navigation,
    children,
  }: {
    controls?: Snippet;
    totals?: string;
    actions?: Snippet;
    navigation: Snippet;
    children: Snippet;
  } = $props();
</script>

<div
  class="
    @container/report mx-auto grid w-full max-w-240 min-w-0 grid-cols-1
    wrap-anywhere text-ink-dark [overflow-anchor:none]
  "
>
  {#if totals !== undefined}
    {@render controls?.()}
    <div
      class="
        mb-6 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1
        not-first:mt-1
      "
    >
      <p role="status" class="text-sm text-ink-light">{totals}</p>
      {@render actions?.()}
    </div>
  {:else if controls !== undefined || actions !== undefined}
    <!-- Keep the renders adjacent: whitespace would prevent :empty from matching. -->
    <div
      class="
        mb-4 flex w-full min-w-0 flex-wrap items-center justify-between gap-2
        empty:hidden
        @min-[34rem]/report:gap-x-4
      "
    >
      {@render controls?.()}{@render actions?.()}
    </div>
  {/if}
  <div
    data-analysis-start
    class="
      grid min-w-0 grid-cols-1 gap-4
      *:data-participant-action-bar:mb-0
      @min-[34rem]/report:gap-5
    "
  >
    {@render navigation()}
    <div class="grid min-w-0 grid-cols-1 gap-6">
      {@render children()}
    </div>
  </div>
</div>
