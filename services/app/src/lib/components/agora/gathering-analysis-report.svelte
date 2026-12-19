<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import AnalysisSectionNavigation from "$ui/agora/analysis-section-navigation.svelte";

  import {
    gatheringPreviewMessage,
    type PreviewGatheringCollection,
  } from "./activity-preview-input.js";
  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import GatheringAnalysisView from "./gathering-analysis-view.svelte";
  import SurveyResultsUnavailable from "./survey-results-unavailable.svelte";
  import type { GatheringAnalysisSection } from "./view-types.js";

  let {
    responseFormat,
    collection,
    me,
    surveyActions,
    emptyDescription,
    hasConfiguredSurvey,
    surveyResults,
    section = $bindable("responses"),
  }: {
    responseFormat: Readonly<GatheringResponseFormat>;
    collection: PreviewGatheringCollection;
    me: Snippet;
    surveyActions: Snippet<[string]> | undefined;
    emptyDescription: string;
    hasConfiguredSurvey: boolean;
    surveyResults?: Snippet<[string]>;
    section?: GatheringAnalysisSection;
  } = $props();

  const uid = $props.id();
  const navigationId = `${uid}-nav`;
  const allSections = $derived([
    { value: "responses", label: m.authoring_responses() },
    { value: "me", label: m.authoring_response_preview() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  const sections = $derived(
    allSections.filter(
      ({ value }) => value !== "survey" || hasConfiguredSurvey,
    ),
  );
  const activeSection = $derived(
    sections.some(({ value }) => value === section) ? section : "responses",
  );

  async function select(next: GatheringAnalysisSection) {
    section = next;
    const showMyAnswers = next === "survey" && Boolean(surveyActions);
    await focusAnalysisSection({
      navigationId,
      headingId: `${uid}-${showMyAnswers ? "my-answers" : next}`,
      revealSection: showMyAnswers,
    });
  }
</script>

<AnalysisReportLayout>
  {#snippet navigation()}
    <AnalysisSectionNavigation
      id={navigationId}
      {sections}
      value={activeSection}
      onselect={select}
    />
  {/snippet}
  {#if activeSection === "survey"}
    {@render surveyActions?.(`${uid}-my-answers`)}
    {#if surveyResults}
      {@render surveyResults(`${uid}-survey`)}
    {:else}
      <SurveyResultsUnavailable headingId={`${uid}-survey`} />
    {/if}
  {:else if activeSection === "me"}
    <AnalysisReportSection
      headingId={`${uid}-me`}
      title={m.authoring_response_preview()}
    >
      {@render me()}
    </AnalysisReportSection>
  {:else if collection.visibility === "everyone"}
    <GatheringAnalysisView
      headingId={`${uid}-responses`}
      {responseFormat}
      responses={collection.responses}
      {emptyDescription}
    />
  {:else}
    <AnalysisReportSection
      headingId={`${uid}-responses`}
      title={m.authoring_responses()}
    >
      <p>{gatheringPreviewMessage(collection)}</p>
    </AnalysisReportSection>
  {/if}
</AnalysisReportLayout>
