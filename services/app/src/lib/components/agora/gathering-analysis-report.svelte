<script lang="ts">
  import type { Snippet } from "svelte";

  import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import AnalysisSectionNavigation from "$ui/agora/analysis-section-navigation.svelte";

  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import GatheringAnalysisView from "./gathering-analysis-view.svelte";
  import SurveyResultsUnavailable from "./survey-results-unavailable.svelte";
  import type { GatheringAnalysisSection } from "./view-types.js";

  let {
    responseFormat,
    access,
    emptyDescription,
    hasConfiguredSurvey,
    surveyResults,
    section = $bindable("responses"),
  }: {
    responseFormat: Readonly<GatheringResponseFormat>;
    access:
      | {
          audience: "facilitator";
          responses: readonly GatheringAnalysisResponse[];
        }
      | {
          audience: "participant";
          /** Undefined when this collection is private. */
          responses: readonly GatheringAnalysisResponse[] | undefined;
          collectionRestriction?: "while_closed";
          me: Snippet;
          surveyActions: Snippet<[string]> | undefined;
        };
    emptyDescription: string;
    hasConfiguredSurvey: boolean;
    surveyResults?: Snippet<[string]>;
    section?: GatheringAnalysisSection;
  } = $props();

  const uid = $props.id();
  const navigationId = `${uid}-nav`;
  const totals = $derived(
    access.audience === "facilitator"
      ? m.gathering_analysis_totals({
          participants: access.responses.reduce(
            (count, row) => (row.isSeed ? count : count + 1),
            0,
          ),
          responses: access.responses.length,
        })
      : undefined,
  );
  const surveyActions = $derived(
    access.audience === "participant" ? access.surveyActions : undefined,
  );
  const allSections = $derived([
    { value: "responses", label: m.authoring_responses() },
    { value: "me", label: m.authoring_response_preview() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  const sections = $derived(
    allSections.filter(
      ({ value }) =>
        (value !== "survey" || hasConfiguredSurvey) &&
        (value !== "me" || access.audience === "participant"),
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

<AnalysisReportLayout {totals}>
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
  {:else if activeSection === "me" && access.audience === "participant"}
    <AnalysisReportSection
      headingId={`${uid}-me`}
      title={m.authoring_response_preview()}
    >
      {@render access.me()}
    </AnalysisReportSection>
  {:else if access.responses}
    <GatheringAnalysisView
      headingId={`${uid}-responses`}
      {responseFormat}
      responses={access.responses}
      {emptyDescription}
    />
  {:else}
    <AnalysisReportSection
      headingId={`${uid}-responses`}
      title={m.authoring_responses()}
    >
      <p>
        {access.audience === "participant" &&
        access.collectionRestriction === "while_closed"
          ? m.gathering_response_visibility_waiting()
          : m.participant_gather_private()}
      </p>
    </AnalysisReportSection>
  {/if}
</AnalysisReportLayout>
