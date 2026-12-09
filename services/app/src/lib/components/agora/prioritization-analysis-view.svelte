<script lang="ts">
  import { onMount, type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import {
    type ComparisonAnalysis,
    type ComparisonRankingItem,
    personalQvRanking,
  } from "$logic/agora/prioritization-analysis.js";
  import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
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
  import SurveyQuestionResults from "$ui/agora/survey-question-results.svelte";
  import Button from "$ui/shared/button.svelte";
  import DefaultStar from "$ui/shared/default-star.svelte";
  import Select from "$ui/shared/select.svelte";

  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import PluralRankingSourceDetails from "./plural-ranking-source-details.svelte";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import type { ResolveRankingSource } from "./ranking-source-navigation.js";
  import type {
    ObserveReportFrame,
    PrioritizationReport,
  } from "./view-types.js";

  let {
    sample: result,
    hasConfiguredSurvey,
    resolveSource,
    access,
    allowExternalLinks = true,
  }: {
    sample: PrioritizationReport;
    hasConfiguredSurvey: boolean;
    resolveSource?: ResolveRankingSource;
    allowExternalLinks?: boolean;
    access:
      | { audience: "facilitator"; status: "draft" | "open" | "closed" }
      | {
          audience: "participant";
          status: "open" | "closed";
          openPersonalRanking: boolean;
          surveyActions: Snippet<[string]> | undefined;
          personalRanking: readonly ComparisonRankingItem[];
          personalQvAllocation: readonly QvAllocationRow[];
          observeReportFrame?: ObserveReportFrame;
        };
  } = $props();

  const participant = $derived(
    access.audience === "participant" ? access : undefined,
  );
  const closed = $derived(access.status === "closed");
  const uid = $props.id();
  let selectedId = $state<number>();
  const comparison = $derived("current" in result ? result : undefined);
  const selectedCheckpoint = $derived(
    selectedId === undefined
      ? undefined
      : comparison?.checkpoints.find(
          (checkpoint) => checkpoint.id === selectedId,
        ),
  );
  const comparisonSnapshot = $derived(
    selectedCheckpoint?.snapshot ?? comparison?.current,
  );
  const surveyFrame = $derived(
    result.method === "qv" ? result : comparisonSnapshot,
  );
  const survey = $derived(surveyFrame?.survey ?? []);
  const tally = $derived(
    result.method === "qv" && closed ? result.tally : undefined,
  );
  const rankingOptions = $derived(
    result.method === "qv" ? result.rankingOptions : undefined,
  );
  let selectedOption = $state<string>();
  const requestedOption = $derived(
    selectedOption === "raw" ||
      rankingOptions?.plural.some(
        (o) => o.id === selectedOption && o.status === "available",
      )
      ? selectedOption
      : (rankingOptions?.effectiveDefaultId ?? "raw"),
  );
  const choice = $derived(
    rankingOptions?.plural.find((option) => option.id === requestedOption),
  );
  const adjusted = $derived(
    closed && choice?.status === "available" ? choice : undefined,
  );
  const unavailableDefault = $derived(
    closed &&
      rankingOptions?.plural.find(
        (option) =>
          option.id === rankingOptions.configuredDefaultId &&
          option.status === "notCalculated",
      ),
  );
  const coverageNote = $derived.by(() => {
    const coverage = adjusted?.coverage;
    if (!coverage || coverage.status === "withheld") return undefined;
    if (coverage.status === "sourcesOmitted") return m.plural_sources_omitted();
    if (coverage.matchedAnySource === 0) return m.plural_no_matches();
    const counts = {
      count: formatExactAmount(coverage.matchedEverySource),
      total: formatExactAmount(coverage.eligibleBallots),
    };
    return coverage.sources.length === 1
      ? m.plural_overlap_single(counts)
      : m.plural_overlap_all(counts);
  });
  const rankingChoices = $derived([
    { value: "raw", label: m.plural_raw() },
    ...(rankingOptions?.plural ?? []).map((option) => ({
      value: option.id,
      label: option.label,
      disabled: option.status === "notCalculated" || !closed,
      description:
        option.status === "notCalculated"
          ? m.plural_not_calculated()
          : undefined,
    })),
  ]);
  // Reserve tabular-number columns for the whole ranking, not just this page.
  // Intl may insert zero-width direction marks around a localized sign.
  function numberColumns(formatted: string) {
    return formatted.replace(/\p{Cf}/gu, "").length;
  }
  type RankingScope = "community" | "personal";
  function getRanking(scope: RankingScope) {
    const { method } = result;
    if (method !== "qv") {
      const rows =
        (scope === "community"
          ? comparisonSnapshot?.communityRanking
          : participant?.personalRanking) ?? [];
      return {
        method,
        rows,
        hasScores: rows.some((item) => item.score !== undefined),
      };
    }

    const { allowOpposition } = result;
    if (scope === "community") {
      const rows = tally?.participantCount ? tally.rows : [];
      // The biggest side of a split tally need not have the biggest net vote.
      const voteScale = rows.reduce(
        (max, row) => Math.max(max, row.supportUnits, row.oppositionUnits),
        1,
      );
      return { method, rows, allowOpposition, voteScale };
    }

    const rows = personalQvRanking(participant?.personalQvAllocation ?? []);
    // Signed personal votes are sorted descending, before pagination.
    const voteScale = Math.max(
      1,
      rows[0]?.netUnits ?? 0,
      -(rows[rows.length - 1]?.netUnits ?? 0),
    );
    return { method, rows, allowOpposition, voteScale };
  }
  const communityRanking = $derived(getRanking("community"));
  const personalRanking = $derived(getRanking("personal"));
  const totals = $derived.by(() => {
    if (participant) return undefined;
    if (comparisonSnapshot) {
      return m.comparison_analysis_totals({
        participants: formatExactAmount(comparisonSnapshot.participantCount),
        comparisons:
          comparisonSnapshot.comparisonCount === undefined
            ? "—"
            : formatExactAmount(comparisonSnapshot.comparisonCount),
        statements: formatExactAmount(comparisonSnapshot.statementCount),
      });
    }
    if (tally)
      return m.qv_analysis_totals({
        participants: formatExactAmount(tally.participantCount),
        statements: formatExactAmount(tally.rows.length),
      });
    return undefined;
  });

  function subscribeToComparisonFrame() {
    if (!participant || !comparison) return;
    const { current } = comparison;
    return participant.observeReportFrame?.(
      () => selectedCheckpoint?.snapshot ?? current,
    );
  }
  $effect(subscribeToComparisonFrame);

  const tabs = $derived([
    { value: "summary", label: m.comparison_analysis_summary() },
    { value: "personal", label: m.comparison_analysis_personal() },
    { value: "community", label: m.comparison_analysis_community() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  const showSurvey = $derived(
    hasConfiguredSurvey ||
      survey.length > 0 ||
      Boolean(participant?.surveyActions),
  );
  const sections = $derived(
    tabs.filter(
      ({ value }) =>
        (value !== "personal" || participant) &&
        (value !== "survey" || showSurvey),
    ),
  );
  type Section = (typeof tabs)[number]["value"];
  const openPersonalRanking = $derived(
    participant?.openPersonalRanking ?? false,
  );
  let requestedTab = $derived<Section>(
    openPersonalRanking ? "personal" : "summary",
  );
  const tab = $derived(
    sections.some(({ value }) => value === requestedTab)
      ? requestedTab
      : "summary",
  );
  onMount(() => {
    if (openPersonalRanking) void selectTab({ next: "personal" });
  });
  const summaryLimit = 3;
  const pageSize = 20;
  let visibleCount = $state(pageSize);
  snapshot({
    id: "qv-report-view",
    capture: () =>
      result.method === "qv"
        ? { option: selectedOption, section: tab }
        : undefined,
    restore: (
      saved: { option: string | undefined; section: Section } | undefined,
    ) => {
      if (!saved || result.method !== "qv") return;
      selectedOption = saved.option;
      requestedTab = saved.section;
    },
  });

  async function selectTab({
    next,
    focusPersonal = false,
  }: {
    next: Section;
    focusPersonal?: boolean;
  }) {
    if (next !== requestedTab) {
      visibleCount = pageSize;
      // Personal rankings exist only in the current frame. The public
      // ranking and survey can be explored at the same historical checkpoint.
      if (participant && next === "personal") {
        selectedId = undefined;
      }
      requestedTab = next;
    }
    const firstRanking =
      participant && !selectedCheckpoint ? "personal" : "community";
    const showMyAnswers =
      next === "survey" && focusPersonal && !!participant?.surveyActions;
    let heading: string = next;
    if (next === "summary") heading = firstRanking;
    else if (showMyAnswers) heading = "my-answers";
    await focusAnalysisSection({
      headingId: `${uid}-${heading}`,
      navigationId: `${uid}-nav`,
      revealSection: showMyAnswers,
    });
  }

  async function showNextPage(scope: RankingScope) {
    const firstNewRow = visibleCount;
    visibleCount += pageSize;
    await tick();
    document.getElementById(`${uid}-${scope}-${firstNewRow}`)?.focus();
  }

  function selectCheckpoint(
    checkpoint: ComparisonAnalysis["checkpoints"][number] | undefined,
  ) {
    if (checkpoint?.id !== selectedId) visibleCount = pageSize;
    selectedId = checkpoint?.id;
    if (checkpoint && participant && tab === "personal")
      requestedTab = "community";
  }
</script>

{#snippet ranking(scope: RankingScope, compact: boolean)}
  {@const community = scope === "community"}
  {@const list = community ? communityRanking : personalRanking}
  {@const plural = community ? adjusted : undefined}
  {@const rowCount = plural?.rows.length ?? list.rows.length}
  {@const unavailable = community && list.method === "qv" && !tally && !plural}
  {@const label = community
    ? m.comparison_analysis_community()
    : m.comparison_analysis_personal()}
  {#snippet rankingHelp()}
    {#if community && rankingOptions?.plural.length}
      <PrioritizationHelp
        topic="plural"
        audience={access.audience}
        {allowExternalLinks}
      />
    {:else if list.method === "qv"}
      <PrioritizationHelp
        topic={scope}
        method="qv"
        allowOpposition={list.allowOpposition}
        {allowExternalLinks}
      />
    {:else}
      <PrioritizationHelp
        topic={scope}
        method={list.method}
        {allowExternalLinks}
        hasScores={list.hasScores}
      />
    {/if}
  {/snippet}
  <AnalysisReportSection
    headingId={`${uid}-${scope}`}
    title={label}
    action={compact
      ? {
          kind: "view-more",
          sectionLabel: label,
          onselect: () => selectTab({ next: scope }),
        }
      : { kind: "detail", controls: rankingHelp }}
  >
    {#if community && rankingOptions?.plural.length}
      {#snippet choiceLabel(item: { value: string; label: string })}
        <span class="inline-flex items-center gap-1">
          {#if item.value === rankingOptions.configuredDefaultId}
            <DefaultStar active label={m.plural_default()} />
          {/if}
          <bdi>{item.label}</bdi>
        </span>
      {/snippet}
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-x-2">
          <Select
            type="single"
            variant="compact"
            items={rankingChoices}
            triggerLabel={choiceLabel}
            itemLabel={choiceLabel}
            dir={getTextDirection()}
            value={adjusted?.id ?? "raw"}
            triggerProps={{
              "aria-label": m.comparison_analysis_community(),
              "aria-describedby": coverageNote ? `${uid}-coverage` : undefined,
            }}
            placeholder={m.plural_raw()}
            onValueChange={(id: string | undefined) => {
              if (id) {
                selectedOption = id;
                visibleCount = pageSize;
              }
            }}
          />
          {#if adjusted}
            <PluralRankingSourceDetails ranking={adjusted} {resolveSource} />
          {/if}
          {#if compact}{@render rankingHelp()}{/if}
        </div>
        {#if !adjusted && unavailableDefault}
          <p class="text-sm text-ink-light"
            >{tally
              ? m.plural_raw_fallback({ name: unavailableDefault.label })
              : `${unavailableDefault.label} · ${m.plural_not_calculated()}`}</p
          >
        {:else if !adjusted && rankingOptions.plural.some((option) => option.status === "notCalculated")}
          <p class="text-sm text-ink-light">{m.plural_pending_options()}</p>
        {/if}
        {#if coverageNote}
          <div class="mt-2 text-sm wrap-anywhere">
            <h3 class="font-semibold">{m.plural_group_coverage()}</h3>
            <p id={`${uid}-coverage`} class="text-ink-light">{coverageNote}</p>
          </div>
        {/if}
      </div>
    {/if}
    {#if unavailable}
      <p class="mt-1 text-sm text-ink-light"
        >{closed ? m.polis_analysis_no_observations() : m.qv_analysis_open()}</p
      >
    {:else}
      {#if list.method !== "qv"}
        <p class="mt-1 text-sm text-ink-light">
          {!community
            ? m.comparison_analysis_personal_description()
            : list.method === "bws"
              ? m.comparison_analysis_bws_description()
              : m.comparison_analysis_pairwise_description()}
        </p>
      {/if}
      {#if rowCount > 0}
        {@const limit = compact ? summaryLimit : visibleCount}
        <ol
          class={["divide-y divide-sky-lighter", !plural && "mt-4"]}
          style:--rank-width={`${numberColumns(formatExactAmount(rowCount))}ch`}
          style:--total-width={plural
            ? `${plural.rows.reduce((width, row) => Math.max(width, numberColumns(formatSignedScore(row.adjustedScore))), 1) + 1}ch`
            : community && list.method === "qv" && list.allowOpposition
              ? `${numberColumns(formatSignedAmount(list.voteScale)) + 1}ch`
              : undefined}
        >
          {#if plural && list.method === "qv"}
            {#each plural.rows.slice(0, limit) as item, index (item.id)}
              <PrioritizationRankingRow
                id={`${uid}-${scope}-${index}`}
                rank={item.rank}
                content={item.content}
                {compact}
              >
                <QvRankingTally
                  {item}
                  allowOpposition={list.allowOpposition}
                  voteScale={list.voteScale}
                  score={formatSignedScore(item.adjustedScore)}
                />
              </PrioritizationRankingRow>
            {/each}
          {:else if list.method === "qv"}
            {#each list.rows.slice(0, limit) as item, index (item.id)}
              <PrioritizationRankingRow
                id={`${uid}-${scope}-${index}`}
                rank={item.rank}
                content={item.content}
                {compact}
              >
                <QvRankingTally
                  {item}
                  allowOpposition={list.allowOpposition}
                  voteScale={list.voteScale}
                />
              </PrioritizationRankingRow>
            {/each}
          {:else}
            {#each list.rows.slice(0, limit) as item, index (item.id)}
              <PrioritizationRankingRow
                id={`${uid}-${scope}-${index}`}
                rank={index + 1}
                content={item.content}
                {compact}
              >
                <ComparisonRankingScore score={item.score} {community} />
              </PrioritizationRankingRow>
            {/each}
          {/if}
        </ol>
        {#if !compact && rowCount > visibleCount}
          <Button
            variant="quiet"
            size="control"
            onclick={() => showNextPage(scope)}
          >
            {m.common_see_more()}
          </Button>
        {/if}
      {:else}
        <p class="mt-4 text-sm text-ink-light"
          >{!community && list.method === "qv"
            ? m.qv_analysis_no_ballot()
            : m.polis_analysis_no_observations()}</p
        >
      {/if}
    {/if}
  </AnalysisReportSection>
{/snippet}

<AnalysisReportLayout {totals}>
  {#snippet controls()}
    {#if comparison}
      <CheckpointTimeline
        checkpoints={comparison.checkpoints}
        {selectedCheckpoint}
        {closed}
        oncheckpoint={selectCheckpoint}
      />
    {/if}
  {/snippet}
  {#snippet navigation()}
    <AnalysisSectionNavigation
      id={`${uid}-nav`}
      {sections}
      value={tab}
      onselect={(next: Section) => selectTab({ next, focusPersonal: true })}
    />
  {/snippet}
  {#if tab === "summary"}
    {#if participant && !selectedCheckpoint}{@render ranking(
        "personal",
        true,
      )}{/if}
    {@render ranking("community", true)}
  {:else if tab === "survey"}
    {@render participant?.surveyActions?.(`${uid}-my-answers`)}
  {:else}
    {@render ranking(tab, false)}
  {/if}
  {#if tab === "survey" || (tab === "summary" && showSurvey)}
    <AnalysisReportSection
      headingId={`${uid}-survey`}
      title={m.polis_analysis_survey_results()}
      action={tab === "summary" &&
      (survey.length > 0 || participant?.surveyActions)
        ? {
            kind: "view-more",
            sectionLabel: m.polis_analysis_survey(),
            onselect: () =>
              selectTab({
                next: "survey",
                focusPersonal: !survey.length,
              }),
          }
        : undefined}
    >
      <SurveyQuestionResults
        compact={tab === "summary"}
        results={tab === "survey" && !participant
          ? (surveyFrame?.facilitatorSurvey ?? survey)
          : survey}
        scopeLabel={m.polis_analysis_all_participants()}
      />
    </AnalysisReportSection>
  {/if}
</AnalysisReportLayout>
