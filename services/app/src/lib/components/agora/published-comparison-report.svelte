<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import type { ActivityReportScope } from "#lib/api/activity-report-scope.js";
  import type { ComparisonBallot } from "#lib/api/comparison-ballot.js";
  import {
    type ComparisonReport,
    comparisonReportOptions,
  } from "#lib/api/comparison-report.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import ComparisonRankingScore from "$ui/agora/comparison-ranking-score.svelte";
  import RankingList from "$ui/agora/ranking-list.svelte";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import AnalysisList from "./analysis-list.svelte";
  import { provideRoutedAnalysisSection } from "./analysis-navigation.js";
  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import { comparisonCheckpointLabel } from "./comparison-report-presentation.js";
  import LiveRankingRow from "./live-ranking-row.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import {
    isInitialReportRead,
    reportReadRetry,
  } from "./participant-activity-report.js";
  import type { ParticipantCounts } from "./participant-count-details.js";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import { rankingContent } from "./ranking-content.js";
  import { provideReportTranslations } from "./report-translations.svelte.js";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";

  let {
    scope,
    personalBallot,
  }: { scope: ActivityReportScope; personalBallot?: ComparisonBallot } =
    $props();
  const uid = $props.id();
  const selectedText = provideReportTranslations(() => scope.locale);
  const navId = `${uid}-navigation`;
  const rankingId = `${uid}-ranking`;
  const reader = $derived(scope.getUserId?.());
  const liveOptions = $derived(comparisonReportOptions({ scope }));
  const liveQuery = createQuery(() => liveOptions);
  const liveRefresh = getLiveRefresh();
  const cache = useQueryClient();
  function observeReport() {
    if (!scope.client || (scope.getUserId && !reader)) return;
    const options = liveOptions;
    const { conversationSlugId, audience } = scope;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "comparisons",
      onComparisonItems: discardPause,
      onVisibilityChange() {
        if (audience === "participant") discardPause();
      },
      async refresh() {
        if (options !== liveOptions) return;
        // A failed checkpoint stops polling. Retry that same selection when
        // connectivity returns without replacing it with the latest frame.
        if (checkpointSlugId !== undefined && checkpointQuery.isError)
          void checkpointQuery.refetch({ cancelRefetch: false });
        await refreshLiveReportQueries({
          cache,
          filters: { queryKey: options.queryKey, exact: true },
        });
      },
    });
  }
  $effect(observeReport);
  const checkpointSlugId = $derived(
    page.url.searchParams.get("checkpoint") ?? undefined,
  );
  const checkpointQuery = createQuery(() =>
    comparisonReportOptions({
      scope,
      checkpointSlugId,
      enabled: checkpointSlugId !== undefined,
    }),
  );
  const live = $derived(
    !liveQuery.isError || isTransientReadFailure(liveQuery.error)
      ? liveQuery.data
      : undefined,
  );
  const playbackScope = $derived(
    checkpointSlugId === undefined && live?.kind === "report" && !live.isClosed
      ? JSON.stringify([
          scope.conversationSlugId,
          reader,
          scope.audience,
          scope.locale,
        ])
      : undefined,
  );
  let playback = $derived<{
    scope: string | undefined;
    paused?: ComparisonReport;
  }>({ scope: playbackScope });
  const paused = $derived(playback.paused);

  function discardPause() {
    playback = { scope: playbackScope };
  }

  const current = $derived(
    live?.kind === "report" ? (paused ?? live) : undefined,
  );
  const selected = $derived(
    checkpointSlugId === undefined
      ? current
      : !checkpointQuery.isError ||
          isTransientReadFailure(checkpointQuery.error)
        ? checkpointQuery.data
        : undefined,
  );
  const frame = $derived.by(() => {
    if (!current || selected?.kind !== "report") return;
    const frozen = selected.frame;
    if (!paused || !frozen || live?.kind !== "report" || !live.frame)
      return frozen;

    // Freeze ranks and counts, not reading preferences or erasures.
    const latestRows = new Map(
      live.frame.ranking.map((row) => [row.itemSlugId, row]),
    );
    return {
      ...frozen,
      ranking: frozen.ranking.map((row): typeof row => {
        const latest = latestRows.get(row.itemSlugId);
        if (!latest) return row;
        if (latest.isDeleted)
          return {
            ...row,
            isDeleted: true,
            externalUrl: null,
            displayContent: null,
            redactionReason: latest.redactionReason,
          };
        if (row.isDeleted) return row;
        const { displayContent } = latest;
        return displayContent.sourceVersion === row.displayContent.sourceVersion
          ? { ...row, displayContent }
          : row;
      }),
    };
  });
  const problem = $derived(reportReadRetry([liveQuery, checkpointQuery]));
  const unavailable = $derived(
    live?.kind === "unavailable" || selected?.kind === "unavailable",
  );
  const restriction = $derived(
    live?.kind === "restricted"
      ? live.reason
      : selected?.kind === "restricted"
        ? selected.reason
        : undefined,
  );
  const checkpoints = $derived(
    (current?.checkpoints ?? []).map((row) => {
      const label = comparisonCheckpointLabel(row);
      return {
        id: row.checkpointSlugId,
        day: new Date(row.createdAt).toISOString().slice(0, 10),
        name: label,
        reason: label,
      };
    }),
  );
  const selectedCheckpoint = $derived(
    checkpoints.find(({ id }) => id === checkpointSlugId),
  );
  const personal = $derived.by(() => {
    if (scope.audience !== "participant" || !personalBallot?.ranking) return;
    const items = new Map(
      personalBallot.items.map((item) => [item.slugId, item.displayContent]),
    );
    return {
      method: personalBallot.comparisonMethod,
      rankWidth: formatExactAmount(personalBallot.ranking.length).length,
      rows: personalBallot.ranking.flatMap((id, index) => {
        const display = items.get(id);
        // The ballot supplies an ordered list, not scores. Keep the original
        // position even if an earlier statement is no longer available.
        return display?.status === "available"
          ? [{ id, rank: index + 1, displayContent: display }]
          : [];
      }),
    };
  });
  type PersonalRow = NonNullable<typeof personal>["rows"][number];
  type CommunityRow = NonNullable<typeof frame>["ranking"][number];
  const rankWidth = $derived(
    (frame?.ranking ?? []).reduce(
      (width, { avgRank }) =>
        avgRank === null
          ? width
          : Math.max(width, formatExactAmount(avgRank).length),
      1,
    ),
  );
  function rankingText(row: {
    displayContent: Parameters<typeof rankingContent>[0];
  }) {
    const display = row.displayContent;
    const content =
      (display?.status === "available" ? selectedText(display) : undefined) ??
      rankingContent(display);
    return content && prioritizationItemText(content);
  }

  const hasSurvey = $derived(
    !unavailable &&
      (live?.kind === "report" || live?.kind === "restricted") &&
      (live.hasSurvey === true ||
        ((selected?.kind === "report" || selected?.kind === "restricted") &&
          selected.hasSurvey === true)),
  );
  const publication = $derived(
    current && selected?.kind === "report"
      ? {
          method: "comparisons" as const,
          surveyFrame: frame?.surveyFrame,
          paused: !!paused,
          query: checkpointSlugId === undefined ? liveQuery : checkpointQuery,
        }
      : undefined,
  );
  const surveyScope = $derived({
    ...scope,
    comparison: { checkpointSlugId },
  });
  type Section = "summary" | "ranking" | "survey" | "personal";
  const sections = $derived([
    { value: "summary", label: m.comparison_analysis_summary() },
    ...(personal
      ? [
          {
            value: "personal" as const,
            label: m.comparison_analysis_personal(),
          },
        ]
      : []),
    { value: "ranking", label: m.comparison_analysis_community() },
    ...(hasSurvey
      ? [{ value: "survey" as const, label: m.polis_analysis_survey() }]
      : []),
  ] as const);
  const tab = $derived.by(() => {
    const view = page.url.searchParams.get("view");
    if (view === "personal" && personal) return view;
    if (
      view === "survey" &&
      (hasSurvey || (!unavailable && !restriction && !publication))
    )
      return view;
    return view === "ranking" || (view === null && checkpointSlugId)
      ? "ranking"
      : "summary";
  });
  provideRoutedAnalysisSection(() => tab);
  const compact = $derived(tab === "summary");
  export function displayedCounts(): ParticipantCounts | undefined {
    if (restriction || unavailable || live?.kind !== "report") return undefined;
    if (!frame) return undefined;
    return {
      kind: "comparisons",
      reportScope: `${scope.conversationSlugId}:${checkpointSlugId ?? ""}`,
      displayed: frame.counts,
      latest: live.frame?.counts,
    };
  }

  function selectCheckpoint(checkpoint: { id: string } | undefined) {
    discardPause();
    const url = new URL(page.url.href);
    if (checkpoint) {
      url.searchParams.set("checkpoint", checkpoint.id);
      if (tab !== "survey") url.searchParams.set("view", "ranking");
    } else {
      url.searchParams.delete("checkpoint");
    }
    void goto(url, { state: page.state, reset: false, replace: true });
  }

  function togglePlayback() {
    if (checkpointSlugId !== undefined) {
      selectCheckpoint(undefined);
      void liveQuery.refetch();
    } else if (paused) {
      discardPause();
      void liveQuery.refetch({ cancelRefetch: false });
    } else if (playback.scope && live?.kind === "report") {
      playback = { scope: playback.scope, paused: live };
    }
  }

  const showPersonal = $derived(
    personal !== undefined &&
      (tab === "personal" || (compact && checkpointSlugId === undefined)),
  );
  let reportTabs = $state.raw<{ reveal(next: Section): Promise<void> }>();
  // Personal rankings can render independently of the first live read.
  // Keep mounted tabs in place on refresh so they retain focus.
  const initialLoading = $derived(
    scope.audience === "participant" &&
      !showPersonal &&
      !reportTabs &&
      isInitialReportRead(liveQuery) &&
      !problem &&
      !restriction &&
      !unavailable &&
      selected?.kind !== "missing-checkpoint",
  );
