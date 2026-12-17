<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import SurveyResultGroups from "$ui/agora/survey-result-groups.svelte";

  import SectionHelp from "./polis-analysis/section-help.svelte";
  import type { PreviewSurveyInput } from "./preview-report-input.js";

  let {
    result,
    headingId,
  }: {
    result: PreviewSurveyInput;
    headingId: string;
  } = $props();
  let selection = $state<string>();
  const groups = $derived(result.kind === "report" ? result.groups : []);
  const group = $derived(
    groups.find(({ value }) => value === selection) ?? groups[0],
  );
</script>

{#snippet surveyHelp()}
  <SectionHelp section="survey" />
{/snippet}

<AnalysisReportSection
  {headingId}
  title={m.polis_analysis_survey_results()}
  action={result.kind === "report" && result.hasSurvey
    ? { kind: "detail", controls: surveyHelp }
    : undefined}
>
  {#if result.kind === "restricted"}
    <p
      >{result.reason === "while_closed"
        ? m.activity_survey_report_waiting_for_close()
        : m.activity_survey_report_facilitators_only()}</p
    >
  {:else if result.kind === "unavailable"}
    <p
      >{!("reason" in result)
        ? m.participant_conversation_not_found()
        : result.reason === "no_capture"
          ? m.activity_survey_report_no_capture()
          : m.qv_tally_visibility_help()}</p
    >
  {:else if !result.hasSurvey}
    <p>{m.polis_analysis_no_survey()}</p>
  {:else if group}
    <SurveyResultGroups
      {groups}
      {group}
      observations={group}
      onselect={(value: string | undefined) => {
        selection = value;
      }}
    />
  {/if}
</AnalysisReportSection>
