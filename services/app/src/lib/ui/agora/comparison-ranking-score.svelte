<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";

  let { score, community }: { score: number | undefined; community: boolean } =
    $props();
</script>

{#if score !== undefined}
  {@const percent = score * 100}
  <div class="mt-2 flex items-center gap-3">
    <div
      class="h-2 flex-1 overflow-hidden rounded-full bg-sky-lighter"
      aria-hidden="true"
    >
      <div
        class="
          h-full w-(--score-width) rounded-full bg-primary-base analysis-bar
        "
        style:--score-width={`${percent}%`}
      ></div>
    </div>
    <bdi
      class="
        min-w-[9ch] text-end text-sm font-semibold whitespace-nowrap
        tabular-nums
      ">{formatExactAmount(Math.round(percent))} / {formatExactAmount(100)}</bdi
    >
  </div>
{:else if community}
  <span aria-hidden="true" class="text-sm text-ink-light">—</span>
  <span class="sr-only">{m.polis_analysis_no_observations()}</span>
{/if}
