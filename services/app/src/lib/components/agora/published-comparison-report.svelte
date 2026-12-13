<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import type { ComparisonBallot } from "#lib/api/comparison-ballot.js";
  import {
    type ComparisonReport,
    comparisonReportOptions,
    type ComparisonReportScope,
  } from "#lib/api/comparison-report.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import ComparisonRankingScore from "$ui/agora/comparison-ranking-score.svelte";
  import Button from "$ui/shared/button.svelte";

  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import LiveRankingRow from "./live-ranking-row.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import { isInitialReportRead } from "./participant-activity-report.js";
  import type { ParticipantCounts } from "./participant-count-details.js";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";

  let {
    scope,
    personalBallot,
  }: { scope: ComparisonReportScope; personalBallot?: ComparisonBallot } =
    $props();
  const uid = $props.id();
  const navId = `${uid}-navigation`;
  const rankingId = `${uid}-ranking`;
  const reader = $derived(
    scope.audience === "management" ? scope.getUserId() : undefined,
  );
  const liveOptions = $derived(comparisonReportOptions({ scope }));
  const liveQuery = createQuery(() => liveOptions);
  const liveRefresh = getLiveRefresh();
  const cache = useQueryClient();
  function observeReport() {
    if (!scope.client || (scope.audience === "management" && !reader)) return;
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
  const frame = $derived(
    current && selected?.kind === "report" ? selected.frame : undefined,
  );
  const problem = $derived(
    liveQuery.isError ||
      (checkpointSlugId !== undefined && checkpointQuery.isError),
  );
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
    (current?.checkpoints ?? []).map((row, index) => {
      const reason = row.reasons.at(0);
      const label =
        reason?.reason === "conversation_closed"
          ? m.conversation_status_closed()
          : reason?.reason === "major_participation_milestone"
            ? m.comparison_checkpoint_participants({
                count: formatExactAmount(reason.participantCount),
              })
            : reason?.reason === "major_vote_milestone"
              ? m.comparison_checkpoint_comparisons({
                  count: formatExactAmount(reason.voteCount),
                })
              : formatExactAmount(index + 1);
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
  const rankWidth = $derived(
    frame?.ranking.reduce(
      (width, { avgRank }) =>
        avgRank === null
          ? width
          : Math.max(width, formatExactAmount(avgRank).length),
      1,
    ),
  );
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
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  const tab = $derived.by(() => {
    const view = page.url.searchParams.get("view");
    if (view === "personal" && personal) return view;
    if (view === "survey") return view;
    return view === "ranking" || (view === null && checkpointSlugId)
      ? "ranking"
      : "summary";
  });
  const compact = $derived(tab === "summary");
  const summaryLimit = 3;
  export function displayedCounts(): ParticipantCounts | undefined {
    if (restriction || unavailable || live?.kind !== "report") return undefined;
    const displayedFrame = tab === "survey" ? live.frame : frame;
    if (!displayedFrame) return undefined;
    return {
      kind: "comparisons",
      displayed: displayedFrame.counts,
      latest: live.frame?.counts,
    };
  }

  function selectCheckpoint(checkpoint: { id: string } | undefined) {
    discardPause();
    const url = new URL(page.url.href);
    if (checkpoint) {
      url.searchParams.set("checkpoint", checkpoint.id);
      url.searchParams.set("view", "ranking");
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
  // Only wait on the first live read. Survey and an existing personal
  // ranking can be used without it, and mounted tabs keep focus on refresh.
  const initialLoading = $derived(
    scope.audience === "participant" &&
      tab !== "survey" &&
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

<AnalysisReportLayout>
  {#snippet controls()}
    {#if current && tab !== "survey" && tab !== "personal" && !restriction && !unavailable}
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
      {#if personal.rows.length}
        <ol
          class="@container/ranking mt-4 divide-y divide-sky-lighter"
          style:--rank-width={`${personal.rankWidth}ch`}
        >
          {#each compact ? personal.rows.slice(0, summaryLimit) : personal.rows as row (row.id)}
            <LiveRankingRow
              {scope}
              itemSlugId={row.id}
              id={`${uid}-personal-${row.id}`}
              rank={row.rank}
              displayContent={row.displayContent}
              {compact}
            />
          {/each}
        </ol>
      {:else}
        <p class="text-sm text-ink-light">
          {m.polis_analysis_no_observations()}
        </p>
      {/if}
    </AnalysisReportSection>
  {/if}
  {#if initialLoading}
    <ActivitySkeleton view="analysis" />
  {:else if tab === "survey"}
    <ActivitySurveyReport {scope} {restriction} headingId={rankingId} />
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
        <p role="status">{m.polis_analysis_no_observations()}</p>
        <Button
          variant="neutral"
          onclick={() => {
            selectCheckpoint(undefined);
          }}>{m.polis_controls_live()}</Button
        >
      {:else}
        {#if problem}
          <p role="status">{m.participant_conversation_load_error()}</p>
          <Button
            variant="neutral"
            loading={(liveQuery.isError && liveQuery.isFetching) ||
              (checkpointQuery.isError && checkpointQuery.isFetching)}
            onclick={() => {
              if (liveQuery.isError) void liveQuery.refetch();
              if (checkpointSlugId !== undefined && checkpointQuery.isError)
                void checkpointQuery.refetch();
            }}>{m.auth_retry()}</Button
          >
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
          {#if frame.ranking.length}
            <ol
              class="@container/ranking mt-4 divide-y divide-sky-lighter"
              style:--rank-width={`${rankWidth}ch`}
            >
              {#each compact ? frame.ranking.slice(0, summaryLimit) : frame.ranking as row (row.itemSlugId)}
                <LiveRankingRow
                  {scope}
                  itemSlugId={row.itemSlugId}
                  id={`${uid}-ranking-${row.itemSlugId}`}
                  rank={row.avgRank ?? undefined}
                  displayContent={row.displayContent}
                  {compact}
                >
                  <ComparisonRankingScore
                    score={row.score ?? undefined}
                    community
                  />
                </LiveRankingRow>
              {/each}
            </ol>
          {:else}
            <p class="text-sm text-ink-light">
              {m.polis_analysis_no_observations()}
            </p>
          {/if}
        {:else if current && selected?.kind === "report"}
          <p>{m.polis_analysis_no_observations()}</p>
        {:else if !problem}
          <ActivitySkeleton view="analysis" />
        {/if}
      {/if}
    </AnalysisReportSection>
  {/if}
</AnalysisReportLayout>
