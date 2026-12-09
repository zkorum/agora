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
    @container/report mx-auto grid w-full max-w-240 min-w-0 text-ink-dark
    [overflow-anchor:none]
  "
>
  {@render controls?.()}
  {#if totals !== undefined}
    <div
      class="
        flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1
        not-first:mt-1
      "
    >
      <p role="status" class="text-sm text-ink-light">{totals}</p>
      {@render actions?.()}
    </div>
  {:else}
    {@render actions?.()}
  {/if}
  <div
    class="
      grid min-w-0 gap-4
      not-first:mt-6
      @min-[34rem]/report:gap-5
    "
  >
    {@render navigation()}
    <div class="grid min-w-0 gap-6">
      {@render children()}
    </div>
  </div>
</div>
