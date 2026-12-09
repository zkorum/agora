<script lang="ts">
  import type { Snippet } from "svelte";

  import type { CreatedProjectConversation } from "#lib/api/agora/conversation-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { ComparisonRankingItem } from "$logic/agora/prioritization-analysis.js";
  import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
  import Panel from "$ui/shared/panel.svelte";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import ConversationExportAction from "./conversation-export-action.svelte";
  import PolisAnalysis from "./polis-analysis/polis-analysis.svelte";
  import PrioritizationAnalysisView from "./prioritization-analysis-view.svelte";
  import type { ResolveRankingSource } from "./ranking-source-navigation.js";
  import SurveyResultsUnavailable from "./survey-results-unavailable.svelte";
  import type {
    ObserveReportFrame,
    ParticipantActivityReport,
  } from "./view-types.js";

  let {
    exportConversation,
    status,
    activitySurvey,
    projectSurvey,
    report,
    personalRanking,
    personalQvAllocation,
    openPersonalRanking,
    observeReportFrame,
    allowExternalLinks = true,
    surveyActions,
    resolveSource,
  }: {
    exportConversation?: CreatedProjectConversation;
    status: "open" | "closed";
    activitySurvey: ProjectSurvey | undefined;
    projectSurvey: ProjectSurvey | undefined;
    report: ParticipantActivityReport | undefined;
    personalRanking: readonly ComparisonRankingItem[];
    personalQvAllocation: readonly QvAllocationRow[];
    openPersonalRanking: boolean;
    observeReportFrame?: ObserveReportFrame;
    allowExternalLinks?: boolean;
    surveyActions: Snippet<[string]> | undefined;
    resolveSource?: ResolveRankingSource;
  } = $props();
  const uid = $props.id();
  const closed = $derived(status === "closed");
  const configuredSurveyQuestions = $derived([
    ...(projectSurvey?.questions ?? []),
    ...(activitySurvey?.questions ?? []),
  ]);
  const hasConfiguredSurvey = $derived(configuredSurveyQuestions.length > 0);
</script>

{#snippet exportAction()}
  {#if exportConversation}<ConversationExportAction
      conversation={exportConversation}
      source="participant"
    />{/if}
{/snippet}

{#if report?.kind === "polis"}
  <PolisAnalysis
    {configuredSurveyQuestions}
    data={report.data}
    exportAction={exportConversation ? exportAction : undefined}
    access={{
      audience: "participant",
      observeReportFrame,
      surveyActions,
    }}
    {closed}
    preferredOpinionGroupCount={report.preferredOpinionGroupCount}
  />
{:else if report}
  {#key report.data.method}
    <PrioritizationAnalysisView
      {resolveSource}
      {hasConfiguredSurvey}
      {allowExternalLinks}
      sample={report.data}
      access={{
        audience: "participant",
        status,
        observeReportFrame,
        openPersonalRanking,
        personalRanking,
        personalQvAllocation,
        surveyActions,
      }}
    />
  {/key}
{:else}
  {@render surveyActions?.(`${uid}-survey`)}
  <Panel appearance="activity" title={m.draft_preview_analysis()}
    ><p>{m.authoring_no_results()}</p></Panel
  >
  {@render exportAction()}
  {#if hasConfiguredSurvey}<SurveyResultsUnavailable />{/if}
{/if}
