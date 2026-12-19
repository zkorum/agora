<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import type { ActivityReportScope } from "#lib/api/activity-report-scope.js";
  import {
    type MappingAnalysisView,
    mappingLabelsOptions,
    type MappingReport,
    mappingReportOptions,
    readMappingAnalysisView,
  } from "#lib/api/mapping-report.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";

  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import { provideRoutedAnalysisSection } from "./analysis-navigation.js";
  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import { createLiveRead, getLiveRefresh } from "./live-refresh.js";
  import {
    mappingCheckpointLabel,
    mappingFramePresentation,
    type MappingReportSection,
    mappingReportSections,
  } from "./mapping-report-presentation.js";
  import MappingReportResults from "./mapping-report-results.svelte";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import {
    isInitialReportRead,
    reportReadRetry,
  } from "./participant-activity-report.js";
  import type { ParticipantCounts } from "./participant-count-details.js";
  import { provideReportTranslations } from "./report-translations.svelte.js";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";

  let {
    scope,
    exportAction,
  }: { scope: ActivityReportScope; exportAction?: Snippet } = $props();
  const uid = $props.id();
  const selectedText = provideReportTranslations(() => scope.locale);
  const navigationId = `${uid}-navigation`;
  const headingId = `${uid}-report`;
  const participant = $derived(scope.audience === "participant");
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
  const restricted = $derived(
    live?.kind === "restricted"
      ? live
      : selected?.kind === "restricted"
        ? selected
        : undefined,
  );
  const restriction = $derived(restricted?.reason);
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

    // Slow labels must not delay a newer snapshot or a full revalidation.
    const reports = createLiveRead(refreshReports);
    const descriptions = createLiveRead(refreshDescriptions);

    function revalidate() {
      checkpointPending = true;
      reports.wake();
      if (paused && descriptionCursor) descriptions.wake();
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
          reports.wake();
          return;
        }
        // English is the fallback until the reader's translation is ready.
        if (!event.locales.includes("en") && !event.locales.includes(language))
          return;
        if (
          descriptionCursor &&
          (paused || (!liveQuery.isError && !selectedQuery.isError))
        )
          descriptions.wake();
        else revalidate();
      },
      onSourceInvalidation: discardPause,
      onSettings: revalidate,
      onNewOpinion() {
        if (current?.counters === undefined) reports.wake();
      },
      onReport(kind, configChanged) {
        if (kind === "survey" && configChanged) revalidate();
        if (kind === "visibility" && audience === "participant") discardPause();
      },
    });
    return () => {
      active = false;
      reports.dispose();
      descriptions.dispose();
      unsubscribe();
    };
  }

  $effect(observeAnalysis);

  const presentation = $derived(
    report
      ? mappingFramePresentation({
          frame: report.frame
            ? {
                ...report.frame,
                labels: labelsQuery.data?.labels ?? report.frame.labels,
              }
            : undefined,
          opinions: report.opinions,
          servedInputMode: report.servedInputMode,
          liveOpinions: paused ? allowedReport?.opinions : undefined,
          selectedText,
          checkpoint: checkpointSlugId !== undefined,
        })
      : undefined,
  );
  const statements = $derived([...(presentation?.statements.values() ?? [])]);
  const hasGroups = $derived(!!presentation?.candidate.groups.length);
  const hasSurvey = $derived(
    !unavailable && (allowedReport ?? restricted)?.hasSurvey === true,
  );
  const sections = $derived(
    mappingReportSections({
      participant,
      hasGroups,
      hasSurvey,
      showResults: !restriction && !unavailable,
    }),
  );
  const voteHref = $derived(
    participant &&
      canPause &&
      !paused &&
      (report?.hasUnansweredOpinions ?? statements.length > 0)
      ? participantConversationHref({
          conversationSlugId: scope.conversationSlugId,
          publicSlug: page.params.projectAddress,
          locale: scope.locale,
        })
      : undefined,
  );
  const section = $derived.by(() => {
    const view = page.url.searchParams.get("view");
    // Keep a direct Survey visit mounted through retries and visibility resets.
    if (view === "survey" && !report && !restriction && !unavailable)
      return "survey";
    return sections.find(({ value }) => value === view)?.value ?? "summary";
  });
  provideRoutedAnalysisSection(() => section);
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
    showTimeline &&
      viewItems.some(
        ({ value, disabled }) =>
          !disabled &&
          (hasGroups ||
            (value !== "auto" && value !== "facilitator_preference")),
      ),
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
    reportReadRetry([liveQuery, selectedQuery, labelsQuery]),
  );
  let mountedTabs = $state.raw<{
    reveal(next: MappingReportSection): Promise<void>;
  }>();
  const initialLoading = $derived(
    participant &&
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

  function navigate(url: URL) {
    return goto(url, { state: page.state, reset: false, replace: true });
  }

  async function viewMore(next: MappingReportSection) {
    const tabs = mountedTabs;
    if (!tabs) return;
    await tabs.reveal(next);
    if (mountedTabs === tabs && section === next)
      await focusAnalysisSection({ headingId, navigationId });
  }

  async function selectCheckpoint(checkpoint: { id: string } | undefined) {
    const missing = selected?.kind === "missing-checkpoint";
    discardPause();
    const url = new URL(page.url.href);
    if (checkpoint) url.searchParams.set("checkpoint", checkpoint.id);
    else url.searchParams.delete("checkpoint");
    // Fixed counts are scoped to a checkpoint's supported solutions.
    if (analysisView !== "auto") url.searchParams.delete("groupCount");
    await navigate(url);
    // Only the missing-checkpoint action disappears. Keep timeline focus otherwise.
    if (missing && page.url.href === url.href)
      await focusAnalysisSection({ headingId, navigationId });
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
      void selectCheckpoint(undefined);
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
</script>

{#snippet readOpinion(opinion: PolisOpinion, body: Snippet<[string]>)}
  {@const displayContent = presentation?.readings.get(opinion.id)}
  {#if displayContent?.status === "available"}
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
    defaultView="summary"
  />
{/snippet}

{#snippet reportError()}
  {#if problem}
    <ReadRetry message={m.participant_conversation_load_error()} {...problem} />
  {/if}
{/snippet}

{#snippet missingCheckpoint()}
  <p role="status">{m.polis_analysis_no_observations()}</p>
  <Button variant="neutral" onclick={() => void selectCheckpoint(undefined)}>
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
  {:else if report && presentation && section !== "survey"}
    {@render reportError()}
    {#if report.servedInputMode}
      <p class="text-sm text-ink-base">
        {report.servedInputMode === "closing"
          ? m.result_inputs_closing()
          : m.result_inputs_live()}
      </p>
    {/if}
    {#key frameSelection}
      <MappingReportResults
        {headingId}
        {section}
        {participant}
        {voteHref}
        counters={report.counters}
        {presentation}
        opinions={statements}
        {readOpinion}
        onview={viewMore}
      />
    {/key}
  {:else if section !== "survey"}
    <AnalysisReportSection title={m.polis_analysis_summary()} {headingId}>
      {#if restriction}
        <p role="status">
          {restriction === "while_closed"
            ? m.mapping_report_waiting_for_close()
            : m.mapping_report_facilitators_only()}
        </p>
      {:else if unavailable}
        <p role="status">{m.participant_conversation_not_found()}</p>
      {:else}
        {@render checkpointFallback()}
      {/if}
    </AnalysisReportSection>
  {/if}
  {#if section === "survey" || (section === "summary" && hasSurvey)}
    {@const awaitingCheckpoint =
      checkpointSlugId !== undefined && !report && !restriction && !unavailable}
    {#if section === "survey" && problem && !restriction && !unavailable && !awaitingCheckpoint}
      <div class="space-y-3">{@render reportError()}</div>
    {/if}
    {#key section}
      <ActivitySurveyReport
        headingId={section === "survey" ? headingId : `${uid}-survey`}
        configured={hasSurvey}
        scope={{ ...scope, mapping: { checkpointSlugId, analysisView } }}
        restriction={unavailable ? "unavailable" : restriction}
        checkpointFallback={awaitingCheckpoint ? checkpointFallback : undefined}
        summary={section === "summary"
          ? () => void viewMore("survey")
          : undefined}
        mappingFrame={report
          ? {
              surveyFrame: report.surveyFrame,
              candidate: presentation?.candidate,
              participantCount: report.counters?.participantCount,
              paused: !!paused,
            }
          : undefined}
      />
    {/key}
  {/if}
</AnalysisReportLayout>
