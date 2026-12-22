<script lang="ts">
  import {
    createQuery,
    type CreateQueryResult,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import {
    activitySurveyReportOptions,
    type ActivitySurveyReportScope,
    surveyFrameMismatch,
  } from "#lib/api/activity-survey-report.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { geographicLevelLabel } from "$logic/agora/geographic-level.js";
  import type { PolisGroupCandidate } from "$logic/agora/polis-analysis.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import SurveyGeographyAttribution from "$ui/agora/survey-geography-attribution.svelte";
  import SurveyResultGroups from "$ui/agora/survey-result-groups.svelte";
  import type { SurveyQuestionBody } from "$ui/agora/view-types.js";
  import Combobox from "$ui/shared/combobox.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";

  import type { GeographicLevel } from "../../../../../shared/src/surveyGeography.js";
  import {
    activitySurveyGroups,
    activitySurveyObservations,
    geographicReportAreas,
    geographicReportLevels,
    overallSurveyGroup,
  } from "./activity-survey-report-presentation.js";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ParticipantSurveyAnswers from "./participant-survey-answers.svelte";
  import SectionHelp from "./polis-analysis/section-help.svelte";
  import SurveyGroupSelector from "./polis-analysis/survey-group-selector.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SurveyQuestionTranslation from "./survey-question-translation.svelte";

  let {
    scope,
    headingId,
    configured = false,
    isGathering = false,
    restriction,
    checkpointFallback,
    publication,
    summary,
  }: {
    scope: ActivitySurveyReportScope;
    headingId: string;
    configured?: boolean;
    isGathering?: boolean;
    restriction?: "while_closed" | "facilitators_only" | "unavailable";
    checkpointFallback?: Snippet;
    publication?: {
      surveyFrame: string | undefined;
      paused: boolean;
      query: Pick<CreateQueryResult, "isFetching" | "refetch">;
    } & (
      | { method: "comparisons" }
      | {
          method: "mapping";
          candidate:
            Pick<PolisGroupCandidate, "groups" | "myGroupId"> | undefined;
          participantCount: number | undefined;
        }
    );
    summary?: () => void;
  } = $props();

  // Only historical reads require an admitted checkpoint. A cached
  // survey cannot establish that the checkpoint is still available.
  const blocked = $derived(!!restriction || !!checkpointFallback);
  const options = $derived(
    activitySurveyReportOptions(
      blocked ? { ...scope, client: undefined } : scope,
    ),
  );
  const query = createQuery(() => options);
  const showRetry = $derived(!blocked && showReadRetry(query));
  const cache = useQueryClient();
  const liveRefresh = getLiveRefresh();
  const workspace = getWorkspaceProjects();
  const session = getProjectManagementSession();
  const viewerId = $derived(workspace.participantSession.owner.userId);
  function observeSurvey() {
    const report = options;
    const { conversationSlugId } = scope;
    if (
      blocked ||
      !scope.client ||
      (scope.audience === "management" && !scope.getUserId())
    )
      return;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "survey",
      surveyLocale: scope.locale,
      async refresh() {
        if (report !== options) return;
        await refreshLiveReportQueries({
          cache,
          filters: { queryKey: report.queryKey, exact: true },
        });
      },
    });
  }
  $effect(observeSurvey);
  const result = $derived.by(() => {
    if (checkpointFallback) return undefined;
    if (restriction === "unavailable") return { kind: "unavailable" } as const;
    if (restriction)
      return { kind: "restricted", reason: restriction } as const;
    return !query.isError || isTransientReadFailure(query.error)
      ? query.data
      : undefined;
  });
  const report = $derived(result?.kind === "report" ? result : undefined);
  const showSection = $derived(
    !summary ||
      (!checkpointFallback &&
        restriction !== "unavailable" &&
        (configured || report?.hasSurvey === true)),
  );
  const rows = $derived(report?.rows ?? []);
  const readings = $derived(
    new Map(
      report?.questionDisplayContents?.map((item) => [
        item.questionSlugId,
        item,
      ]),
    ),
  );
  const mismatch = $derived(
    publication &&
      report &&
      surveyFrameMismatch({
        method: publication.method,
        expected: publication.surveyFrame,
        survey: report,
      }),
  );
  const matching = $derived(
    !!report?.surveyFrame && report.surveyFrame === publication?.surveyFrame,
  );
  const refreshing = $derived(
    query.isFetching || publication?.query.isFetching,
  );
  function refreshPublication() {
    void publication?.query.refetch({ cancelRefetch: false });
    void query.refetch({ cancelRefetch: false });
  }
  // Independently admitted reads can straddle a publication. Wait for both
  // reads, then make one fresh pair per selection before offering Retry.
  let attempted: string | undefined;
  function reconcilePublication() {
    if (refreshing) return;
    if (!mismatch || publication?.paused) {
      attempted = undefined;
      return;
    }
    const key = JSON.stringify(options.queryKey);
    if (attempted === key || showRetry) return;
    attempted = key;
    refreshPublication();
  }
  $effect(reconcilePublication);
  const clusters = $derived(activitySurveyGroups(rows));
  const map = $derived.by(() => {
    if (
      !matching ||
      publication?.method !== "mapping" ||
      summary ||
      !clusters.length
    )
      return undefined;
    const { candidate, participantCount } = publication;
    if (!candidate || participantCount === undefined) return undefined;
    // Cluster IDs are local to a solution. Never pair a partial breakdown
    // with an unrelated map, even if some of the IDs happen to overlap.
    if (
      candidate.groups.length !== clusters.length ||
      !candidate.groups.every(({ id }) =>
        clusters.some(({ value }) => value === `cluster:${id}`),
      )
    )
      return undefined;
    return { candidate, participantCount };
  });
  const selectionFrame = $derived(
    JSON.stringify([
      scope.conversationSlugId,
      scope.mapping?.checkpointSlugId,
      scope.mapping?.analysisView,
      scope.comparison?.checkpointSlugId,
      scope.getUserId?.(),
      report?.surveyFrame,
    ]),
  );
  let selection: {
    frame: string;
    value: string;
    level?: GeographicLevel;
    area?: string;
  } = $derived({
    frame: selectionFrame,
    value: overallSurveyGroup,
  });
  function select(value: string | undefined) {
    selection = {
      ...selection,
      value: value ?? overallSurveyGroup,
      area: undefined,
    };
  }
  const selectedGroup = $derived(
    map?.candidate.groups.find(({ id }) => selection.value === `cluster:${id}`),
  );
  const overall = $derived({
    value: overallSurveyGroup,
    label: map
      ? m.polis_analysis_all_groups()
      : m.polis_analysis_all_participants(),
  });
  const groups = $derived([overall, ...clusters]);
  const group = $derived(
    selectedGroup
      ? { value: selection.value, label: selectedGroup.name }
      : (groups.find(({ value }) => selection.value === value) ?? overall),
  );
  const levels = $derived(geographicReportLevels(rows));
  const originalLevel = $derived(
    levels.find((candidate) =>
      rows.every(
        ({ geographicPath }) =>
          !geographicPath?.length || geographicPath.at(-1)?.level === candidate,
      ),
    ),
  );
  const level = $derived(levels.find((value) => value === selection.level));
  const showLevel = $derived(levels.some((value) => value !== originalLevel));
  const areas = $derived(summary ? [] : geographicReportAreas({ rows, level }));
  const area = $derived(
    areas.length > 1
      ? areas.find(({ value }) => value === selection.area)?.value
      : undefined,
  );
  const observations = $derived(
    activitySurveyObservations({ rows, group: group.value, level, area }),
  );
