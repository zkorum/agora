<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import type {
    ComparisonRankingItem,
    QvAnalysisItem,
  } from "$logic/agora/prioritization-analysis.js";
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
  import Select from "$ui/shared/select.svelte";

  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import OpinionGroups from "./polis-analysis/opinion-groups.svelte";
  import OpinionResult from "./polis-analysis/opinion-result.svelte";
  import {
    previewReportFrame,
    type PreviewVotingReportInput,
  } from "./preview-report-input.js";
  import PreviewSurveyReport from "./preview-survey-report.svelte";
  import { inputModeLabel } from "./published-result-review.js";

  let {
    analysis,
    mapping,
    closed,
    personal,
    showPersonal,
    surveyActions,
    exportAction,
  }: {
    analysis: PreviewVotingReportInput;
    mapping: boolean;
    closed: boolean;
    personal: readonly (ComparisonRankingItem | QvAnalysisItem)[];
    showPersonal: boolean;
    surveyActions?: Snippet<[string]>;
    exportAction?: Snippet;
  } = $props();
  const uid = $props.id();
  const navigationId = `${uid}-nav`;
  const sections = $derived([
    ...(mapping
      ? [
          { value: "groups", label: m.polis_analysis_groups() },
          {
            value: "statements",
            label: m.prioritization_analysis_statements(),
          },
        ]
      : [
          { value: "community", label: m.comparison_analysis_community() },
          { value: "personal", label: m.comparison_analysis_personal() },
        ]),
    { value: "survey", label: m.polis_analysis_survey() },
  ]);
  let tab = $derived(
    showPersonal && !mapping ? "personal" : mapping ? "groups" : "community",
  );
  async function selectSection(next: typeof tab) {
    tab = next;
    await focusAnalysisSection({
      navigationId,
      headingId: `${uid}-${next === "survey" ? (surveyActions ? "own" : "survey") : "result"}`,
    });
  }
  let checkpointId = $state<string>();
  const frame = $derived(
    previewReportFrame({
      analysis,
      checkpointId: tab === "survey" ? undefined : checkpointId,
    }),
  );
  const mapReport = $derived(frame.mapping);
  const comparison = $derived(frame.comparison);
  const checkpoints = $derived(
    analysis.kind === "mapping" || analysis.kind === "comparisons"
      ? analysis.checkpoints.map(({ id, day, name, reason }) => ({
          id,
          day,
          name,
          reason,
        }))
      : [],
  );
  const presentation = $derived(mapReport?.presentation);
  const opinionsById = $derived(
    new Map(presentation?.opinions.map((opinion) => [opinion.id, opinion])),
  );
  let group = $derived(presentation?.candidate.groups[0]?.id);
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
    comparison?.ranking.reduce(
      (width, { avgRank }) =>
        avgRank === null
          ? width
          : Math.max(width, numberColumns(formatExactAmount(avgRank))),
      1,
    ),
  );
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
  const ranking = $derived(plural?.items ?? ready?.items ?? []);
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

<AnalysisReportLayout
  actions={analysis.kind === "mapping" ? exportAction : undefined}
