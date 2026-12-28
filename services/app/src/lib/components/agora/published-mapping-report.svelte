<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { type Snippet, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import type { ActivityReportScope } from "#lib/api/activity-report-scope.js";
  import { createLiveRead } from "#lib/api/live-read.js";
  import {
    type MappingAnalysisView,
    mappingLabelsOptions,
    type MappingReport,
    mappingReportOptions,
    readMappingAnalysisView,
  } from "#lib/api/mapping-report.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import { createOpinionGroupFallbackGrace } from "../../../../../shared/src/opinionGroupDescriptions.js";
  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import type { ReportSelection } from "./abuse-report.js";
  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import { provideRoutedAnalysisSection } from "./analysis-navigation.js";
  import CheckpointTimeline from "./checkpoint-timeline.svelte";
  import ClosingResultNotice from "./closing-result-notice.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import { focusAnalysisSection } from "./focus-analysis-section.js";
  import { getLiveRefresh } from "./live-refresh.js";
  import MappingDescriptionAction from "./mapping-description-action.svelte";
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
  import GroupCountPicker from "./polis-analysis/group-count-picker.svelte";
  import { provideReportTranslations } from "./report-translations.svelte.js";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";
  import { getTranslationRequests } from "./translation-requests.svelte.js";
  import type { AnalysisOpinionBody } from "./view-types.js";

  let {
    scope,
    background = false,
    publicSlug,
    exportAction,
  }: {
    scope: ActivityReportScope;
    background?: boolean;
    publicSlug?: string;
    exportAction?: Snippet;
  } = $props();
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
  const translations = getTranslationRequests();
  const activated = $derived(translations.owner && new SvelteSet<string>());
  const descriptionScope = $derived(
    JSON.stringify([
      scope.conversationSlugId,
      scope.getUserId?.(),
      scope.audience,
      scope.locale,
      analysisView,
      checkpointSlugId,
    ]),
  );
  const descriptionKey = $derived(
    JSON.stringify([descriptionScope, descriptionCursor]),
  );
  const unavailableView = $derived(
    report?.analysisView.options.some(
      (option) =>
        option.view === analysisView && option.status === "unavailable",
    ) &&
      !(
        analysisView === "facilitator_preference" &&
        report.analysisView.options.some(
          (option) => option.view === "auto" && option.status !== "unavailable",
        )
      ),
  );
  const continueGenerating = $derived(
    canPause && activated?.has(descriptionScope) === true,
  );

  function activateDescriptions() {
    if (canPause) activated?.add(descriptionScope);
  }

  const labelsOptions = $derived(
    mappingLabelsOptions({
      scope,
      descriptionCursor,
      reportUpdatedAt: paused?.updatedAt ?? reportUpdatedAt,
      paused: paused !== undefined,
    }),
  );
  const labelsQuery = createQuery(() => labelsOptions);
  const receivedLabels = $derived(
    labelsQuery.data?.labels ?? report?.frame?.labels,
  );
  const hasAllLabels = $derived(
    !!report?.frame &&
      Object.keys(report.frame.groups).every((key) => !!receivedLabels?.[key]),
  );
  const hasFallback = $derived(
    receivedLabels &&
      Object.values(receivedLabels).some((label) => label.isEnglishFallback),
  );
  const descriptionAction = $derived(
    labelsQuery.data && hasAllLabels && !hasFallback
      ? undefined
      : report?.frame?.descriptionAction,
  );
  const grace = createOpinionGroupFallbackGrace(new SvelteSet<string>());
  const labels = $derived(
    receivedLabels
      ? Object.fromEntries(
          Object.entries(receivedLabels).filter(
            ([, label]) => !grace.hidden({ scope: descriptionScope, label }),
          ),
        )
      : undefined,
  );

  function observeFallbackGrace() {
    const scope = descriptionScope;
    const labels = receivedLabels ?? {};
    const options = labelsOptions;
    const unavailable =
      translations.descriptionAttempts?.get(descriptionKey) === "retry";
    let active = true;
    const stop = untrack(() =>
      grace.observe({
        scope,
        labels,
        unavailable,
        check() {
          if (
            active &&
            options === labelsOptions &&
            typeof options.queryFn === "function" &&
            document.visibilityState === "visible" &&
            !background &&
            !paused
          )
            void labelsQuery.refetch({ cancelRefetch: false });
        },
      }),
    );
    return () => {
      active = false;
      stop();
    };
  }

  $effect(observeFallbackGrace);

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
      onGap() {
        checkpointPending = false;
        reports.clearPending();
        descriptions.clearPending();
      },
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
                labels: labels ?? report.frame.labels,
              }
            : undefined,
          opinions: report.opinions,
          isClosed: report.isClosed,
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
      reportScope: `${scope.conversationSlugId}:${frameSelection}`,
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
  const viewOptions = $derived(viewState?.options ?? []);
  const showTimeline = $derived(
    current !== undefined &&
      !restriction &&
      !unavailable &&
      selected?.kind !== "missing-checkpoint",
  );
  const showGroupPicker = $derived(
    showTimeline &&
      viewOptions.some(
        ({ view, status }) =>
          status !== "unavailable" &&
          (hasGroups || (view !== "auto" && view !== "facilitator_preference")),
      ),
  );
  const selectedView = $derived(
    report?.analysisView.canonicalView ?? analysisView,
  );
  const groupCountUnavailable = $derived(
    report !== undefined &&
      report.analysisView.options.some(
        (option) =>
          !("groupCount" in option) &&
          option.view === selectedView &&
          option.status === "unavailable",
      ) &&
      report.analysisView.options.some((option) => "scores" in option),
  );
  const groupCount = $derived(
    report?.analysisView.resolvedGroupCount ??
      presentation?.candidate.groups.length,
  );
  const problem = $derived(
    reportReadRetry([
      liveQuery,
      selectedQuery,
      { manual: descriptionCursor ? labelsQuery : undefined },
    ]),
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

  function selectView(next: MappingAnalysisView) {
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

{#snippet readOpinion(
  opinion: PolisOpinion,
  body: AnalysisOpinionBody,
  onreport: (selection: ReportSelection) => void,
)}
  {@const displayContent = presentation?.readings.get(opinion.id)}
  {@const subject = displayContent && {
    kind: "opinion" as const,
    conversationSlugId: scope.conversationSlugId,
    opinionSlugId: opinion.id,
    sourceVersion: displayContent.sourceVersion,
  }}
  {#snippet actions()}
    {#if subject}
      <AbuseMenu
        viewOriginal
        target={subject}
        {publicSlug}
        displayedText={opinion.text}
        {onreport}
      />
    {/if}
  {/snippet}
  {@const menu = participant && subject ? actions : undefined}
  {#if subject && displayContent.status === "available" && displayContent.translationControl?.canRequestAlternate}
    <ContributionTranslation locale={scope.locale} {displayContent} {subject}>
      {#snippet text(html: string, control: Snippet)}
        {@render body(getProjectBodyExcerpt(html), menu)}
        {@render control()}
      {/snippet}
    </ContributionTranslation>
  {:else}
    {@render body(opinion.text, menu)}
  {/if}
{/snippet}

{#snippet descriptions(atGroups: boolean)}
  {#if !background && !paused && !unavailableView && descriptionCursor && descriptionAction && (atGroups || descriptionAction === "automatic" || continueGenerating)}
    {#key translations.owner}
      {#key `${descriptionKey}:${descriptionAction}`}
        <MappingDescriptionAction
          action={descriptionAction}
          {atGroups}
          {hasAllLabels}
          {continueGenerating}
          {activateDescriptions}
          locale={scope.locale}
          body={{
            conversationSlugId: scope.conversationSlugId,
            audience: scope.audience,
            descriptionCursor,
            analysisView,
            checkpointSlugId,
          }}
          {descriptionKey}
          refresh={() => (separateFrame ? selectedQuery : liveQuery).refetch()}
        />
      {/key}
    {/key}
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
          <GroupCountPicker
            options={viewOptions}
            {selectedView}
            {groupCount}
            {groupCountUnavailable}
            onview={selectView}
          />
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
    {#if checkpointSlugId === undefined && report.isClosed}
      <ClosingResultNotice status={report.closingResultStatus} />
    {/if}
    {#key frameSelection}
      <MappingReportResults
        {descriptions}
        {headingId}
        {section}
        {participant}
        {voteHref}
        {groupCountUnavailable}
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
        publication={report
          ? {
              method: "mapping",
              query: separateFrame ? selectedQuery : liveQuery,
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