</script>

{#snippet analysisTabs()}
  <RoutedAnalysisTabs
    bind:this={reportTabs}
    id={navId}
    {sections}
    value={tab}
    defaultView="summary"
  />
{/snippet}

{#snippet empty()}
  <p class="text-sm text-ink-light">{m.polis_analysis_no_observations()}</p>
{/snippet}

{#snippet checkpointFallback()}
  {#if selected?.kind === "missing-checkpoint"}
    <p role="status">{m.polis_analysis_no_observations()}</p>
    <Button
      variant="neutral"
      onclick={() => {
        selectCheckpoint(undefined);
      }}
    >
      {m.polis_controls_live()}
    </Button>
  {:else if !problem}
    <ActivitySkeleton view="analysis" />
  {/if}
{/snippet}

<AnalysisReportLayout>
  {#snippet controls()}
    {#if current && tab !== "personal" && !restriction && !unavailable && selected?.kind !== "missing-checkpoint"}
      <CheckpointTimeline
        {checkpoints}
        {selectedCheckpoint}
        closed={current.isClosed}
        oncheckpoint={selectCheckpoint}
        playback={{ paused: paused !== undefined, ontoggle: togglePlayback }}
      />
    {/if}
  {/snippet}
  {#snippet navigation()}
    {#if scope.audience === "management"}
      <ParticipantActionBar
        list={analysisTabs}
        counts={tab === "survey" ? undefined : displayedCounts()}
      />
    {:else if !initialLoading}
      {@render analysisTabs()}
    {/if}
  {/snippet}
  {#if personal && showPersonal}
    {#snippet personalHelp()}
      <PrioritizationHelp
        topic="personal"
        method={personal.method}
        hasScores={false}
        allowExternalLinks={false}
      />
    {/snippet}
    <AnalysisReportSection
      title={m.comparison_analysis_personal()}
      headingId={`${uid}-personal`}
      action={compact
        ? {
            kind: "view-more",
            sectionLabel: m.comparison_analysis_personal(),
            onselect: () => void reportTabs?.reveal("personal"),
          }
        : { kind: "detail", controls: personalHelp }}
    >
      <p class="mt-1 text-sm text-ink-light">
        {m.comparison_analysis_personal_description()}
      </p>
      <AnalysisList rows={personal.rows} text={rankingText} {compact} {empty}>
        {#snippet children(rows: readonly PersonalRow[])}
          <RankingList
            {rows}
            rowId={(row: PersonalRow) => `${uid}-personal-${row.id}`}
            rank={(row: PersonalRow) => row.rank}
            rankWidth={personal.rankWidth}
          >
            {#snippet children(row: PersonalRow, rank: number | undefined)}
              <LiveRankingRow
                {scope}
                itemSlugId={row.id}
                {rank}
                displayContent={row.displayContent}
                {compact}
              />
            {/snippet}
          </RankingList>
        {/snippet}
      </AnalysisList>
    </AnalysisReportSection>
  {/if}
  {#if initialLoading}
    <ActivitySkeleton view="analysis" />
  {:else if tab === "survey"}
    {#if problem}
      <ReadRetry
        message={m.participant_conversation_load_error()}
        {...problem}
      />
    {/if}
    {#if hasSurvey || checkpointSlugId !== undefined}
      <ActivitySurveyReport
        scope={surveyScope}
        {publication}
        restriction={unavailable ? "unavailable" : restriction}
        checkpointFallback={checkpointSlugId !== undefined &&
        !publication &&
        !restriction &&
        !unavailable
          ? checkpointFallback
          : undefined}
        configured={hasSurvey}
        headingId={rankingId}
      />
    {:else if !problem}
      <ActivitySkeleton view="analysis" />
    {/if}
  {:else if tab !== "personal"}
    {#snippet communityHelp()}
      {#if current && frame}
        <PrioritizationHelp
          topic="community"
          method={current.method}
          hasScores={frame.ranking.some((row) => row.score !== null)}
          allowExternalLinks={false}
        />
      {/if}
    {/snippet}
    <AnalysisReportSection
      title={m.comparison_analysis_community()}
      headingId={rankingId}
      action={!frame?.ranking.length
        ? undefined
        : compact
          ? {
              kind: "view-more",
              sectionLabel: m.comparison_analysis_community(),
              onselect: () => void reportTabs?.reveal("ranking"),
            }
          : { kind: "detail", controls: communityHelp }}
    >
      {#if restriction}
        <p role="status">
          {restriction === "while_closed"
            ? m.comparison_report_waiting_for_close()
            : m.comparison_report_facilitators_only()}
        </p>
      {:else if unavailable}
        <p role="status">{m.participant_conversation_not_found()}</p>
      {:else if selected?.kind === "missing-checkpoint"}
        {@render checkpointFallback()}
      {:else}
        {#if problem}
          <ReadRetry
            message={m.participant_conversation_load_error()}
            {...problem}
          />
        {/if}
        {#if frame && current}
          <p class="mt-1 text-sm text-ink-light">
            {current.method === "bws"
              ? m.comparison_analysis_bws_description()
              : m.comparison_analysis_pairwise_description()}
          </p>
          {#if frame.servedInputMode}
            <p class="text-sm text-ink-light">
              {frame.servedInputMode === "closing"
                ? m.result_inputs_closing()
                : m.result_inputs_live()}
            </p>
          {/if}
          <AnalysisList
            rows={frame.ranking}
            text={rankingText}
            {compact}
            resetKey={checkpointSlugId}
            {empty}
          >
            {#snippet children(rows: readonly CommunityRow[])}
              <RankingList
                {rows}
                rowId={(row: CommunityRow) =>
                  `${uid}-ranking-${row.itemSlugId}`}
                rank={(row: CommunityRow) => row.avgRank ?? undefined}
                {rankWidth}
              >
                {#snippet children(row: CommunityRow, rank: number | undefined)}
                  <LiveRankingRow
                    {scope}
                    itemSlugId={row.itemSlugId}
                    {rank}
                    displayContent={row.displayContent}
                    redactionReason={row.isDeleted
                      ? row.redactionReason
                      : undefined}
                    {compact}
                  >
                    <ComparisonRankingScore
                      score={row.score ?? undefined}
                      community
                    />
                  </LiveRankingRow>
                {/snippet}
              </RankingList>
            {/snippet}
          </AnalysisList>
        {:else if current && selected?.kind === "report"}
          <p>{m.polis_analysis_no_observations()}</p>
        {:else if !problem}
          <ActivitySkeleton view="analysis" />
        {/if}
      {/if}
    </AnalysisReportSection>
    {#if compact && hasSurvey && publication && !paused}
      <ActivitySurveyReport
        scope={surveyScope}
        {publication}
        {restriction}
        configured={hasSurvey}
        headingId={`${uid}-survey`}
        summary={() => void reportTabs?.reveal("survey")}
      />
    {/if}
  {/if}
</AnalysisReportLayout>
