<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { readObservation } from "$logic/agora/observation.js";
  import type {
    PolisAnalysisSnapshot,
    PolisGroupCandidate,
    PolisOpinion,
  } from "$logic/agora/polis-analysis.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";
  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";
  import Button from "$ui/shared/button.svelte";

  import ComparisonScope from "./comparison-scope.svelte";
  import ContextContent from "./context-content.svelte";
  import OpinionGroupCaption from "./opinion-group-caption.svelte";
  import OpinionGroupMapAndCaption from "./opinion-group-map-and-caption.svelte";
  import OpinionResult from "./opinion-result.svelte";
  import type { Comparison } from "./vote-breakdown.js";
  import VoteLegend from "./vote-legend.svelte";
  let {
    participant,
    readOpinion,
    snapshot,
    opinionsById,
    candidate,
    mode,
    selected,
    onselect,
    onviewsurvey,
  }: {
    participant: boolean;
    readOpinion?: Snippet<[PolisOpinion, Snippet<[string]>]>;
    snapshot: Pick<PolisAnalysisSnapshot, "participantCount">;
    opinionsById: ReadonlyMap<string, PolisOpinion>;
    candidate: Pick<PolisGroupCandidate, "groups" | "myGroupId"> | undefined;
    mode: "summary" | "me" | "groups";
    selected: string | undefined;
    onselect: (id: string) => void;
    onviewsurvey: ((id: string) => void) | undefined;
  } = $props();
  const groups = $derived(candidate?.groups ?? []);
  const group = $derived(groups.find((g) => g.id === selected));
  const options = $derived(groups.map((g) => ({ value: g.id, label: g.name })));
  const representatives = $derived(
    group?.representativeOpinionIds.flatMap(
      (id) => opinionsById.get(id) ?? [],
    ) ?? [],
  );
  const stances = $derived.by(() => {
    const agree: PolisOpinion[] = [],
      disagree: PolisOpinion[] = [];
    for (const opinion of representatives.slice(0, 5)) {
      const votes =
        group && readObservation({ series: group.votes, id: opinion.id });
      if (!votes) continue;
      if (votes.agree > votes.disagree) agree.push(opinion);
      if (votes.disagree > votes.agree) disagree.push(opinion);
    }
    return [
      { label: m.polis_analysis_stance_agree(), opinions: agree },
      { label: m.polis_analysis_stance_disagree(), opinions: disagree },
    ].filter((s) => s.opinions.length);
  });
  const choices = $derived([
    { value: "thisGroup", label: m.polis_analysis_this_group() },
    ...(groups.reduce((n, g) => n + g.participantCount, 0) <
    snapshot.participantCount
      ? [
          {
            value: "otherGroups" as const,
            label: m.polis_analysis_other_groups(),
          },
        ]
      : []),
    {
      value: "otherParticipants",
      label: m.polis_analysis_other_participants(),
    },
  ] as const);
  let requested = $state<{ groupId: string; scope: Comparison }>();
  const comparison = $derived(
    !requested || requested.groupId !== group?.id
      ? "thisGroup"
      : choices.some((c) => c.value === requested?.scope)
        ? requested.scope
        : "otherParticipants",
  );
  function changeScope(scope: Comparison) {
    if (group) requested = { groupId: group.id, scope };
  }
  function select(id: string | undefined) {
    if (!id || id === group?.id) return;
    requested = undefined;
    onselect(id);
  }
</script>

