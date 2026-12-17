<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import type { ChoiceDisplays } from "./activity-survey-config.js";
  import ProjectSurveyDialog from "./project-survey-dialog.svelte";

  let {
    survey,
    displays,
    activitySaveLabel,
    confirmedSurvey,
    closed,
    dir,
    pending,
    onapply,
    initialQuestion,
  }: {
    survey: ProjectSurvey | undefined;
    displays: ChoiceDisplays;
    activitySaveLabel?: string;
    confirmedSurvey: ProjectSurvey | undefined;
    closed: boolean;
    dir: "ltr" | "rtl";
    pending: boolean;
    onapply: (
      next: ProjectSurvey | undefined,
      displays: ChoiceDisplays,
    ) => void;
    initialQuestion?: { questionId: string; version: number };
  } = $props();
  const heading = $props.id();
</script>

<section class="grid min-w-0 gap-2" aria-labelledby={heading}>
  <h3 id={heading} class="font-semibold">{m.activity_survey_title()}</h3>
  {#if closed}
    {#if survey?.questions.length}
      <ProjectSurveyDialog
        {displays}
        {initialQuestion}
        editor={{ action: "view", scope: "activity", survey }}
        {dir}
        disabled={pending}
      />
    {:else}
      <p class="text-ink-light">{m.survey_empty()}</p>
    {/if}
  {:else}
    <ProjectSurveyDialog
      {displays}
      {activitySaveLabel}
      {initialQuestion}
      editor={{
        action: "edit",
        scope: "activity",
        survey,
        confirmedSurvey,
        apply: onapply,
      }}
      {dir}
      disabled={pending}
    />
  {/if}
</section>
