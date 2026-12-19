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
  const id = $props.id();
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

{#if project.length && activity.length}
  <div
    class="
      grid min-w-0 gap-5
      @min-[34rem]/report:gap-7
    "
  >
    {#each scopes as scope (scope)}
      <section class="min-w-0" aria-labelledby={`${id}-${scope}`}>
        <p id={`${id}-${scope}`} class="text-sm font-semibold text-ink-base">
          {scope === "project"
            ? m.participant_survey_project_questions()
            : m.participant_survey_activity_questions()}
        </p>
        <SurveyQuestionResults
          {compact}
          {scope}
          {reading}
          results={scope === "project" ? project : activity}
          scopeLabel={group.label}
        />
      </section>
    {/each}
  </div>
{:else if project.length || activity.length}
  <SurveyQuestionResults
    {compact}
    scope={project.length ? "project" : "activity"}
    {reading}
    results={project.length ? project : activity}
    scopeLabel={group.label}
  />
{:else}
  <p>{m.polis_analysis_no_observations()}</p>
{/if}