>
  {#snippet controls()}
    {#if (analysis.kind === "mapping" || analysis.kind === "comparisons") && tab !== "personal" && tab !== "survey"}
      <CheckpointTimeline
        {checkpoints}
        selectedCheckpoint={checkpoints.find(({ id }) => id === checkpointId)}
        {closed}
        oncheckpoint={(checkpoint: { id: string } | undefined) =>
          (checkpointId = checkpoint?.id)}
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
  {#if tab === "survey"}
    {@render surveyActions?.(`${uid}-own`)}
    <PreviewSurveyReport
      headingId={`${uid}-survey`}
      result={"survey" in analysis ? analysis.survey : analysis}
    />
  {:else}
    <AnalysisReportSection
      headingId={`${uid}-result`}
      title={sections.find(({ value }) => value === tab)?.label ??
        m.draft_preview_analysis()}
    >
      {#if analysis.kind === "mapping" && !checkpointId && analysis.stagedInputMode}
        <p class="text-sm text-ink-light">
          {m.result_inputs_title()}: {inputModeLabel(analysis.stagedInputMode)}
          {#if analysis.servedInputMode && analysis.servedInputMode !== analysis.stagedInputMode}
            {m.result_inputs_served({
              mode: inputModeLabel(analysis.servedInputMode),
            })}
          {/if}
        </p>
      {/if}
      {#if tab === "personal"}
        {#if personal.length}
          <ol
            class="@container/ranking mt-4 divide-y divide-sky-lighter"
            style:--rank-width={`${numberColumns(formatExactAmount(personal.length))}ch`}
          >
            {#each personal as item, index (item.id)}
              <!-- Completed practice comparisons return the exact order; QV supplies tied ranks. -->
              <PrioritizationRankingRow
                id={`${uid}-personal-${item.id}`}
                rank={"netUnits" in item ? item.rank : index + 1}
                content={item.content}
                compact={false}
              >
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
            {/each}
          </ol>
        {:else}
          <p class="text-sm text-ink-light"
            >{m.polis_analysis_no_observations()}</p
          >
        {/if}
      {:else if analysis.kind === "restricted"}
        <p
          >{analysis.reason === "while_closed"
            ? m.mapping_report_waiting_for_close()
            : m.mapping_report_facilitators_only()}</p
        >
      {:else if analysis.kind === "unavailable"}
        <p>{m.participant_conversation_not_found()}</p>
      {:else if presentation && mapReport?.counters}
        {#if tab === "groups"}
          <OpinionGroups
            participant
            snapshot={mapReport.counters}
            {opinionsById}
            candidate={presentation.candidate}
            mode="groups"
            selected={group}
            onselect={(id: string) => (group = id)}
            onviewsurvey={undefined}
          />
        {:else}
          {#each presentation.opinions as opinion (opinion.id)}
            <OpinionResult
              participant
              {opinion}
              groups={presentation.candidate.groups}
              total={mapReport.counters.participantCount}
            />
          {:else}<p>{m.polis_analysis_no_observations()}</p>{/each}
        {/if}
      {:else if comparison?.ranking.length}
        <ol
          class="@container/ranking mt-4 divide-y divide-sky-lighter"
          style:--rank-width={`${comparisonWidth}ch`}
        >
          {#each comparison.ranking as row (row.id)}
            <PrioritizationRankingRow
              id={`${uid}-community-${row.id}`}
              rank={row.avgRank ?? undefined}
              content={row.content}
              compact={false}
            >
              <ComparisonRankingScore
                score={row.score ?? undefined}
                community
              />
            </PrioritizationRankingRow>
          {/each}
        </ol>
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
        {#if ranking.length}
          <ol
            class={[
              "@container/ranking divide-y divide-sky-lighter",
              !plural && "mt-4",
            ]}
            style:--rank-width={`${numberColumns(formatExactAmount(ranking.length))}ch`}
            style:--total-width={`${totalColumns + 1}ch`}
          >
            {#each ranking as row (row.id)}
              {@const raw = rawItems.get(row.id)}
              {@const score =
                "netHundredths" in row
                  ? formatSignedScore(row.netHundredths / 100)
                  : undefined}
              <PrioritizationRankingRow
                id={`${uid}-community-${row.id}`}
                rank={row.rank}
                content={raw?.content}
                compact={false}
              >
                {#if raw}
                  <QvRankingTally
                    item={raw}
                    voteScale={communityScale}
                    {score}
                  />
                {:else if score}
                  <p class="text-end text-lg/tight font-semibold tabular-nums">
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
            {/each}
          </ol>
        {:else}
          <p class="text-sm text-ink-light"
            >{m.polis_analysis_no_observations()}</p
          >
        {/if}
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
</AnalysisReportLayout>
