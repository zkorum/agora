<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { readObservation } from "$logic/agora/observation.js";
  import type {
    PolisOpinion,
    PolisOpinionGroup,
  } from "$logic/agora/polis-analysis.js";
  import {
    formatExactAmount as fmt,
    formatPercent,
  } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import type { OpenAnalysisOpinion } from "../view-types.js";
  import {
    type Comparison,
    comparisonAudience,
    summarize,
  } from "./vote-breakdown.js";

  let {
    onopen,
    opinion,
    rank,
    lowerRanked = false,
    groups,
    total,
    scope,
    comparison = "thisGroup",
    compact = false,
    showCounts = false,
  }: {
    onopen: OpenAnalysisOpinion;
    opinion: PolisOpinion;
    rank?: number;
    lowerRanked?: boolean;
    groups: readonly PolisOpinionGroup[];
    total: number;
    scope?: string;
    comparison?: Comparison;
    compact?: boolean;
    showCounts?: boolean;
  } = $props();
  const uid = $props.id();
  const redacted = $derived(opinion.identity.kind === "redacted");
  const all = $derived(
    summarize({
      label: m.polis_analysis_all_participants(),
      participants: total,
      votes: opinion.votes,
    }),
  );
  const group = $derived(
    scope === undefined ? undefined : groups.find((g) => g.id === scope),
  );
  const shown = $derived(
    !group
      ? all
      : summarize(
          comparison === "thisGroup"
            ? {
                label: group.name,
                participants: group.participantCount,
                votes: readObservation({ series: group.votes, id: opinion.id }),
              }
            : comparisonAudience({
                opinion,
                groups,
                selected: group,
                total,
                comparison,
              }),
        ),
  );
</script>

<div
  class={[
    "min-w-0 rounded-lg border border-sky-lighter bg-sky-white",
    !compact && "@container/result",
  ]}
>
  <Button
    variant="unstyled"
    class={[
      lowerRanked && "bg-sky-lightest/60",
      `
        group grid w-full min-w-0 cursor-pointer
        grid-cols-[minmax(0,1fr)_minmax(3rem,19%)_auto] items-center gap-x-2
        gap-y-1.5 rounded-lg px-3 py-2.5 text-start leading-snug
        hover:bg-sky-lightest
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-primary-base
        @min-[30rem]/result:grid-cols-[minmax(0,1fr)_auto]
        @min-[30rem]/result:px-3.5
      `,
    ]}
    aria-haspopup="dialog"
    aria-label={m.polis_analysis_opinion_open({ opinion: opinion.text })}
    aria-describedby={rank === undefined ? uid : `${uid}-rank ${uid}`}
    title={m.polis_analysis_view_opinion()}
    onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
      onopen({ id: opinion.id, opener: event.currentTarget });
    }}
  >
    <span
      class={[
        `
          col-start-1 row-start-1 line-clamp-3 min-w-0 text-statement
          wrap-anywhere
          @min-[30rem]/result:line-clamp-none
        `,
        redacted ? "text-ink-light italic" : "text-ink-base",
      ]}
    >
      {#if rank !== undefined}
        <bdi
          id={`${uid}-rank`}
          dir="ltr"
          class={[
            `
              me-1.5 inline-block rounded-md bg-sky-lightest px-1.5 text-sm
              font-semibold not-italic tabular-nums
            `,
            lowerRanked ? "text-ink-light" : "text-ink-dark",
          ]}>#{fmt(rank)}</bdi
        >
      {/if}
      <span>{opinion.text}</span>
    </span>
    <span
      class="
        col-start-2 row-start-1 w-full max-w-32 justify-self-end
        @min-[30rem]/result:col-span-2 @min-[30rem]/result:col-start-1
        @min-[30rem]/result:row-start-2 @min-[30rem]/result:max-w-none
      "
    >
      {#if shown.cells}
        <span
          aria-hidden="true"
          class="flex h-2 overflow-hidden rounded-full bg-sky-lighter"
        >
          {#each shown.cells as cell (cell.value)}
            <span
              class={["w-(--share) flex-none analysis-bar", cell.color]}
              style:--share={`${cell.share}%`}
            ></span>
          {/each}
        </span>
      {:else}
        <span class="text-xs text-ink-light"
          >{m.polis_analysis_no_observations()}</span
        >
      {/if}
    </span>
    <span
      aria-hidden="true"
      class="
        col-start-3 row-start-1 icon-[lucide--chevron-right] size-3.5
        text-ink-light
        group-hover:text-primary-dark
        @min-[30rem]/result:col-start-2
        rtl:-scale-x-100
      "
    ></span>
    {#if !compact}
      <span
        aria-hidden="true"
        class={[
          "flex-wrap gap-x-3 gap-y-1 text-xs text-ink-base tabular-nums",
          showCounts
            ? "col-span-full flex"
            : `
              col-span-2 hidden
              @min-[30rem]/result:flex
            `,
        ]}
      >
        {#each shown.cells ?? [] as cell (cell.value)}
          {@const percent = formatPercent(cell.percent / 100)}
          <span class="inline-flex items-center gap-1 whitespace-nowrap"
            ><span class={["size-2 rounded-full", cell.color]}
            ></span>{#if showCounts}
              {m.polis_analysis_cell_description({
                label: cell.label,
                count: fmt(cell.count),
                percent,
              })}
            {:else}{percent} {cell.label}{/if}</span
          >
        {/each}
      </span>
    {/if}
  </Button>
  <span id={uid} class="sr-only"
    >{shown.label}: {shown.cells
      ?.map((c) =>
        m.polis_analysis_cell_description({
          label: c.label,
          count: fmt(c.count),
          percent: formatPercent(c.percent / 100),
        }),
      )
      .join(", ") ?? m.polis_analysis_no_observations()}</span
  >
</div>
