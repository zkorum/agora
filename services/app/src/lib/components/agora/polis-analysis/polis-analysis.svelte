<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type {
    PolisAnalysis,
    PolisAnalysisCheckpoint,
    PolisGroupCountView,
    PolisOpinion,
  } from "$logic/agora/polis-analysis.js";
  import { participantSurveyVisibility } from "$logic/agora/polis-survey-visibility.js";
  import { surveyObservations } from "$logic/agora/survey-observations.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";
  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import AnalysisSectionNavigation from "$ui/agora/analysis-section-navigation.svelte";
  import SurveyQuestionResults from "$ui/agora/survey-question-results.svelte";

  import type { ProjectSurveyQuestion } from "../../../../../../shared/src/projectSurvey.js";
  import { mappingOpinionList } from "../analysis-list.js";
  import { focusAnalysisSection } from "../focus-analysis-section.js";
  import MappingOpinionList from "../mapping-opinion-list.svelte";
  import {
    type MappingReportSection as Section,
    mappingReportSections,
  } from "../mapping-report-presentation.js";
  import type {
    AnalysisOpinionSelection,
    ObserveReportFrame,
  } from "../view-types.js";
  import OpinionGroups from "./opinion-groups.svelte";
  import OpinionResult from "./opinion-result.svelte";
  import OpinionResultDialog from "./opinion-result-dialog.svelte";
  import OutcomeResults from "./outcome-results.svelte";
  import AnalysisControls from "./polis-analysis-controls.svelte";
  import SectionHelp from "./section-help.svelte";
  import SurveyResults from "./survey-results.svelte";
  import VoteLegend from "./vote-legend.svelte";

  let {
    data,
    access,
    exportAction,
    configuredSurveyQuestions,
    closed = false,
    preferredOpinionGroupCount,
  }: {
    data: PolisAnalysis | undefined;
    configuredSurveyQuestions: readonly ProjectSurveyQuestion[];
    access:
      | {
          audience: "participant";
          surveyActions: Snippet<[string]> | undefined;
          observeReportFrame?: ObserveReportFrame;
        }
      | { audience: "facilitator" };
    exportAction?: Snippet;
    closed?: boolean;
    preferredOpinionGroupCount: number | undefined;
  } = $props();
  const emphasisClasses: Partial<Record<Section, string>> = {
    approved: "text-primary-base",
    rejected: "text-sentiment-negative-text",
    divisive:
      "bg-linear-to-r from-primary-base to-sentiment-negative-text bg-clip-text text-transparent",
  };
  const uid = $props.id();
  let reading = $state.raw<AnalysisOpinionSelection>();
  function openOpinion(selection: AnalysisOpinionSelection) {
    reading = selection;
  }
  let requestedSection = $state<Section>("summary");
  let checkpointId = $state<string>();
  let groupCountView = $state<PolisGroupCountView>("facilitator_preference");
  const selectedCheckpoint = $derived(
    data?.checkpoints.find((c) => c.id === checkpointId),
  );
  const snapshot = $derived(selectedCheckpoint?.snapshot ?? data?.current);
  const survey = $derived(snapshot?.survey ?? []);
  const visibility = $derived(
    participantSurveyVisibility(configuredSurveyQuestions),
  );
  const overallSurvey = $derived(
    surveyObservations({
      survey,
      group: undefined,
      visibility,
    }),
  );
  const surveyActions = $derived(
    access.audience === "participant" ? access.surveyActions : undefined,
  );
  const hasSurveyDetails = $derived(
    (access.audience === "participant" ? overallSurvey : survey).length > 0 ||
      Boolean(surveyActions),
  );
  const showSurvey = $derived(
    configuredSurveyQuestions.length > 0 || hasSurveyDetails,
  );
  function observeSelection() {
    if (!data || access.audience !== "participant") return;
    const current = data.current;
    return access.observeReportFrame?.(
      () => selectedCheckpoint?.snapshot ?? current,
    );
  }
  $effect(observeSelection);
  const totals = $derived(
    snapshot &&
      m.polis_analysis_totals({
        participants: fmt(snapshot.participantCount),
        votes: fmt(snapshot.voteCount),
        opinions: fmt(snapshot.opinions.length),
      }),
  );
  const opinionsById = $derived(
    new Map(snapshot?.opinions.map((opinion) => [opinion.id, opinion])),
  );
  const candidate = $derived(
    snapshot?.candidates.find(
      (c) =>
        c.count ===
        (groupCountView === "facilitator_preference"
          ? preferredOpinionGroupCount
          : groupCountView),
    ) ?? snapshot?.candidates[0],
  );
  const myGroup = $derived(
    candidate?.groups.find((g) => g.id === candidate.myGroupId),
  );
  const hasGroups = $derived(Boolean(candidate?.groups.length));
  const sections = $derived(
    mappingReportSections({
      participant: access.audience === "participant",
      hasGroups,
      hasSurvey: showSurvey,
      showResults: snapshot !== undefined,
    }),
  );
  const active = $derived(
    sections.find(({ value }) => value === requestedSection)?.value ??
      "summary",
  );
  // IDs belong to one candidate, even if a different solution has the same count.
  let choices: {
    groupId: string | undefined;
    survey?: { groupId: string | undefined };
  } = $derived({
    groupId: candidate ? (myGroup?.id ?? candidate.groups[0]?.id) : undefined,
  });
  const surveyGroupId = $derived(
    choices.survey ? choices.survey.groupId : choices.groupId,
  );
  const summary = $derived(active === "summary");
  const visible = $derived(
    sections
      .filter((s) => s.value !== "summary")
      .filter((s) =>
        summary
          ? s.value !== "me" && (s.value !== "statements" || !hasGroups)
          : active === s.value ||
            (active === "me" && myGroup !== undefined && s.value === "groups"),
      ),
  );

  function selectGroup(groupId: string) {
    choices = { ...choices, groupId };
  }
  function selectSurveyGroup(groupId: string | undefined) {
    choices = { ...choices, survey: { groupId } };
  }
  function changeCheckpoint(checkpoint: PolisAnalysisCheckpoint | undefined) {
    checkpointId = checkpoint?.id;
    if (
      typeof groupCountView === "number" &&
      !snapshot?.candidates.some((c) => c.count === groupCountView)
    )
      groupCountView = "auto";
  }
  async function go({
    section,
    focusPersonal = false,
  }: {
    section: Section;
    focusPersonal?: boolean;
  }) {
    if (section === "me" && myGroup) selectGroup(myGroup.id);
    requestedSection = section;
    await focusAnalysisSection({
      headingId: `${uid}-${section === "summary" ? (visible[0]?.value ?? "summary") : section === "survey" && focusPersonal && surveyActions ? "my-answers" : section}`,
      navigationId: `${uid}-nav`,
    });
  }
  function heading(section: Section, label: string) {
    if (section === "groups") return m.polis_analysis_opinion_groups();
    if (section === "me") return m.polis_analysis_where_stand();
    if (section === "survey") return m.polis_analysis_survey_results();
    if (section === "approved")
      return summary
        ? m.polis_analysis_approved_summary()
        : m.polis_analysis_approved_heading();
    if (section === "rejected")
      return summary
        ? m.polis_analysis_rejected_summary()
        : m.polis_analysis_rejected_heading();
    if (section === "divisive")
      return summary
        ? m.polis_analysis_divisive_summary()
        : m.polis_analysis_divisive_heading();
    return label;
  }
