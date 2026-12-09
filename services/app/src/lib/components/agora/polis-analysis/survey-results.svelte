<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisAnalysisSnapshot,
    PolisGroupCandidate,
  } from "$logic/agora/polis-analysis.js";
  import type { SurveyVisibility } from "$logic/agora/polis-survey-visibility.js";
  import { surveyObservations } from "$logic/agora/survey-observations.js";
  import SurveyQuestionResults from "$ui/agora/survey-question-results.svelte";

  import ContextContent from "./context-content.svelte";
  import { groupFilter } from "./group-filter.js";
  import OpinionGroupCaption from "./opinion-group-caption.svelte";
  import OpinionGroupMapAndCaption from "./opinion-group-map-and-caption.svelte";

  let {
    snapshot,
    candidate,
    selected,
    visibility,
    onselect,
  }: {
    snapshot: PolisAnalysisSnapshot;
    candidate: PolisGroupCandidate | undefined;
    selected: string | undefined;
    visibility: SurveyVisibility;
    onselect: (id: string | undefined) => void;
  } = $props();
  const groups = $derived(candidate?.groups ?? []);
  const group = $derived(groups.find((g) => g.id === selected));
  const filter = $derived(
    groupFilter({
      groups,
      selected: group?.id,
      all: m.polis_analysis_all_groups(),
    }),
  );
  const results = $derived(
    surveyObservations({ survey: snapshot.survey, group, visibility }),
  );
</script>

{#snippet questions()}
  <SurveyQuestionResults
    {results}
    scopeLabel={group?.name ?? m.polis_analysis_all_groups()}
  />
{/snippet}

{#if results.length && groups.length}
  <p class="text-base text-ink-base">{m.polis_analysis_survey_help()}</p>
  <OpinionGroupMapAndCaption
    {groups}
    total={snapshot.participantCount}
    selected={group?.id}
    myGroupId={candidate?.myGroupId}
    allowAll
    label={m.polis_analysis_survey_map()}
    {onselect}
  >
    {#if group}
      <OpinionGroupCaption {group} total={snapshot.participantCount} />
    {:else}
      <div class="min-w-0 space-y-2">
        <h3 class="text-lg font-semibold">{m.polis_analysis_all_groups()}</h3>
        <p class="max-w-prose text-base wrap-anywhere text-ink-base"
          >{m.polis_analysis_survey_all_description()}</p
        >
      </div>
    {/if}
  </OpinionGroupMapAndCaption>
  <ContextContent
    items={filter.options}
    selected={filter.value}
    label={m.polis_analysis_survey_filter()}
    onchange={(v: string) => {
      onselect(filter.idFor(v));
    }}
  >
    {@render questions()}
  </ContextContent>
{:else}
  {@render questions()}
{/if}
