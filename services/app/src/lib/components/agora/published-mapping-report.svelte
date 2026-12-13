<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import {
    type MappingAnalysisView,
    mappingLabelsOptions,
    type MappingReport,
    mappingReportOptions,
    type MappingReportScope,
    readMappingAnalysisView,
  } from "#lib/api/mapping-report.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import Button from "$ui/shared/button.svelte";
  import Select from "$ui/shared/select.svelte";

  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import { getLiveRefresh } from "./live-refresh.js";
  import {
    mappingCheckpointLabel,
    mappingFramePresentation,
  } from "./mapping-report-presentation.js";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import { isInitialReportRead } from "./participant-activity-report.js";
  import type { ParticipantCounts } from "./participant-count-details.js";
  import OpinionGroups from "./polis-analysis/opinion-groups.svelte";
  import OpinionResult from "./polis-analysis/opinion-result.svelte";
  import VoteLegend from "./polis-analysis/vote-legend.svelte";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";

  let {
    scope,
    exportAction,
  }: { scope: MappingReportScope; exportAction?: Snippet } = $props();
  const uid = $props.id();
  const navigationId = `${uid}-navigation`;
  const headingId = `${uid}-report`;
  const section = $derived.by(() => {
    const view = page.url.searchParams.get("view");
    return view === "statements" || view === "survey" ? view : "groups";
  });
  const sections = $derived([
    { value: "groups", label: m.polis_analysis_groups() },
    { value: "statements", label: m.prioritization_analysis_statements() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  const checkpointSlugId = $derived(
    page.url.searchParams.get("checkpoint") ?? undefined,
  );
  const analysisView = $derived(
    readMappingAnalysisView(page.url.searchParams.get("groupCount")),
  );
  const separateFrame = $derived(
    checkpointSlugId !== undefined || analysisView !== "facilitator_preference",
  );
  const liveRefresh = getLiveRefresh();
  const cache = useQueryClient();
  const liveOptions = $derived(mappingReportOptions({ scope }));
  const liveQuery = createQuery(() => liveOptions);
  const live = $derived(
    !liveQuery.isError || isTransientReadFailure(liveQuery.error)
      ? liveQuery.data
      : undefined,
  );
  const current = $derived(live?.kind === "report" ? live : undefined);
  const admitted = $derived(current !== undefined);
  const selectedOptions = $derived(
    mappingReportOptions({
      scope,
      checkpointSlugId,
      analysisView,
      enabled: separateFrame && admitted,
    }),
  );
  const selectedQuery = createQuery(() => {
    const options = selectedOptions;
    return {
      ...options,
      // Keep the picker mounted while switching group count in the same frame.
      // Never use placeholder data for counts or statement content.
      placeholderData: (data, previous) => {
        const previousKey = previous?.queryKey;
        return previousKey &&
          options.queryKey.every(
            (value, index) => index === 5 || value === previousKey[index],
          )
          ? data
          : undefined;
      },
    };
  });
  const selected = $derived(
    !separateFrame
      ? live
      : current &&
          !selectedQuery.isPlaceholderData &&
          (!selectedQuery.isError ||
            isTransientReadFailure(selectedQuery.error))
        ? selectedQuery.data
        : undefined,
  );
  const restriction = $derived(
    live?.kind === "restricted"
      ? live.reason
      : selected?.kind === "restricted"
        ? selected.reason
        : undefined,
  );
  const unavailable = $derived(
    live?.kind === "unavailable" ||
      selected?.kind === "unavailable" ||
      (browser && !scope.client),
  );
  const allowedReport = $derived(
    current && !restriction && !unavailable && selected?.kind === "report"
      ? selected
      : undefined,
  );
  const canPause = $derived(
    checkpointSlugId === undefined &&
      current !== undefined &&
      !current.isClosed &&
      allowedReport !== undefined &&
      !allowedReport.isClosed,
  );
  // Only a change of reader, view or admission resets the user's override.
  // New report objects alone must not replace a frozen frame.
  const playbackScope = $derived(
    canPause
      ? JSON.stringify([
          scope.conversationSlugId,
          scope.getUserId?.(),
          scope.audience,
          scope.locale,
          analysisView,
        ])
      : undefined,
  );
  let playback = $derived<{
    scope: string | undefined;
    paused?: {
      report: MappingReport;
      current: MappingReport;
      updatedAt: number;
    };
  }>({ scope: playbackScope });
  const paused = $derived(playback.paused);
  const report = $derived(paused?.report ?? allowedReport);
  const reportUpdatedAt = $derived(
    separateFrame ? selectedQuery.dataUpdatedAt : liveQuery.dataUpdatedAt,
  );
  const descriptionCursor = $derived(report?.frame?.descriptionCursor);
  const labelsOptions = $derived(
    mappingLabelsOptions({
      scope,
      descriptionCursor,
      reportUpdatedAt: paused?.updatedAt ?? reportUpdatedAt,
      paused: paused !== undefined,
    }),
  );
  const labelsQuery = createQuery(() => labelsOptions);

  function discardPause() {
    playback = { scope: playbackScope };
  }

  function observeAnalysis() {
    if (!liveRefresh || !scope.client) return;
    const options = liveOptions;
    const conversationSlugId = scope.conversationSlugId;
    const language = displayLanguageCode(scope.locale);
    const [, , audience, userId] = options.queryKey;
    if (scope.getUserId && !userId) return;
    let active = true;
    let checkpointPending = false;

    function isCurrent() {
      return active && options === liveOptions;
    }

    async function refresh(query: typeof options) {
      if (cache.getQueryState(query.queryKey)?.fetchStatus === "fetching") {
        // The in-flight read may have started before this wakeup.
        try {
          await cache.query(query);
        } catch {
          // Still issue a fresh read below.
        }
      }
      if (isCurrent() && (query === options || query === selectedOptions))
        return await cache.query(query);
    }

    async function refreshDescriptions() {
      // Join a poll that may predate the completion. Its response determines
      // which admitted cursor (if any) can receive the new descriptions.
      if (!paused) {
        const frame = separateFrame ? selectedQuery : liveQuery;
        if (frame.isFetching) await frame.refetch({ cancelRefetch: false });
      }
      if (!isCurrent() || !descriptionCursor) return;
      const labels = labelsOptions;
      // A completion can arrive during the initial fallback read.
      if (labelsQuery.isFetching)
        await labelsQuery.refetch({ cancelRefetch: false });
      if (isCurrent() && labels === labelsOptions) await labelsQuery.refetch();
    }

    async function refreshReports() {
      const includeCheckpoint = checkpointPending;
      checkpointPending = false;
      try {
        const latest = await refresh(options);
        if (
          isCurrent() &&
          latest?.kind === "report" &&
          separateFrame &&
          (checkpointSlugId === undefined ||
            includeCheckpoint ||
            selectedQuery.isError)
        )
          await refresh(selectedOptions);
      } catch {
        // The mounted queries retain the existing failure and retry UI.
      }
    }

    // Keep at most one trailing read per resource. Slow labels must not
    // delay a newer snapshot or a full revalidation.
    function coalesce(read: () => Promise<void>) {
      let pending = false;
      let draining = false;
      async function drain() {
        try {
          while (pending && isCurrent()) {
            pending = false;
            await read();
          }
        } finally {
          draining = false;
        }
      }
      return () => {
        pending = true;
        if (draining) return;
        draining = true;
        queueMicrotask(() => void drain());
      };
    }
    const wakeReport = coalesce(refreshReports);
    const wakeDescriptions = coalesce(refreshDescriptions);

    function revalidate() {
      checkpointPending = true;
      wakeReport();
      if (paused && descriptionCursor) wakeDescriptions();
    }

    const unsubscribe = liveRefresh.subscribe({
      topic: buildRealtimeConversationTopic({ conversationSlugId }),
      conversationSlugId,
      onReconnect: revalidate,
      onAnalysis(event) {
        if (event.changeKind !== "descriptions") {
          if (
            event.checkpointChanged ||
            event.closedSelectionChanged ||
            event.closingCheckpointIds
          )
            checkpointPending = true;
          wakeReport();
          return;
        }
        // English is the fallback until the reader's translation is ready.
        if (!event.locales.includes("en") && !event.locales.includes(language))
          return;
        if (
          descriptionCursor &&
          (paused || (!liveQuery.isError && !selectedQuery.isError))
        )
          wakeDescriptions();
        else revalidate();
      },
      onSourceInvalidation: discardPause,
      onSettings: revalidate,
      onReport(kind) {
        if (kind === "visibility" && audience === "participant") discardPause();
      },
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }

  $effect(observeAnalysis);

  const presentation = $derived(
    report?.frame
      ? mappingFramePresentation({
          frame: {
            ...report.frame,
            labels: labelsQuery.data?.labels ?? report.frame.labels,
          },
          checkpoint: checkpointSlugId !== undefined,
        })
      : undefined,
  );
  export function displayedCounts(): ParticipantCounts | undefined {
    if (!report?.counters) return undefined;
    return {
      kind: "mapping",
      displayed: { ...report.counters, opinions: statements },
      latest: current?.counters,
    };
  }
  const checkpoints = $derived(
    (paused?.current.checkpoints ?? current?.checkpoints ?? []).map(
      (checkpoint) => {
        const label = mappingCheckpointLabel(checkpoint);
        return {
          id: checkpoint.checkpointSlugId,
          day: new Date(checkpoint.createdAt).toISOString().slice(0, 10),
          name: label,
          reason: label,
        };
      },
    ),
  );
  const selectedCheckpoint = $derived(
    checkpoints.find(({ id }) => id === checkpointSlugId),
  );
  const viewState = $derived(
    report?.analysisView ??
      (checkpointSlugId === undefined
        ? current?.analysisView
        : selectedQuery.isPlaceholderData &&
            selectedQuery.data.kind === "report"
          ? selectedQuery.data.analysisView
          : undefined),
  );
  const viewItems = $derived(
    (viewState?.options ?? []).map(({ view, status }) => ({
      value: view,
      label:
        view === "auto"
          ? m.polis_controls_auto()
          : view === "facilitator_preference"
            ? m.polis_controls_facilitator()
            : m.polis_controls_groups({
                count: formatExactAmount(Number(view)),
              }),
      disabled: status === "unavailable",
    })),
  );
  const showTimeline = $derived(
    current !== undefined &&
      !restriction &&
      !unavailable &&
      selected?.kind !== "missing-checkpoint",
  );
  const showGroupPicker = $derived(
    showTimeline && viewItems.some(({ disabled }) => !disabled),
  );
  const selectedView = $derived(
    report?.analysisView.canonicalView ?? analysisView,
  );
  const groupMode = $derived(
    selectedView === "auto"
      ? m.polis_controls_auto()
      : selectedView === "facilitator_preference"
        ? m.polis_controls_facilitator()
        : m.polis_controls_fixed(),
  );
  const groupCount = $derived(
    report?.analysisView.resolvedGroupCount ??
      presentation?.candidate.groups.length,
  );
  const problem = $derived(
    liveQuery.isError ||
      (separateFrame && selectedQuery.isError) ||
      labelsQuery.isError,
  );
  // Keep the tabs mounted through retries and visibility resets, and let a
  // direct Survey visit load independently of the Mapping report.
  let mountedTabs = $state.raw<{
    reveal(next: typeof section): Promise<void>;
  }>();
  const initialLoading = $derived(
    scope.audience === "participant" &&
      section !== "survey" &&
      !mountedTabs &&
      isInitialReportRead(liveQuery) &&
      !unavailable &&
      !problem,
  );
  export function loadingLiveReport() {
    return initialLoading && !separateFrame;
  }
  const frameSelection = $derived(`${checkpointSlugId ?? ""}:${analysisView}`);
  let groupChoice = $state<{ frame: string; id: string }>();
  const groupId = $derived(
    groupChoice?.frame === frameSelection &&
      presentation?.candidate.groups.some(({ id }) => id === groupChoice?.id)
      ? groupChoice.id
      : (presentation?.candidate.myGroupId ??
          presentation?.candidate.groups[0]?.id),
  );
  const statements = $derived([...(presentation?.statements.values() ?? [])]);
  let expandedFrame = $state<string>();
  const expanded = $derived(expandedFrame === frameSelection);

  function navigate(url: URL) {
    return goto(url, { state: page.state, reset: false, replace: true });
  }

  function selectCheckpoint(checkpoint: { id: string } | undefined) {
    discardPause();
    const url = new URL(page.url.href);
    if (checkpoint) url.searchParams.set("checkpoint", checkpoint.id);
    else url.searchParams.delete("checkpoint");
    // Fixed counts are scoped to a checkpoint's supported solutions.
    if (analysisView !== "auto") url.searchParams.delete("groupCount");
    void navigate(url);
  }

  function selectView(next: MappingAnalysisView | undefined) {
    if (!next) return;
    discardPause();
    const url = new URL(page.url.href);
    if (next === "facilitator_preference")
      url.searchParams.delete("groupCount");
    else url.searchParams.set("groupCount", next);
    void navigate(url);
  }

  function togglePlayback() {
    if (checkpointSlugId !== undefined) {
      selectCheckpoint(undefined);
    } else if (paused) {
      discardPause();
      if (separateFrame) void selectedQuery.refetch({ cancelRefetch: false });
      void liveQuery.refetch({ cancelRefetch: false });
    } else if (playback.scope && current && allowedReport) {
      playback = {
        scope: playback.scope,
        paused: { current, report: allowedReport, updatedAt: reportUpdatedAt },
      };
    }
  }

  function retry() {
    // The Retry control can disappear as soon as the read starts.
    document.getElementById(headingId)?.focus();
    if (labelsQuery.isError) void labelsQuery.refetch();
    if (liveQuery.isError) void liveQuery.refetch();
    if (separateFrame && current && selectedQuery.isError)
      void selectedQuery.refetch();
  }
</script>

{#snippet readOpinion(opinion: PolisOpinion, body: Snippet<[string]>)}
  {@const displayContent = presentation?.readings.get(opinion.id)}
  {#if scope.audience === "participant" && displayContent?.status === "available"}
    <ContributionTranslation
      locale={scope.locale}
      {displayContent}
      subject={{
        kind: "opinion",
        conversationSlugId: scope.conversationSlugId,
        opinionSlugId: opinion.id,
        sourceVersion: displayContent.sourceVersion,
      }}
    >
      {#snippet text(html: string, control: Snippet)}
        {@render body(getProjectBodyExcerpt(html))}
        {@render control()}
      {/snippet}
    </ContributionTranslation>
  {:else}
    {@render body(opinion.text)}
  {/if}
{/snippet}

{#snippet analysisTabs()}
  <RoutedAnalysisTabs
    bind:this={mountedTabs}
    id={navigationId}
    {sections}
    value={section}
    defaultView="groups"
  />
{/snippet}

{#snippet reportError()}
  <p role="status">{m.participant_conversation_load_error()}</p>
  <Button
    variant="neutral"
    loading={(liveQuery.isError && liveQuery.isFetching) ||
      (labelsQuery.isError && labelsQuery.isFetching) ||
      (selectedQuery.isError && selectedQuery.isFetching)}
    onclick={retry}>{m.auth_retry()}</Button
  >
{/snippet}

{#snippet missingCheckpoint()}
  <p role="status">{m.polis_analysis_no_observations()}</p>
  <Button
    variant="neutral"
    onclick={() => {
      document.getElementById(headingId)?.focus();
      selectCheckpoint(undefined);
    }}
  >
    {m.polis_controls_live()}
  </Button>
{/snippet}

{#snippet checkpointFallback()}
  {#if selected?.kind === "missing-checkpoint"}
    {@render missingCheckpoint()}
  {:else if problem}
    {@render reportError()}
  {:else}
    <ActivitySkeleton view="analysis" />
  {/if}
{/snippet}

<AnalysisReportLayout>
  {#snippet controls()}
    {#if showTimeline && current}
      <CheckpointTimeline
        {checkpoints}
        {selectedCheckpoint}
        closed={current.isClosed}
        oncheckpoint={selectCheckpoint}
        playback={canPause || checkpointSlugId !== undefined
          ? { paused: paused !== undefined, ontoggle: togglePlayback }
          : undefined}
      />
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if scope.audience === "management" || (current && !restriction && !unavailable)}
      <div
        class={showGroupPicker
          ? `
            flex max-w-full min-w-0 flex-wrap items-center justify-between gap-2
            @max-[41rem]/report:basis-full
            @min-[41rem]/report:gap-x-4
          `
          : "contents"}
      >
        {#if showGroupPicker}
          {@const pickerLabel = groupCount
            ? m.polis_controls_group_label({
                mode: groupMode,
                count: formatExactAmount(groupCount),
              })
            : m.polis_controls_group_count()}
          <Select
            type="single"
            variant="compact"
            dir={getTextDirection()}
            triggerProps={{ "aria-label": pickerLabel, title: pickerLabel }}
            triggerClass="max-w-54"
            placeholder={m.polis_controls_group_count()}
            items={viewItems}
            value={selectedView}
            onValueChange={selectView}
          >
            {#snippet leading()}
              <span
                aria-hidden="true"
                class="icon-[lucide--layers] size-4 shrink-0 text-primary-dark"
              ></span>
            {/snippet}
            {#snippet triggerLabel(item: { label: string })}
              <span class="grid text-start">
                <span class="text-sm/tight font-semibold text-ink-dark">
                  {groupCount
                    ? m.polis_controls_groups({
                        count: formatExactAmount(groupCount),
                      })
                    : item.label}
                </span>
                {#if groupCount}
                  <span class="text-xs/tight font-normal text-ink-base"
                    >{groupMode}</span
                  >
                {/if}
              </span>
            {/snippet}
          </Select>
        {/if}
        {@render exportAction?.()}
      </div>
    {/if}
  {/snippet}
  {#snippet navigation()}
    {#if scope.audience === "management"}
      <ParticipantActionBar
        list={analysisTabs}
        counts={section === "survey" ? undefined : displayedCounts()}
      />
    {:else if !initialLoading}
      {@render analysisTabs()}
    {/if}
  {/snippet}

  {#if initialLoading}
    <ActivitySkeleton view="analysis" />
  {:else if section === "survey"}
    {@const awaitingCheckpoint =
      checkpointSlugId !== undefined && !report && !restriction && !unavailable}
    {#if problem && !restriction && !unavailable && !awaitingCheckpoint}
      <div class="space-y-3">{@render reportError()}</div>
    {/if}
    <ActivitySurveyReport
      {headingId}
      scope={{ ...scope, mapping: { checkpointSlugId, analysisView } }}
      restriction={unavailable ? "unavailable" : restriction}
      checkpointFallback={awaitingCheckpoint ? checkpointFallback : undefined}
      mappingFrame={report
        ? {
            surveyFrame: report.surveyFrame,
            candidate: presentation?.candidate,
            participantCount: report.counters?.participantCount,
            paused: !!paused,
          }
        : undefined}
    />
  {:else}
    <AnalysisReportSection
      title={section === "groups"
        ? m.polis_analysis_opinion_groups()
        : m.prioritization_analysis_statements()}
      {headingId}
    >
      {#if restriction}
        <p role="status">
          {restriction === "while_closed"
            ? m.mapping_report_waiting_for_close()
            : m.mapping_report_facilitators_only()}
        </p>
      {:else if unavailable}
        <p role="status">{m.participant_conversation_not_found()}</p>
      {:else if selected?.kind === "missing-checkpoint"}
        {@render missingCheckpoint()}
      {:else}
        {#if problem}
          {@render reportError()}
        {/if}
        {#if report}
          {#if report.servedInputMode}
            <p>
              {report.servedInputMode === "closing"
                ? m.result_inputs_closing()
                : m.result_inputs_live()}
            </p>
          {/if}
          {#if report.analysisView.resolvedGroupCount !== null}
            <p class="text-sm text-ink-base">
              {m.polis_controls_groups({
                count: formatExactAmount(
                  report.analysisView.resolvedGroupCount,
                ),
              })}
            </p>
          {/if}
          {#if presentation && report.counters}
            {#if section === "groups"}
              <OpinionGroups
                participant={scope.audience === "participant"}
                {readOpinion}
                snapshot={report.counters}
                opinionsById={presentation.statements}
                candidate={presentation.candidate}
                mode="groups"
                selected={groupId}
                onselect={(id: string) => {
                  groupChoice = { frame: frameSelection, id };
                }}
                onviewsurvey={undefined}
              />
            {:else}
              {#if statements.length}<VoteLegend />{/if}
              {#each expanded ? statements : statements.slice(0, 15) as opinion (opinion.id)}
                <OpinionResult
                  participant={scope.audience === "participant"}
                  {readOpinion}
                  {opinion}
                  groups={presentation.candidate.groups}
                  total={report.counters.participantCount}
                />
              {:else}
                <p>{m.polis_analysis_no_observations()}</p>
              {/each}
              {#if !expanded && statements.length > 15}
                <Button
                  variant="neutral"
                  onclick={() => (expandedFrame = frameSelection)}
                >
                  {m.polis_analysis_load_more()}
                </Button>
              {/if}
            {/if}
          {:else}
            <p>{m.polis_analysis_no_observations()}</p>
          {/if}
        {:else if !problem}
          <ActivitySkeleton view="analysis" />
        {/if}
      {/if}
    </AnalysisReportSection>
  {/if}
</AnalysisReportLayout>