</script>

<AnalysisReportLayout
  totals={access.audience === "facilitator" ? totals : undefined}
  actions={exportAction}
>
  {#snippet controls()}
    {#if data && snapshot}
      <AnalysisControls
        checkpoints={data.checkpoints}
        {selectedCheckpoint}
        facilitatorGroupCount={preferredOpinionGroupCount}
        candidates={snapshot.candidates}
        groupCount={candidate?.count ?? 0}
        {groupCountView}
        {closed}
        oncheckpoint={changeCheckpoint}
        onview={(view: PolisGroupCountView) => (groupCountView = view)}
      />
    {/if}
  {/snippet}
  {#snippet navigation()}
    <AnalysisSectionNavigation
      id={`${uid}-nav`}
      {sections}
      value={active}
      onselect={(section: Section) => go({ section, focusPersonal: true })}
    />
  {/snippet}
  {#each visible as section (section.value)}
    {#if section.value === "survey" && !summary}
      {@render surveyActions?.(`${uid}-my-answers`)}
    {/if}
    {#snippet sectionHelp()}
      {#if section.value !== "statements"}
        <SectionHelp section={section.value} />
      {/if}
    {/snippet}
    <AnalysisReportSection
      headingId={`${uid}-${section.value}`}
      action={summary &&
      (section.value !== "survey" || hasSurveyDetails) &&
      (section.value !== "statements" || snapshot?.opinions.length)
        ? {
            kind: "view-more",
            sectionLabel: section.label,
            onselect: () => {
              if (section.value === "survey") selectSurveyGroup(undefined);
              void go({
                section: section.value,
                focusPersonal: !overallSurvey.length,
              });
            },
          }
        : active === section.value && section.value !== "statements"
          ? { kind: "detail", controls: sectionHelp }
          : undefined}
    >
      {#snippet title()}
        {#each heading(section.value, section.label).split("**") as part, i (`${i}:${part}`)}
          {#if i % 2 === 1}
            <span class={emphasisClasses[section.value]}>{part}</span>
          {:else}{part}{/if}
        {/each}
      {/snippet}
      {#if section.value === "me"}
        <p class="text-base wrap-anywhere">
          {#if myGroup}
            {@const parts = m
              .polis_analysis_my_group({ group: "\u001f" })
              .split("\u001f")}
            {parts[0]}<strong>{myGroup.name}</strong>{parts[1]}
            {myGroup.description}
          {:else}{m.polis_analysis_no_my_group()}{/if}
        </p>
      {:else if !snapshot}
        <p class="text-sm text-ink-light"
          >{m.polis_analysis_no_observations()}</p
        >
      {:else if section.value === "statements"}
        {#snippet results(opinions: readonly PolisOpinion[])}
          <div class="grid min-w-0 gap-2">
            <VoteLegend />
            {#each opinions as opinion (opinion.id)}
              <div class="min-w-0" animate:reorderResult in:revealResult>
                <OpinionResult
                  onopen={openOpinion}
                  {opinion}
                  groups={candidate?.groups ?? []}
                  total={snapshot.participantCount}
                  showCounts={!hasGroups}
                />
              </div>
            {/each}
          </div>
        {/snippet}
        {#if !snapshot.opinions.length}
          <p class="text-sm text-ink-base">{m.mapping_report_no_statements()}</p
          >
        {:else if summary}
          {@render results(
            mappingOpinionList({
              opinions: snapshot.opinions,
              sort: "most",
              votes: "all",
              origin: "all",
            }).slice(0, 5),
          )}
        {:else}
          {#key selectedCheckpoint?.id}
            <MappingOpinionList
              opinions={snapshot.opinions}
              hasSnapshot
              children={results}
            />
          {/key}
        {/if}
      {:else if section.value === "groups"}
        {#key candidate}
          <OpinionGroups
            onopen={openOpinion}
            {snapshot}
            {opinionsById}
            {candidate}
            mode={summary ? "summary" : active === "me" ? "me" : "groups"}
            selected={choices.groupId}
            onselect={selectGroup}
            onviewsurvey={showSurvey
              ? (id: string) => {
                  selectSurveyGroup(id);
                  void go({ section: "survey" });
                }
              : undefined}
          />
        {/key}
      {:else if section.value === "survey"}
        {#if summary}
          <SurveyQuestionResults
            compact
            results={overallSurvey}
            scopeLabel={m.polis_analysis_all_groups()}
          />
        {:else}
          {#key candidate}
            <SurveyResults
              {snapshot}
              {candidate}
              visibility={access.audience === "participant"
                ? visibility
                : () => "full"}
              selected={surveyGroupId}
              onselect={selectSurveyGroup}
            />
          {/key}
        {/if}
      {:else}
        {#key summary ? undefined : candidate}
          <OutcomeResults
            onopen={openOpinion}
            {snapshot}
            {opinionsById}
            {candidate}
            outcome={section.value}
            {summary}
          />
        {/key}
      {/if}
    </AnalysisReportSection>
  {:else}
    <AnalysisReportSection
      headingId={`${uid}-summary`}
      title={m.polis_analysis_summary()}
    >
      <p class="text-sm text-ink-light">{m.authoring_no_results()}</p>
    </AnalysisReportSection>
  {/each}
</AnalysisReportLayout>

{#if reading && snapshot}
  <OpinionResultDialog
    selection={reading}
    {opinionsById}
    groups={candidate?.groups ?? []}
    total={snapshot.participantCount}
    participant={access.audience === "participant"}
    headingId={`${uid}-${visible[0]?.value ?? "summary"}`}
    onclose={() => (reading = undefined)}
  />
{/if}
