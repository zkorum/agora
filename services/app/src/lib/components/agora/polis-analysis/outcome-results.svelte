<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisAnalysisSnapshot,
    PolisGroupCandidate,
    PolisOpinion,
    PolisOutcome,
  } from "$logic/agora/polis-analysis.js";
  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";
  import MappingOutcomeDivider from "$ui/agora/mapping-outcome-divider.svelte";

  import AnalysisList from "../analysis-list.svelte";
  import OpinionResult from "./opinion-result.svelte";
  import VoteLegend from "./vote-legend.svelte";

  let {
    participant,
    readOpinion,
    snapshot,
    opinionsById,
    candidate,
    outcome,
    summary,
  }: {
    participant: boolean;
    readOpinion?: Snippet<[PolisOpinion, Snippet<[string]>]>;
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
      if (summary && opinions.length === 3) break;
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
>
  {#snippet empty()}
    <p class="text-sm text-ink-base">{m.polis_analysis_empty_outcome()}</p>
  {/snippet}
  {#snippet children(visible: readonly RankedOpinion[])}
    {@const firstLower = visible.findIndex(
      ({ rank }) => rank > qualified.length,
    )}
    <div class="grid min-w-0 gap-2">
      <VoteLegend />
      {#each visible as { opinion, rank }, index (opinion.id)}
        <div class="grid min-w-0 gap-2" animate:reorderResult in:revealResult>
          {#if index === firstLower}
            <MappingOutcomeDivider />
          {/if}
          <OpinionResult
            {participant}
            {readOpinion}
            {opinion}
            {rank}
            {groups}
            total={snapshot.participantCount}
          />
        </div>
      {/each}
    </div>
  {/snippet}
</AnalysisList>