{#snippet caption()}
  {#if group}
    <div class="min-w-0 space-y-1">
      <OpinionGroupCaption {group} />
      {#if mode === "me" && onviewsurvey}
        {@const current = group}
        <Button
          variant="ghost"
          size="sm"
          class="-ms-4"
          trailingIcon="icon-[lucide--chevron-right] size-4 rtl:-scale-x-100"
          aria-label={m.polis_analysis_group_survey({ group: current.name })}
          onclick={() => {
            onviewsurvey(current.id);
          }}>{m.polis_analysis_view_survey()}</Button
        >
      {/if}
    </div>
  {/if}
{/snippet}
{#snippet scope(presentation: "select" | "compact" | "arrows" | "segments")}
  <ComparisonScope
    items={choices}
    selected={comparison}
    {presentation}
    onchange={changeScope}
  />
{/snippet}
{#snippet summaryOpinions()}
  {#each stances as stance (stance.label)}
    <div class="grid min-w-0 gap-1.5">
      <h4 class="text-sm font-semibold">{stance.label}</h4>
      <VoteLegend />
      {#each stance.opinions as opinion (opinion.id)}
        <div class="min-w-0" animate:reorderResult in:revealResult>
          <OpinionResult
            {participant}
            {readOpinion}
            {opinion}
            {groups}
            total={snapshot.participantCount}
            scope={group?.id}
            compact
          />
        </div>
      {/each}
    </div>
  {/each}
  {#if !representatives.length}<p class="text-sm text-ink-light"
      >{m.polis_analysis_no_representatives()}</p
    >{/if}
{/snippet}
{#if !group}
  <p class="text-sm text-ink-base">{m.polis_analysis_no_groups()}</p>
{:else}
  {#if mode !== "summary"}
    <p class="text-sm text-ink-base">{m.polis_analysis_select_group_help()}</p>
  {/if}
  <OpinionGroupMapAndCaption
    {groups}
    total={snapshot.participantCount}
    selected={group.id}
    myGroupId={candidate?.myGroupId}
    onselect={select}
    showStackedCaption={mode === "summary"}
  >
    {@render caption()}
    {#if mode === "summary"}{@render summaryOpinions()}{/if}
  </OpinionGroupMapAndCaption>
  {#if mode !== "summary"}
    <ContextContent
      items={options}
      selected={group.id}
      label={m.polis_analysis_select_group()}
      onchange={select}
    >
      {#snippet scopeControl(compact)}{@render scope(
          compact ? "compact" : "select",
        )}{/snippet}
      {#snippet children(pinned, merged)}
        <div class={["mt-2", "@min-[45rem]/report:hidden"]}
          >{@render caption()}</div
        >
        <div
          data-scope-heading
          class="
            my-2 flex min-h-8 items-center justify-between gap-2
            @max-[21rem]/report:gap-1
            @min-[42.5rem]/report:flex-wrap
          "
        >
          <h3
            class="
              text-sm font-semibold wrap-break-word
              @max-[21rem]/report:text-[.8125rem]
              @max-[15rem]/report:wrap-anywhere
            "
          >
            <span class={["sr-only", "@min-[30rem]/report:not-sr-only"]}
              >{m.polis_analysis_representatives()}</span
            ><span aria-hidden="true" class="@min-[30rem]/report:hidden"
              >{m.participant_mapping_opinions_heading()}</span
            ><span class="ms-1 font-normal text-ink-light"
              >&nbsp;{fmt(representatives.length)}</span
            >
          </h3>
          {#if !pinned}
            <div
              class="
                min-w-0
                @min-[42.5rem]/report:hidden
              "
            >
              {@render scope("arrows")}
            </div>
          {/if}
          {#if !merged}<div class={["hidden", "@min-[42.5rem]/report:block"]}
              >{@render scope("segments")}</div
            >{/if}
        </div>
        <div class="mt-1.5 grid min-w-0 gap-1.5">
          {#if representatives.length}<VoteLegend />{/if}
          {#each representatives as opinion (opinion.id)}
            <div class="min-w-0" animate:reorderResult in:revealResult>
              <OpinionResult
                {participant}
                {readOpinion}
                {opinion}
                {groups}
                total={snapshot.participantCount}
                scope={group?.id}
                {comparison}
                compact
              />
            </div>
          {:else}<p class="text-sm text-ink-light"
              >{m.polis_analysis_no_representatives()}</p
            >{/each}
        </div>
      {/snippet}
    </ContextContent>
  {/if}
{/if}
