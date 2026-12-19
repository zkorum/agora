<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { SurveyObservation } from "$logic/agora/survey-observations.js";
  import Select from "$ui/shared/select.svelte";
  import type { SelectItem } from "$ui/shared/view-types.js";

  import SurveyQuestionResults from "./survey-question-results.svelte";
  import type { SurveyQuestionReading } from "./view-types.js";

  let {
    groups,
    group,
    observations,
    reading,
    compact = false,
    onselect,
  }: {
    groups: readonly SelectItem[];
    group: SelectItem;
    observations: {
      project: readonly SurveyObservation[];
      activity: readonly SurveyObservation[];
    };
    reading?: SurveyQuestionReading;
    compact?: boolean;
    onselect?: (value: string | undefined) => void;
  } = $props();
  const scopes: ("project" | "activity")[] = ["project", "activity"];
  const project = $derived(observations.project);
  // Single-scope lists apply their own preview cap and fade. A second scope
  // may only use the remaining slots in the same three-question preview.
  const activity = $derived(
    compact && project.length
      ? observations.activity.slice(0, Math.max(0, 3 - project.length))
      : observations.activity,
  );
</script>

{#if !compact && onselect && groups.length > 1}
  <Select
    type="single"
    variant="field"
    dir={getTextDirection()}
    label={m.polis_analysis_survey_filter()}
    placeholder={m.polis_analysis_all_participants()}
    items={groups}
    value={group.value}
    onValueChange={onselect}
  />
{/if}

{#each scopes as scope (scope)}
  {@const results = scope === "project" ? project : activity}
  {#if results.length}
    <SurveyQuestionResults
      {compact}
      {scope}
      {reading}
      {results}
      scopeLabel={group.label}
    />
  {/if}
{/each}
{#if !project.length && !activity.length}
  <p>{m.polis_analysis_no_observations()}</p>
{/if}
