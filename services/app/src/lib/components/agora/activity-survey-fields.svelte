<script lang="ts">
  import type { Snippet } from "svelte";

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
    readFeedback,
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
    readFeedback?: Snippet;
  } = $props();
  const heading = $props.id();
</script>

<section class="grid min-w-0 gap-2" aria-labelledby={heading}>
  <h3 id={heading} class="font-semibold">{m.activity_survey_title()}</h3>
  <ProjectSurveyDialog
    {displays}
    {activitySaveLabel}
    {initialQuestion}
    {readFeedback}
    editor={closed
      ? { action: "view", scope: "activity", survey }
      : {
          action: "edit",
          scope: "activity",
          survey,
          confirmedSurvey,
          apply: onapply,
        }}
    lockMessage={closed ? m.participant_activity_closed() : undefined}
    {dir}
    disabled={pending}
  />
</section>
