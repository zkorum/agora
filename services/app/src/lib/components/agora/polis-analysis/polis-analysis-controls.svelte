<script lang="ts">
  import type {
    PolisAnalysisCheckpoint,
    PolisGroupCandidate,
    PolisGroupCountView,
  } from "$logic/agora/polis-analysis.js";

  import CheckpointTimeline from "../checkpoint-timeline.svelte";
  import GroupCountPicker from "./group-count-picker.svelte";

  let {
    checkpoints,
    selectedCheckpoint,
    facilitatorGroupCount,
    candidates,
    groupCount,
    groupCountView,
    closed,
    oncheckpoint,
    onview,
  }: {
    checkpoints: readonly PolisAnalysisCheckpoint[];
    selectedCheckpoint: PolisAnalysisCheckpoint | undefined;
    facilitatorGroupCount: number | undefined;
    candidates: readonly PolisGroupCandidate[];
    groupCount: number;
    groupCountView: PolisGroupCountView;
    closed: boolean;
    oncheckpoint: (checkpoint: PolisAnalysisCheckpoint | undefined) => void;
    onview: (view: PolisGroupCountView) => void;
  } = $props();

  const options = $derived.by(() => {
    const best = candidates.at(0);
    if (!best) return [];
    return [
      {
        view: "facilitator_preference",
        status: "available",
        groupCount:
          candidates.find(({ count }) => count === facilitatorGroupCount)
            ?.count ?? null,
      },
      { view: "auto", status: "recommended", groupCount: best.count },
      ...candidates.map(
        (candidate) =>
          ({
            view: candidate.count,
            status:
              candidate.count === best.count ? "recommended" : "available",
            scores: candidate,
            reason: candidate.reason,
          }) as const,
      ),
    ] as const;
  });
</script>

<div
  class="
    grid min-w-0 flex-[1_1_24rem] items-start gap-2
    @min-[34rem]/report:grid-cols-[minmax(0,1fr)_auto]
  "
>
  {#if options.length}
    <div
      class="
        max-w-full min-w-0 justify-self-end
        @min-[34rem]/report:col-start-2 @min-[34rem]/report:row-start-1
      "
    >
      <GroupCountPicker
        {options}
        selectedView={groupCountView}
        {groupCount}
        {onview}
      />
    </div>
  {/if}
  <div
    class="
      min-w-0
      @min-[34rem]/report:col-start-1 @min-[34rem]/report:row-start-1
    "
  >
    <CheckpointTimeline
      {checkpoints}
      {selectedCheckpoint}
      {closed}
      {oncheckpoint}
    />
  </div>
</div>
