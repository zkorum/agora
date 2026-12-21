<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import type {
    ComparisonRankingItem,
    QvAnalysisItem,
  } from "$logic/agora/prioritization-analysis.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import {
    formatExactAmount,
    formatSignedAmount,
    formatSignedScore,
  } from "$logic/shared/format-amount.js";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import AnalysisSectionNavigation from "$ui/agora/analysis-section-navigation.svelte";
  import ComparisonRankingScore from "$ui/agora/comparison-ranking-score.svelte";
  import PrioritizationRankingRow from "$ui/agora/prioritization-ranking-row.svelte";
  import QvRankingTally from "$ui/agora/qv-ranking-tally.svelte";
  import RankingList from "$ui/agora/ranking-list.svelte";
  import SurveyResultGroups from "$ui/agora/survey-result-groups.svelte";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";

  import AnalysisList from "./analysis-list.svelte";
  import { revealAnalysisTabs } from "./analysis-navigation.js";
  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import {
    type MappingReportSection,
    mappingReportSections,
  } from "./mapping-report-presentation.js";
  import MappingReportResults from "./mapping-report-results.svelte";
  import PreviewAnalysisRead from "./preview-analysis-read.svelte";
  import type { PreviewAnalysisReads } from "./preview-analysis-reads.js";
  import {
    previewReportFrame,
    type PreviewVotingReportInput,
  } from "./preview-report-input.js";
  import PreviewSurveyReport from "./preview-survey-report.svelte";
  import { inputModeLabel } from "./published-result-review.js";

  let {
    analysis,
    reads,
    method,
    closed,
    personal,
    showPersonal,
    surveyActions,
    exportAction,
  }: {
    analysis: PreviewVotingReportInput | { kind: "refreshing" };
    reads: PreviewAnalysisReads | undefined;
    method: "mapping" | "comparisons" | "qv";
    closed: boolean;
    personal: readonly (ComparisonRankingItem | QvAnalysisItem)[];
    showPersonal: boolean;
    surveyActions?: Snippet<[string]>;
    exportAction?: Snippet;
  } = $props();
  const mapping = $derived(method === "mapping");
  const uid = $props.id();
  const navigationId = `${uid}-nav`;
  type Tab = MappingReportSection | "personal" | "community";
  let requestedTab = $derived<Tab>(
    !mapping && showPersonal ? "personal" : "summary",
  );
  const checkpoints = $derived(
    analysis.kind === "mapping" || analysis.kind === "comparisons"
      ? analysis.checkpoints
      : undefined,
  );
  let selectedId = $state<string>();
  // A refreshed timeline may drop a marker. Only an explicit selection returns to live.
  const checkpointId = $derived(checkpoints && selectedId);
  const selectedCheckpoint = $derived(
    checkpoints?.find(({ id }) => id === checkpointId),
  );
  const checkpoint = $derived(
    selectedCheckpoint && reads?.checkpoint(selectedCheckpoint.id),
  );
  const missingCheckpoint = $derived(
    checkpointId !== undefined &&
      (!selectedCheckpoint ||
        (checkpoint !== undefined &&
          !checkpoint.mapping &&
          !checkpoint.comparison &&
          !checkpoint.survey)),
  );
  const survey = $derived(
    checkpointId !== undefined
      ? checkpoint?.survey
      : "survey" in analysis
        ? analysis.survey
        : analysis.kind === "refreshing"
          ? undefined
          : analysis,
  );
  const hasSurvey = $derived(
    ("hasSurvey" in analysis && analysis.hasSurvey) ||
      (survey?.kind === "report" && survey.hasSurvey),
  );
  const showSurvey = $derived(hasSurvey || !!surveyActions);
  const frame = $derived(
    previewReportFrame({
      analysis,
      checkpointId,
      frame: checkpoint,
    }),
  );
  const comparison = $derived(frame.comparison);
  type ComparisonRow = NonNullable<typeof comparison>["ranking"][number];
  const mappingResults = $derived.by(() => {
    if (!frame.mapping) return;
    const { opinions, candidate } = frame.mapping.presentation;
    return {
      counters: frame.mapping.counters,
      opinions,
      presentation: {
        candidate,
        statements: new Map(opinions.map((opinion) => [opinion.id, opinion])),
      },
    };
  });
  const rankingSections = $derived([
    { value: "summary", label: m.comparison_analysis_summary() },
    { value: "personal", label: m.comparison_analysis_personal() },
    { value: "community", label: m.comparison_analysis_community() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  const sections = $derived(
    mapping
      ? mappingReportSections({
          participant: true,
          hasGroups: !!mappingResults?.presentation.candidate.groups.length,
          hasSurvey: showSurvey,
          showResults: analysis.kind === "mapping",
        })
      : rankingSections.filter(({ value }) => value !== "survey" || showSurvey),
  );
  const tab = $derived(
    sections.find(({ value }) => value === requestedTab)?.value ?? "summary",
  );
  const compact = $derived(tab === "summary");
  const showPersonalRanking = $derived(
    !mapping && (tab === "personal" || (compact && checkpointId === undefined)),
  );
  async function viewMore(next: MappingReportSection) {
    requestedTab = next;
    await focusAnalysisSection({ navigationId, headingId: `${uid}-result` });
  }
  async function selectSection(next: Tab) {
    if (next === "personal") selectedId = undefined;
    requestedTab = next;
    if (mapping && next !== "survey") {
      await tick();
      const nav = document.getElementById(navigationId);
      if (!nav) return;
      nav
        .querySelector<HTMLButtonElement>('button[aria-current="page"]')
        ?.focus({ preventScroll: true });
      revealAnalysisTabs(nav);
      return;
    }
    const heading =
      next === "survey"
        ? surveyActions
          ? "own"
          : "survey"
        : showPersonalRanking
          ? "personal"
          : "result";
    await focusAnalysisSection({
      navigationId,
      headingId: `${uid}-${heading}`,
    });
  }
  const qv = $derived(analysis.kind === "qv" ? analysis.results : undefined);
  const ready = $derived(qv?.status === "ready" ? qv : undefined);
  const options = $derived([
    { value: "raw", label: m.plural_raw() },
    ...(ready?.pluralRankings ?? []).map(({ optionId, label }) => ({
      value: optionId,
      label,
    })),
  ]);
  let choice = $derived(ready?.defaultPluralOptionId ?? "raw");
  const plural = $derived(
    ready?.pluralRankings.find(({ optionId }) => optionId === choice),
  );
  function numberColumns(formatted: string) {
    return formatted.replace(/\p{Cf}/gu, "").length;
  }
  const comparisonWidth = $derived(
    (comparison?.ranking ?? []).reduce(
      (width, { avgRank }) =>
        avgRank === null
          ? width
          : Math.max(width, numberColumns(formatExactAmount(avgRank))),
      1,
    ),
  );
  // Practice comparisons supply an ordered list, while QV supplies tied ranks.
  const personalRows = $derived(
    personal.map((item, index) => ({
      item,
      rank: "netUnits" in item ? item.rank : index + 1,
    })),
  );
  type PersonalRow = (typeof personalRows)[number];
  function rankingText(content: string | null | undefined) {
    return content && prioritizationItemText(content);
  }
  const personalScale = $derived(
    personal.reduce(
      (max, item) =>
        "netUnits" in item ? Math.max(max, Math.abs(item.netUnits)) : max,
      1,
    ),
  );
  // Practice has no ballot settings here. Split the axis only for signed allocations.
  const hasOpposition = $derived(
    personal.some((item) => "netUnits" in item && item.netUnits < 0),
  );
  const rawItems = $derived(
    new Map(ready?.items.map((item) => [item.id, item])),
  );
  const ranking = $derived(
    (plural?.items ?? ready?.items ?? []).map((row) => ({
      row,
      raw: rawItems.get(row.id),
    })),
  );
  type QvRow = (typeof ranking)[number];
  const communityScale = $derived(
    ready?.items.reduce(
      (max, item) => Math.max(max, item.supportUnits, item.oppositionUnits),
      1,
    ) ?? 1,
  );
  const totalColumns = $derived(
    plural
      ? plural.items.reduce(
          (width, item) =>
            Math.max(
              width,
              numberColumns(formatSignedScore(item.netHundredths / 100)),
            ),
          1,
        )
      : numberColumns(formatSignedAmount(communityScale)),
  );
  const adjustedAmount = $derived(
    new Intl.NumberFormat(getLocale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  );
  export function displayedCounts() {
    return frame.counts;
  }
</script>

{#snippet readOpinion(opinion: PolisOpinion, body: Snippet<[string]>)}
  {@render body(opinion.text)}
{/snippet}

{#snippet noObservations()}
  <p class="text-sm text-ink-light">{m.polis_analysis_no_observations()}</p>
{/snippet}

<AnalysisReportLayout
  actions={analysis.kind === "mapping" ? exportAction : undefined}
>
  {#snippet controls()}
    {#if checkpoints && !missingCheckpoint && tab !== "personal"}
      <CheckpointTimeline
        {checkpoints}
        {selectedCheckpoint}
        {closed}
        oncheckpoint={(checkpoint: { id: string } | undefined) =>
          (selectedId = checkpoint?.id)}
      />
    {/if}
  {/snippet}
  {#snippet navigation()}
    <AnalysisSectionNavigation
      id={navigationId}
      {sections}
      value={tab}
      onselect={selectSection}
    />
  {/snippet}
  {#if showPersonalRanking}
    <AnalysisReportSection
      headingId={`${uid}-personal`}
      title={m.comparison_analysis_personal()}
      action={compact
        ? {
            kind: "view-more",
            sectionLabel: m.comparison_analysis_personal(),
            onselect: () => void selectSection("personal"),
          }
        : undefined}
    >
      <AnalysisList
        rows={personalRows}
        text={({ item }: PersonalRow) => prioritizationItemText(item.content)}
        {compact}
      >
        {#snippet empty()}
          <p class="text-sm text-ink-light">
            {method === "qv"
              ? m.qv_analysis_no_ballot()
              : m.polis_analysis_no_observations()}
          </p>
        {/snippet}
        {#snippet children(visible: readonly PersonalRow[])}
          <RankingList
            rows={visible}
            rowId={({ item }: PersonalRow) => `${uid}-personal-${item.id}`}
            rank={(row: PersonalRow) => row.rank}
            rankWidth={numberColumns(formatExactAmount(personal.length))}
          >
            {#snippet children({ item }: PersonalRow, rank: number | undefined)}
              <PrioritizationRankingRow {rank} content={item.content} {compact}>
                {#if "netUnits" in item}
                  <QvRankingTally
                    {item}
                    allowOpposition={hasOpposition}
                    voteScale={personalScale}
                  />
                {:else}
                  <ComparisonRankingScore
                    score={item.score}
                    community={false}
                  />
                {/if}
              </PrioritizationRankingRow>
            {/snippet}
          </RankingList>
        {/snippet}
      </AnalysisList>
    </AnalysisReportSection>
  {/if}
  {#if tab === "survey"}
    {@render surveyActions?.(`${uid}-own`)}
  {/if}
  {#if reads && analysis.kind === "refreshing"}
    <PreviewAnalysisRead {reads} />
  {:else if missingCheckpoint}
    <p role="status">{m.polis_analysis_no_observations()}</p>
    <Button
      variant="neutral"
      onclick={() => {
        selectedId = undefined;
        void selectSection(tab);
      }}
    >
      {m.polis_controls_live()}
    </Button>
  {:else if reads && checkpointId !== undefined && !checkpoint}
    {#key checkpointId}
      <PreviewAnalysisRead {reads} {checkpointId} />
    {/key}
  {:else if tab === "survey"}
    {#if survey && (survey.kind !== "report" || survey.hasSurvey)}
      {#key checkpointId}
        <PreviewSurveyReport headingId={`${uid}-survey`} result={survey} />
      {/key}
    {:else if hasSurvey}
      <AnalysisReportSection
        headingId={`${uid}-survey`}
        title={m.polis_analysis_survey_results()}
      >
        {@render noObservations()}
      </AnalysisReportSection>
    {/if}
  {:else if analysis.kind === "mapping" && mappingResults && tab !== "personal" && tab !== "community"}
    {#if !checkpointId && analysis.stagedInputMode}
      <p class="text-sm text-ink-light">
        {m.result_inputs_title()}: {inputModeLabel(analysis.stagedInputMode)}
        {#if analysis.servedInputMode && analysis.servedInputMode !== analysis.stagedInputMode}
          {m.result_inputs_served({
            mode: inputModeLabel(analysis.servedInputMode),
          })}
        {/if}
      </p>
    {/if}
    {#key checkpointId}
      <MappingReportResults
        {...mappingResults}
        headingId={`${uid}-result`}
        section={tab}
        participant
        voteHref={undefined}
        {readOpinion}
        onview={viewMore}
      />
    {/key}
  {:else if tab !== "personal"}
    <AnalysisReportSection
      headingId={`${uid}-result`}
      title={mapping
        ? (sections.find(({ value }) => value === tab)?.label ??
          m.draft_preview_analysis())
        : m.comparison_analysis_community()}
      action={compact && (comparison?.ranking.length || qv)
        ? {
            kind: "view-more",
            sectionLabel: m.comparison_analysis_community(),
            onselect: () => void selectSection("community"),
          }
        : undefined}
    >
      {#if analysis.kind === "restricted"}
        <p role="status">
          {#if mapping}
            {analysis.reason === "while_closed"
              ? m.mapping_report_waiting_for_close()
              : m.mapping_report_facilitators_only()}
          {:else if method === "qv"}
            {analysis.reason === "while_closed"
              ? m.qv_analysis_open()
              : m.qv_analysis_facilitators_only()}
          {:else}
            {analysis.reason === "while_closed"
              ? m.comparison_report_waiting_for_close()
              : m.comparison_report_facilitators_only()}
          {/if}
        </p>
      {:else if analysis.kind === "unavailable"}
        <p>{m.participant_conversation_not_found()}</p>
      {:else if comparison}
        <AnalysisList
          rows={comparison.ranking}
          text={(row: ComparisonRow) => rankingText(row.content)}
          resetKey={checkpointId}
          empty={noObservations}
          {compact}
        >
          {#snippet children(visible: readonly ComparisonRow[])}
            <RankingList
              rows={visible}
              rowId={(row: ComparisonRow) => `${uid}-community-${row.id}`}
              rank={(row: ComparisonRow) => row.avgRank ?? undefined}
              rankWidth={comparisonWidth}
            >
              {#snippet children(row: ComparisonRow, rank: number | undefined)}
                <PrioritizationRankingRow
                  {rank}
                  content={row.content}
                  redactionReason={row.redactionReason}
                  {compact}
                >
                  <ComparisonRankingScore
                    score={row.score ?? undefined}
                    community
                  />
                </PrioritizationRankingRow>
              {/snippet}
            </RankingList>
          {/snippet}
        </AnalysisList>
      {:else if ready}
        {#if options.length > 1}
          <Select
            type="single"
            variant="compact"
            items={options}
            dir={getTextDirection()}
            value={choice}
            triggerProps={{ "aria-label": m.comparison_analysis_community() }}
            placeholder={m.plural_raw()}
            onValueChange={(id: string | undefined) => {
              if (id) choice = id;
            }}
          />
        {/if}
        {#if plural}
          <p class="text-sm text-ink-light">{m.plural_help_intro()}</p>
          {#if plural.sources.length}
            <div class="grid gap-1 text-sm wrap-anywhere">
              <h3 class="font-semibold">{m.plural_sources()}</h3>
              <ul>
                {#each plural.sources as source (source.id)}
                  <li><bdi>{source.label}</bdi></li>
                {/each}
              </ul>
            </div>
          {/if}
        {/if}
        <AnalysisList
          rows={ranking}
          text={({ raw }: QvRow) => rankingText(raw?.content)}
          resetKey={choice}
          empty={noObservations}
          {compact}
        >
          {#snippet children(visible: readonly QvRow[])}
            <RankingList
              rows={visible}
              rowId={({ row }: QvRow) => `${uid}-community-${row.id}`}
              rank={({ row }: QvRow) => row.rank}
              rankWidth={numberColumns(formatExactAmount(ranking.length))}
              totalWidth={totalColumns + 1}
            >
              {#snippet children({ row, raw }: QvRow, rank: number | undefined)}
                {@const score =
                  "netHundredths" in row
                    ? formatSignedScore(row.netHundredths / 100)
                    : undefined}
                <PrioritizationRankingRow
                  {rank}
                  content={raw?.content}
                  {compact}
                >
                  {#if raw}
                    <QvRankingTally
                      item={raw}
                      voteScale={communityScale}
                      {score}
                    />
                  {:else if score}
                    <p
                      class="text-end text-lg/tight font-semibold tabular-nums"
                    >
                      {m.plural_score({ score })}
                    </p>
                  {/if}
                  {#if "netHundredths" in row}
                    <p
                      class="
                        mt-1 flex flex-wrap gap-x-3 text-xs wrap-anywhere
                        text-ink-light tabular-nums
                      "
                    >
                      <bdi
                        >{m.plural_adjusted_support({
                          score: adjustedAmount.format(
                            row.supportHundredths / 100,
                          ),
                        })}</bdi
                      >
                      <bdi
                        >{m.plural_adjusted_opposition({
                          score: adjustedAmount.format(
                            row.oppositionHundredths / 100,
                          ),
                        })}</bdi
                      >
                    </p>
                  {/if}
                </PrioritizationRankingRow>
              {/snippet}
            </RankingList>
          {/snippet}
        </AnalysisList>
      {:else}
        <p
          >{qv?.status === "open"
            ? m.qv_analysis_open()
            : qv?.status === "calculating"
              ? m.participant_conversation_loading()
              : qv?.status === "failed"
                ? m.authoring_action_failed()
                : m.polis_analysis_no_observations()}</p
        >
      {/if}
    </AnalysisReportSection>
  {/if}
  {#if compact && survey && hasSurvey}
    <AnalysisReportSection
      headingId={`${uid}-survey`}
      title={m.polis_analysis_survey_results()}
      action={{
        kind: "view-more",
        sectionLabel: m.polis_analysis_survey(),
        onselect: () => void selectSection("survey"),
      }}
    >
      {#if survey.kind === "report" && survey.hasSurvey && survey.groups[0]}
        <SurveyResultGroups
          compact
          groups={survey.groups}
          group={survey.groups[0]}
          observations={survey.groups[0]}
        />
      {:else}
        {@render noObservations()}
      {/if}
    </AnalysisReportSection>
  {/if}
</AnalysisReportLayout>
