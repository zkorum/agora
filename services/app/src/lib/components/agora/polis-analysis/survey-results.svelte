<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisAnalysisSnapshot,
    PolisGroupCandidate,
  } from "$logic/agora/polis-analysis.js";
  import type { SurveyVisibility } from "$logic/agora/polis-survey-visibility.js";
  import { surveyObservations } from "$logic/agora/survey-observations.js";
  import SurveyQuestionResults from "$ui/agora/survey-question-results.svelte";

  import SurveyGroupSelector from "./survey-group-selector.svelte";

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
  const group = $derived(candidate?.groups.find((g) => g.id === selected));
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

{#if results.length && candidate?.groups.length}
  <SurveyGroupSelector
    {candidate}
    participantCount={snapshot.participantCount}
    {group}
    {onselect}
  >
    {@render questions()}
  </SurveyGroupSelector>
{:else}
  {@render questions()}
{/if}
