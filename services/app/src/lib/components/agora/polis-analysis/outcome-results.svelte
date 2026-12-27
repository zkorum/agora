<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisAnalysisSnapshot,
    PolisGroupCandidate,
    PolisOpinion,
    PolisOutcome,
  } from "$logic/agora/polis-analysis.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";
  import MappingOutcomeDivider from "$ui/agora/mapping-outcome-divider.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";

  import AnalysisList from "../analysis-list.svelte";
  import type { OpenAnalysisOpinion } from "../view-types.js";
  import OpinionResult from "./opinion-result.svelte";
  import VoteLegend from "./vote-legend.svelte";

  let {
    onopen,
    snapshot,
    opinionsById,
    candidate,
    outcome,
    summary,
  }: {
    onopen: OpenAnalysisOpinion;
    snapshot: Pick<PolisAnalysisSnapshot, "participantCount">;
    opinionsById: ReadonlyMap<string, PolisOpinion>;
    candidate: Pick<PolisGroupCandidate, "groups" | "outcomes"> | undefined;
    outcome: PolisOutcome;
    summary: boolean;
  } = $props();
  const groups = $derived(candidate?.groups ?? []);
  const ranking = $derived(candidate?.outcomes[outcome]);
  interface RankedOpinion {
    opinion: PolisOpinion;
    rank: number;
  }

  function resolveOpinions({
    ids,
    offset,
  }: {
    ids: readonly string[] | undefined;
    offset: number;
  }) {
    const opinions: RankedOpinion[] = [];
    for (const id of ids ?? []) {
      const opinion = opinionsById.get(id);
      if (!opinion) continue;
      opinions.push({ opinion, rank: offset + opinions.length + 1 });
      if (summary && opinions.length === 4) break;
    }
    return opinions;
  }
  const qualified = $derived(
    resolveOpinions({ ids: ranking?.qualifiedOpinionIds, offset: 0 }),
  );
  const lowerRanked = $derived(
    summary
      ? []
      : resolveOpinions({
          ids: ranking?.lowerRankedOpinionIds,
          offset: qualified.length,
        }),
  );
  const allRanked = $derived(
    lowerRanked.length ? [...qualified, ...lowerRanked] : qualified,
  );
  const belowThreshold = $derived(
    !qualified.length &&
      candidate &&
      Object.values(candidate.outcomes).some(
        ({ qualifiedOpinionIds, lowerRankedOpinionIds }) =>
          qualifiedOpinionIds.some((id) => opinionsById.has(id)) ||
          lowerRankedOpinionIds.some((id) => opinionsById.has(id)),
      ),
  );
</script>

{#if !summary}
  <p class="text-sm text-ink-base"
    >{outcome === "approved"
      ? m.polis_analysis_approved_help()
      : outcome === "rejected"
        ? m.polis_analysis_rejected_help()
        : m.polis_analysis_divisive_help()}</p
  >
{/if}
<AnalysisList
  rows={allRanked}
  text={({ opinion }: RankedOpinion) => opinion.text}
  compact={summary}
  resetKey={outcome}
  disclosure={summary
    ? undefined
    : {
        initialCount: qualified.length,
        label: m.polis_analysis_load_statements({
          count: formatExactAmount(lowerRanked.length),
        }),
      }}
>
  {#snippet empty()}
    {#if belowThreshold}
      <EmptyState
        variant="completion"
        icon="analysis"
        title={m.polis_analysis_threshold_empty()}
        description={outcome === "approved"
          ? m.polis_analysis_threshold_approved()
          : outcome === "rejected"
            ? m.polis_analysis_threshold_rejected()
            : m.polis_analysis_threshold_divisive()}
      />
    {:else}
      <p class="text-sm text-ink-base">{m.polis_analysis_empty_outcome()}</p>
    {/if}
  {/snippet}
  {#snippet children(visible: readonly RankedOpinion[])}
    {@const firstLower = visible.findIndex(
      ({ rank }) => rank > qualified.length,
    )}
    <div
      class="
        relative grid min-w-0 gap-2
        empty:hidden
      "
    >
      {#if visible.length}
        <VoteLegend />
      {/if}
      {#each visible as { opinion, rank }, index (opinion.id)}
        <div class="grid min-w-0 gap-2" animate:reorderResult in:revealResult>
          {#if index === firstLower}
            <MappingOutcomeDivider />
          {/if}
          <OpinionResult
            {onopen}
            {opinion}
            {rank}
            lowerRanked={rank > qualified.length}
            {groups}
            total={snapshot.participantCount}
          />
        </div>
      {/each}
      {#if summary && qualified.length > visible.length}
        <div
          aria-hidden="true"
          class="
            pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-linear-to-b
            from-transparent
            to-(--app-shell-content-background,var(--sky-off-white))
          "
        ></div>
      {/if}
    </div>
  {/snippet}
</AnalysisList>
