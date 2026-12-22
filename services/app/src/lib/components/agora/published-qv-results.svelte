<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";

  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import type { ActivityReportScope } from "#lib/api/activity-report-scope.js";
  import { activitySurveyReportKey } from "#lib/api/activity-survey-report.js";
  import { qvResultsKey, qvResultsOptions } from "#lib/api/published-qv.js";
  import type { QvSession } from "#lib/api/qv-ballot.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import {
    personalQvRanking,
    type QvAnalysisItem,
  } from "$logic/agora/prioritization-analysis.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
  import {
    formatExactAmount,
    formatSignedAmount,
    formatSignedScore,
  } from "$logic/shared/format-amount.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import QvRankingTally from "$ui/agora/qv-ranking-tally.svelte";
  import RankingList from "$ui/agora/ranking-list.svelte";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import DefaultStar from "$ui/shared/default-star.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import AnalysisList from "./analysis-list.svelte";
  import { provideRoutedAnalysisSection } from "./analysis-navigation.js";
  import LiveRankingRow from "./live-ranking-row.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import { isInitialReportRead } from "./participant-activity-report.js";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import QvAnalysisInputSelection from "./qv-analysis-input-selection.svelte";
  import QvPluralResultSources from "./qv-plural-result-sources.svelte";
  import { qvResultDisplay, rankingContent } from "./ranking-content.js";
  import { provideReportTranslations } from "./report-translations.svelte.js";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";

  let {
    scope,
    isClosed,
    personal,
  }: {
    scope: ActivityReportScope;
    isClosed: boolean;
    personal?: {
      rows: readonly QvAllocationRow[];
      allowOpposition: boolean;
      readings: ReadonlyMap<
        string,
        QvSession["items"][number]["displayContent"]
      >;
    };
  } = $props();
  const uid = $props.id();
  const selectedText = provideReportTranslations(() => scope.locale);
  const navigationId = `${uid}-navigation`;
  const headingId = `${uid}-report`;
  const participant = $derived(scope.audience === "participant");
  const defaultView = $derived(participant ? "summary" : "ranking");
  const personalItems = $derived(personalQvRanking(personal?.rows ?? []));
  const scale = $derived(
    personalItems.reduce(
      (max, item) => Math.max(max, Math.abs(item.netUnits)),
      1,
    ),
  );
  let tabs = $state.raw<{ reveal: (section: string) => Promise<void> }>();
  const cache = useQueryClient();
  const options = $derived(qvResultsOptions(scope));
  const managedConversationSlugId = $derived(
    scope.audience === "management" ? scope.conversationSlugId : undefined,
  );
  // Share the action bar's cache and polling, but recheck on Analysis entry:
  // a Plural batch can finish after the Raw calculation's last event.
  const query = createQuery(() =>
    participant ? { ...options, refetchInterval: false } : options,
  );
  const showRetry = $derived(showReadRetry(query));
  const liveRefresh = getLiveRefresh();
  function observeReport() {
    // The participant ballot keeps the same report fresh on both tabs.
    if (!scope.client || participant) return;
    const reportOptions = options;
    const [, userId] = reportOptions.queryKey;
    const { audience, conversationSlugId } = scope;
    if (audience === "management" && !userId) return;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "qv",
      async refresh() {
        if (reportOptions !== options) return;
        await refreshLiveReportQueries({
          cache,
          filters: { queryKey: reportOptions.queryKey, exact: true },
        });
      },
    });
  }
  $effect(observeReport);
  const results = $derived(
    (!participant || isClosed || query.data?.status !== "ready") &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const showCommunity = $derived(
    !participant ||
      (!!results &&
        results.status !== "unavailable" &&
        !(
          results.status === "restricted" &&
          results.reason === "facilitators_only"
        )),
  );
  const hasSurvey = $derived(
    results?.status !== "unavailable" ? results?.hasSurvey : undefined,
  );
  const restriction = $derived(
    results?.status === "restricted" ? results.reason : undefined,
  );
  const sections = $derived([
    ...(participant
      ? [
          { value: "summary", label: m.comparison_analysis_summary() },
          { value: "personal", label: m.comparison_analysis_personal() },
        ]
      : []),
    ...(showCommunity
      ? [{ value: "ranking", label: m.comparison_analysis_community() }]
      : []),
    ...(hasSurvey
      ? [{ value: "survey", label: m.polis_analysis_survey() }]
      : []),
  ]);
  const requestedView = $derived(page.url.searchParams.get("view"));
  const section = $derived(
    requestedView === "survey" && !results
      ? "survey"
      : (sections.find((item) => item.value === requestedView)?.value ??
          defaultView),
  );
  provideRoutedAnalysisSection(() => section);
  const compact = $derived(section === "summary");
  // Ranking falls back to Summary until its visibility is known. Don't show
  // provisional tabs, but keep confirmed personal votes independently usable.
  const initialLoading = $derived(
    participant &&
      compact &&
      (requestedView === "ranking" || !personalItems.length) &&
      !tabs &&
      isInitialReportRead(query),
  );
  const tallyStatus = $derived(
    results?.status === "ready" ? results.refreshStatus : results?.status,
  );
  const selection = $derived(
    results?.status === "ready" ? results.closedAnalysisSelection : undefined,
  );
  const mode = $derived(
    selection?.servedInputMode === "live"
      ? m.result_inputs_live()
      : m.result_inputs_closing(),
  );
  const readyResults = $derived(
    results?.status === "ready" ? results : undefined,
  );
  const pluralRankings = $derived(readyResults?.pluralRankings ?? []);
  const defaultPluralOptionId = $derived(readyResults?.defaultPluralOptionId);
  const rawOption = "raw";
  let selectedOption = $state<{
    conversationSlugId: string | undefined;
    id: string;
  }>();
  const requestedOptionId = $derived(
    selectedOption && selectedOption.conversationSlugId === options.queryKey[2]
      ? selectedOption.id
      : undefined,
  );
  const displayedRanking = $derived(
    requestedOptionId === rawOption
      ? undefined
      : (pluralRankings.find(
          ({ optionId }) => optionId === requestedOptionId,
        ) ??
          pluralRankings.find(
            ({ optionId }) => optionId === defaultPluralOptionId,
          )),
  );
  const rankingChoices = $derived([
    { value: rawOption, label: m.plural_raw() },
    ...pluralRankings.map(({ optionId, label }) => ({
      value: optionId,
      label,
    })),
  ]);
  // Match Raw units by item, not position: the adjusted order can differ.
  const rawItems = $derived(
    new Map(readyResults?.items.map((item) => [item.itemSlugId, item])),
  );
  type CommunityItem =
    | NonNullable<typeof readyResults>["items"][number]
    | (typeof pluralRankings)[number]["items"][number];
  const communityItems = $derived<readonly CommunityItem[]>(
    displayedRanking?.items ?? readyResults?.items ?? [],
  );
  function rankingText(display: Parameters<typeof rankingContent>[0]) {
    const content =
      (display?.status === "available" ? selectedText(display) : undefined) ??
      rankingContent(display);
    return content && prioritizationItemText(content);
  }
  // Keep the scale and localized columns stable between Summary and the full list.
  const communityScale = $derived(
    readyResults?.items.reduce(
      (max, item) => Math.max(max, item.supportUnits, item.oppositionUnits),
      1,
    ) ?? 1,
  );
  function numberColumns(formatted: string) {
    return formatted.replace(/\p{Cf}/gu, "").length;
  }
  const totalColumns = $derived(
    displayedRanking
      ? displayedRanking.items.reduce(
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

  async function readSelection() {
    const { queryKey } = options;
    await cache.cancelQueries({ queryKey, exact: true });
    if (queryKey !== options.queryKey) return undefined;
    const { data } = await query.refetch({ throwOnError: true });
    if (queryKey === options.queryKey && data?.status === "ready")
      return data.closedAnalysisSelection;
  }

  function invalidateOtherReports() {
    const current = options.queryKey;
    void cache.invalidateQueries({
      predicate: ({ queryKey }) =>
        queryKey[0] === qvResultsKey &&
        queryKey[2] === managedConversationSlugId &&
        (queryKey[1] !== current[1] ||
          queryKey[3] !== current[3] ||
          queryKey[4] !== current[4]),
    });
    void cache.invalidateQueries({
      queryKey: [activitySurveyReportKey, scope.conversationSlugId],
    });
  }
</script>

{#snippet communityHelp()}
  {#if pluralRankings.length}
    <PrioritizationHelp
      topic="plural"
      audience={participant ? "participant" : "facilitator"}
      allowExternalLinks={!participant}
    />
  {:else if participant}
    <PrioritizationHelp
      topic="community"
      method="qv"
      allowOpposition={personal?.allowOpposition ?? false}
      allowExternalLinks={false}
    />
  {/if}
{/snippet}

<AnalysisReportLayout>
  {#snippet navigation()}
    {#if !initialLoading}
      <RoutedAnalysisTabs
        bind:this={tabs}
        id={navigationId}
        {sections}
        value={section}
        {defaultView}
      />
    {/if}
  {/snippet}

  {#if managedConversationSlugId && selection?.isSwitchable}
    {#key `${managedConversationSlugId}:${selection.closeId}`}
      <QvAnalysisInputSelection
        conversationSlugId={managedConversationSlugId}
        {selection}
        stale={query.isError}
        readFresh={readSelection}
        onchanged={invalidateOtherReports}
      />
    {/key}
  {/if}

  {#if initialLoading}
    <ActivitySkeleton view="analysis" />
  {:else if participant && (compact || section === "personal")}
    {#snippet personalHelp()}
      <PrioritizationHelp
        topic="personal"
        method="qv"
        allowOpposition={personal?.allowOpposition ?? false}
        allowExternalLinks={false}
      />
    {/snippet}
    <AnalysisReportSection
      headingId={`${uid}-personal`}
      title={m.comparison_analysis_personal()}
      action={compact
        ? {
            kind: "view-more",
            sectionLabel: m.comparison_analysis_personal(),
            onselect: () => void tabs?.reveal("personal"),
          }
        : { kind: "detail", controls: personalHelp }}
    >
      {#if !personal}
        <Skeleton class="h-24 w-full rounded-xl" />
      {:else}
        {@const { readings, allowOpposition } = personal}
        <AnalysisList
          rows={personalItems}
          text={(item: QvAnalysisItem) => rankingText(readings.get(item.id))}
          {compact}
        >
          {#snippet empty()}
            <p class="text-sm text-ink-light">{m.qv_analysis_no_ballot()}</p>
          {/snippet}
          {#snippet children(rows: readonly QvAnalysisItem[])}
            <RankingList
              {rows}
              rowId={(item: QvAnalysisItem) => `${uid}-personal-${item.id}`}
              rank={(item: QvAnalysisItem) => item.rank}
              rankWidth={numberColumns(formatExactAmount(personalItems.length))}
            >
              {#snippet children(
                item: QvAnalysisItem,
                rank: number | undefined,
              )}
                <LiveRankingRow
                  {scope}
                  itemSlugId={item.id}
                  {rank}
                  displayContent={readings.get(item.id)}
                  {compact}
                >
                  <QvRankingTally {item} {allowOpposition} voteScale={scale} />
                </LiveRankingRow>
              {/snippet}
            </RankingList>
          {/snippet}
        </AnalysisList>
      {/if}
    </AnalysisReportSection>
  {/if}
  {#if (section === "survey" || (participant && !results)) && showRetry}
    <ReadRetry
      message={m.participant_conversation_load_error()}
      loading={query.isFetching}
      retry={() => void query.refetch()}
    />
  {/if}
  {#if showCommunity && (section === "ranking" || compact)}
    <AnalysisReportSection
      {headingId}
      title={participant || pluralRankings.length
        ? m.comparison_analysis_community()
        : m.plural_raw()}
      action={compact
        ? {
            kind: "view-more",
            sectionLabel: m.comparison_analysis_community(),
            onselect: () => void tabs?.reveal("ranking"),
          }
        : { kind: "detail", controls: communityHelp }}
    >
      {@render ranking()}
    </AnalysisReportSection>
  {/if}
  {#if section === "survey"}
    {#if hasSurvey}
      <ActivitySurveyReport
        {scope}
        {headingId}
        {restriction}
        configured={hasSurvey}
      />
    {:else if !showRetry}
      <ActivitySkeleton view="analysis" />
    {/if}
  {:else if compact && hasSurvey}
    <ActivitySurveyReport
      {scope}
      {restriction}
      configured={hasSurvey}
      headingId={`${uid}-survey`}
      summary={() => void tabs?.reveal("survey")}
    />
  {/if}
</AnalysisReportLayout>

{#snippet ranking()}
  {#if results?.status === "unavailable"}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if results?.status === "restricted"}
    <p role="status">
      {results.reason === "while_closed"
        ? m.qv_analysis_open()
        : m.qv_analysis_facilitators_only()}
    </p>
  {:else if !showRetry && (results?.status === "open" || (!results && !isClosed))}
    <p class="mt-1 text-sm text-ink-light" role="status"
      >{m.qv_analysis_open()}</p
    >
  {:else}
    {#if showRetry || tallyStatus === "failed" || tallyStatus === "calculating"}
      <ReadRetry
        message={showRetry
          ? m.participant_conversation_load_error()
          : results?.status === "ready" && selection
            ? tallyStatus === "calculating"
              ? m.result_inputs_pending({ mode })
              : m.result_inputs_failed({ mode })
            : tallyStatus === "calculating"
              ? m.participant_conversation_loading()
              : m.authoring_action_failed()}
        label={m.project_create_check_again()}
        loading={query.isFetching}
        retry={() => void query.refetch()}
      />
    {/if}
    {#if results?.status === "ready"}
      {@const statementCount = results.items.length}
      {#if pluralRankings.length}
        {#snippet choiceLabel(item: { value: string; label: string })}
          <span class="inline-flex items-center gap-1">
            {#if item.value === defaultPluralOptionId}
              <DefaultStar active label={m.plural_default()} />
            {/if}
            <bdi>{item.label}</bdi>
          </span>
        {/snippet}
        <div class="flex min-w-0 flex-wrap items-center gap-x-2">
          <Select
            type="single"
            variant="compact"
            items={rankingChoices}
            triggerLabel={choiceLabel}
            itemLabel={choiceLabel}
            dir={getTextDirection()}
            value={displayedRanking?.optionId ?? rawOption}
            triggerProps={{ "aria-label": m.comparison_analysis_community() }}
            placeholder={m.plural_raw()}
            onValueChange={(id: string | undefined) => {
              if (id)
                selectedOption = {
                  conversationSlugId: options.queryKey[2],
                  id,
                };
            }}
          />
          {#if displayedRanking?.sources.length && !query.isError}
            <!-- A refreshed publication can reuse an option ID, not its source pins. -->
            {#key displayedRanking.sources}
              <QvPluralResultSources ranking={displayedRanking} />
            {/key}
          {/if}
          {#if compact}
            {@render communityHelp()}
          {/if}
        </div>
        {#if displayedRanking}
          <p class="text-sm text-ink-light">{m.plural_help_intro()}</p>
        {/if}
      {/if}
      {#if !participant}
        <ParticipantActionBar
          counts={{
            kind: "qv",
            open: false,
            participantCount: results.participantCount,
          }}
        >
          {#snippet list()}
            <p>
              {m.prioritization_analysis_statements()}:
              <AnimatedAmount amount={statementCount} exact />
            </p>
          {/snippet}
        </ParticipantActionBar>
      {/if}
      <AnalysisList
        rows={communityItems}
        text={(item: CommunityItem) =>
          rankingText(
            qvResultDisplay(rawItems.get(item.itemSlugId)?.displayContent),
          )}
        {compact}
        resetKey={displayedRanking?.optionId ?? rawOption}
      >
        {#snippet empty()}
          <p class="text-sm text-ink-light"
            >{m.polis_analysis_no_observations()}</p
          >
        {/snippet}
        {#snippet children(rows: readonly CommunityItem[])}
          <RankingList
            {rows}
            rowId={(item: CommunityItem) =>
              `${uid}-community-${item.itemSlugId}`}
            rank={(item: CommunityItem) => item.rank}
            rankWidth={numberColumns(formatExactAmount(communityItems.length))}
            totalWidth={totalColumns + 1}
          >
            {#snippet children(item: CommunityItem, rank: number | undefined)}
              {@const raw = rawItems.get(item.itemSlugId)}
              {@const score =
                "netHundredths" in item
                  ? formatSignedScore(item.netHundredths / 100)
                  : undefined}
              <LiveRankingRow
                {scope}
                itemSlugId={item.itemSlugId}
                {rank}
                displayContent={qvResultDisplay(raw?.displayContent)}
                sourceVersion={raw?.sourceVersion}
                {compact}
              >
                {#if raw}
                  <QvRankingTally
                    item={raw}
                    voteScale={communityScale}
                    {score}
                  />
                {:else if score}
                  <p class="text-end text-lg/tight font-semibold tabular-nums"
                    >{m.plural_score({ score })}</p
                  >
                {/if}
                {#if "netHundredths" in item}
                  <p
                    class="
                      mt-1 flex flex-wrap gap-x-3 text-xs wrap-anywhere
                      text-ink-light tabular-nums
                    "
                  >
                    <span
                      >{m.plural_adjusted_support({
                        score: adjustedAmount.format(
                          item.supportHundredths / 100,
                        ),
                      })}</span
                    >
                    <span
                      >{m.plural_adjusted_opposition({
                        score: adjustedAmount.format(
                          item.oppositionHundredths / 100,
                        ),
                      })}</span
                    >
                  </p>
                {/if}
              </LiveRankingRow>
            {/snippet}
          </RankingList>
        {/snippet}
      </AnalysisList>
    {:else if !results && !showRetry}
      <ActivitySkeleton view="analysis" />
    {/if}
  {/if}
{/snippet}