</script>

{#snippet surveyHelp()}
  <SectionHelp section="survey" />
{/snippet}

{#snippet reading(
  questionSlugId: string,
  surveyScope: "project" | "activity",
  render: SurveyQuestionBody,
)}
  {@const question = readings.get(questionSlugId)}
  {#if question}
    <SurveyQuestionTranslation
      conversationSlugId={scope.conversationSlugId}
      locale={scope.locale}
      scope={surveyScope}
      {questionSlugId}
      sourceContent={question.sourceContent}
      displayContent={question.displayContent}
      children={render}
    />
  {:else}
    {@render render()}
  {/if}
{/snippet}

{#snippet questions()}
  {#if !summary && (showLevel || areas.length > 1)}
    <div
      class={[
        "grid min-w-0 gap-3",
        showLevel && areas.length > 1 && "sm:grid-cols-2",
      ]}
    >
      {#if showLevel}
        <Select
          type="single"
          variant="field"
          dir={getTextDirection()}
          label={m.survey_geo_level()}
          placeholder={m.survey_geo_level()}
          items={levels.map((value) => ({
            value,
            label: geographicLevelLabel(value),
          }))}
          value={level ?? originalLevel}
          clearable={!originalLevel}
          onValueChange={(value: GeographicLevel | undefined) => {
            selection = {
              ...selection,
              level: value === originalLevel ? undefined : value,
              area: undefined,
            };
          }}
        />
      {/if}
      {#if areas.length > 1}
        <Combobox
          type="single"
          dir={getTextDirection()}
          label={m.survey_geo_scope()}
          placeholder={m.survey_geo_world()}
          items={areas}
          value={area}
          clearable
          onValueChange={(value: string | undefined) => {
            selection = { ...selection, area: value };
          }}
        />
      {/if}
    </div>
  {/if}
  <SurveyResultGroups
    {groups}
    {group}
    {observations}
    reading={readings.size ? reading : undefined}
    compact={!!summary}
    onselect={map ? undefined : select}
  />
  {#if rows.some(({ geographicPath }) => geographicPath?.length)}
    <SurveyGeographyAttribution />
  {/if}
{/snippet}

{#if !summary && scope.audience === "participant" && session.client}
  {#key `${scope.conversationSlugId}:${viewerId ?? ""}`}
    <ParticipantSurveyAnswers
      {viewerId}
      {isGathering}
      resultsHeadingId={headingId}
      client={session.client}
      conversationSlugId={scope.conversationSlugId}
      locale={scope.locale}
    />
  {/key}
{/if}
{#if showSection}
  <AnalysisReportSection
    {headingId}
    title={m.polis_analysis_survey_results()}
    action={summary
      ? {
          kind: "view-more",
          sectionLabel: m.polis_analysis_survey(),
          onselect: summary,
        }
      : report?.hasSurvey
        ? { kind: "detail", controls: surveyHelp }
        : undefined}
  >
    {#if showRetry}
      <ReadRetry
        message={m.participant_conversation_load_error()}
        loading={query.isFetching}
        retry={() => void query.refetch()}
      />
    {/if}
    {#if checkpointFallback}
      {@render checkpointFallback()}
    {:else if result?.kind === "restricted"}
      <p role="status">
        {result.reason === "while_closed"
          ? m.activity_survey_report_waiting_for_close()
          : m.activity_survey_report_facilitators_only()}
      </p>
    {:else if result?.kind === "unavailable"}
      <p role="status">
        {"reason" in result
          ? result.reason === "no_capture"
            ? m.activity_survey_report_no_capture()
            : m.qv_tally_visibility_help()
          : m.participant_conversation_not_found()}
      </p>
    {:else if report}
      {#if publication?.paused && !matching}
        <p role="status">{m.polis_analysis_no_observations()}</p>
      {:else if mismatch}
        {#if refreshing}
          <ActivitySkeleton view="analysis" />
        {:else if !showRetry}
          <ReadRetry
            message={m.participant_conversation_load_error()}
            loading={false}
            retry={refreshPublication}
          />
        {/if}
      {:else if configured && !report.hasSurvey}
        <p role="status">{m.polis_analysis_no_observations()}</p>
      {:else if report.hasSurvey}
        {#if report.basis === "captured"}
          <p class="text-sm text-ink-base">
            {m.activity_survey_report_captured()}
          </p>
        {/if}
        {#if map}
          <SurveyGroupSelector
            candidate={map.candidate}
            participantCount={map.participantCount}
            group={selectedGroup}
            onselect={(id: string | undefined) => {
              select(id === undefined ? undefined : `cluster:${id}`);
            }}
          >
            {@render questions()}
          </SurveyGroupSelector>
        {:else}
          {@render questions()}
        {/if}
      {:else}
        <p>{m.polis_analysis_no_survey()}</p>
      {/if}
    {:else if !showRetry}
      <ActivitySkeleton view="analysis" />
    {/if}
  </AnalysisReportSection>
{/if}
