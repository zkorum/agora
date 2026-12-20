<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type {
    QvAnalysisItem,
    QvCommunityRankingItem,
  } from "$logic/agora/prioritization-analysis.js";
  import {
    formatExactAmount,
    formatSignedAmount,
  } from "$logic/shared/format-amount.js";

  type RawTally = Pick<
    QvCommunityRankingItem,
    "netUnits" | "supportUnits" | "oppositionUnits"
  >;
  let {
    item,
    allowOpposition,
    voteScale,
    score,
  }: {
    voteScale: number;
    score?: string;
  } & (
    | { item: Pick<QvAnalysisItem, "netUnits">; allowOpposition: boolean }
    | { item: RawTally; allowOpposition?: boolean }
  ) = $props();

  const breakdown = $derived("supportUnits" in item ? item : undefined);
  const support = $derived(
    breakdown?.supportUnits ?? Math.max(0, item.netUnits),
  );
  const opposition = $derived(
    breakdown?.oppositionUnits ?? Math.max(0, -item.netUnits),
  );
  const count = $derived(formatSignedAmount(item.netUnits));
  // A published tally supplies both sides independently of ballot controls.
  const split = $derived(allowOpposition ?? breakdown !== undefined);
  const showNet = $derived(breakdown !== undefined && split);
</script>

<figure
  class="
    mt-2 grid grid-cols-[minmax(0,1fr)_min(32%,var(--total-width,6rem))]
    items-center gap-x-2 text-lg/tight tabular-nums
  "
>
  <div
    aria-hidden="true"
    class="flex h-2 overflow-hidden rounded-full bg-sky-lighter"
  >
    {#if split}
      <div class="flex min-w-0 flex-1 justify-end">
        <span
          class="w-(--opposition) rounded-s-full bg-red-base analysis-bar"
          style:--opposition={`${(100 * opposition) / voteScale}%`}
        ></span>
      </div>
      <span class="w-px bg-ink-light"></span>
    {/if}
    <div class="flex min-w-0 flex-1">
      <span
        class="w-(--support) rounded-e-full bg-green-base analysis-bar"
        style:--support={`${(100 * support) / voteScale}%`}
      ></span>
    </div>
  </div>
  <figcaption class="contents">
    <strong class={["wrap-anywhere text-ink-darkest", score && "text-end"]}>
      {#if score}
        <bdi aria-hidden="true">{score}</bdi>
        <bdi class="sr-only">{m.plural_score({ score })}</bdi>
      {:else if showNet}
        <bdi aria-hidden="true">{count}</bdi>
        <bdi class="sr-only">{m.qv_analysis_net({ count })}</bdi>
      {:else}
        <bdi>{m.qv_analysis_votes({ count })}</bdi>
      {/if}
    </strong>
    {#if showNet}
      <span
        class="
          grid grid-cols-2 gap-x-4 text-xs wrap-anywhere text-ink-base
          sm:gap-x-6
          @max-[14rem]/ranking:col-span-full @max-[14rem]/ranking:grid-cols-1
          @max-[14rem]/ranking:gap-y-1
        "
      >
        <span
          class="
            flex items-baseline justify-end gap-1 text-end
            after:size-1.5 after:shrink-0 after:rounded-full after:bg-red-base
            @max-[14rem]/ranking:justify-start @max-[14rem]/ranking:text-start
            @max-[14rem]/ranking:after:order-first
          "
        >
          <bdi
            >{m.qv_analysis_opposition({
              count: formatExactAmount(opposition),
            })}</bdi
          >
        </span>
        <span
          class="
            flex items-baseline gap-1 text-start
            before:size-1.5 before:shrink-0 before:rounded-full
            before:bg-green-base
          "
        >
          <bdi
            >{m.qv_analysis_support({ count: formatExactAmount(support) })}</bdi
          >
        </span>
      </span>
    {:else if score}
      <span
        class="
          text-xs text-ink-base
          @max-[14rem]/ranking:col-span-full
        ">{m.qv_analysis_support({ count: formatExactAmount(support) })}</span
      >
    {/if}
  </figcaption>
</figure>
