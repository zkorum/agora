<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import { participantReportScope } from "#lib/api/activity-report-scope.js";
  import type { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import {
    gatheringFormatOptions,
    ownGatheringResponseKey,
    ownGatheringResponseOptions,
    publicGatheringFormatKey,
    publicGatheringResponsesKey,
  } from "#lib/api/gathering-participant-read.js";
  import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import { getGatheringResponseFields } from "$logic/agora/gathering-format.js";
  import { isEmbedRoute } from "$logic/agora/participant-paths.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportLayout from "$ui/agora/analysis-report-layout.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import LiveGatheringParticipation from "./live-gathering-participation.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ParticipantFeedback from "./participant-feedback.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublicGatheringResponses from "./public-gathering-responses.svelte";
  import RoutedActivityTabs from "./routed-activity-tabs.svelte";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";

  let {
    viewerId,
    entry,
    approvalRequired,
    closed,
    refreshSettings,
    client,
    conversationSlugId,
    href,
    sharePublicSlug,
    locale,
  }: {
    viewerId: string | undefined;
    entry: ParticipationEntry | undefined;
    approvalRequired: boolean;
    closed: boolean;
    refreshSettings: () => void;
    client: ReturnType<typeof createPublicConversationPageClient>;
    conversationSlugId: string;
    href: string;
    sharePublicSlug: string | undefined;
    locale: Locale;
  } = $props();
  const session = getProjectManagementSession();
  const liveRefresh = getLiveRefresh();
  const cache = useQueryClient();
  const headingId = $props.id();
  let pinnedHeight = $state(0);
  const scope = $derived(
    participantReportScope({
      session,
      client,
      conversationSlugId,
      locale,
      getUserId: () => viewerId,
    }),
  );
  // Keep the editor mounted across a login or first guest save, including a
  // transient failure of the new reader's report. Only reuse the public format.
  function publicFormat() {
    if (!viewerId) return;
    const { queryKey } = gatheringFormatOptions({
      client,
      conversationSlugId,
      locale,
    });
    return cache.getQueryData(queryKey);
  }
  const query = createQuery(() => ({
    ...gatheringFormatOptions(scope),
    placeholderData: publicFormat,
  }));
  const report = $derived(
    !query.isError || isTransientReadFailure(query.error)
      ? (query.data ?? publicFormat())
      : undefined,
  );
  // A refused write or a reconnect can reveal closure before the settings
  // event. Refresh the header as well as the participation controls.
  function reconcileClosure() {
    if (report && report.isClosed !== closed) untrack(refreshSettings);
  }
  $effect(reconcileClosure);
  const fields = $derived.by(() => {
    if (!report) return [];
    const display = new Map(
      report.fieldDisplayContent.map(({ fieldId, displayContent }) => [
        fieldId,
        displayContent,
      ]),
    );
    return report.responseFormat.map((field) => {
      const variant = display.get(field.fieldId);
      return variant?.status === "available"
        ? { ...field, label: variant.content.text }
        : field;
    });
  });
  const sections = $derived(
    (
      [
        { value: "responses", label: m.authoring_responses() },
        { value: "own", label: m.authoring_response_preview() },
        { value: "history", label: m.moderation_history() },
        { value: "survey", label: m.polis_analysis_survey() },
      ] as const
    ).filter(
      ({ value }) =>
        (value !== "survey" || report?.hasConfiguredSurvey) &&
        (value !== "history" || !report?.collectionRestriction),
    ),
  );
  const activeSection = $derived(
    !isEmbedRoute(page.route.id) &&
      page.url.searchParams.get("tab") === "analysis"
      ? (sections.find(
          ({ value }) => value === page.url.searchParams.get("view"),
        )?.value ?? "responses")
      : undefined,
  );
  const formActive = $derived(activeSection === undefined);
  const showPersonal = $derived(formActive || activeSection === "own");
  const own = createQuery(() => ({
    ...ownGatheringResponseOptions({
      client: session.client,
      getUserId: () => viewerId,
      onSessionError: session.reportSessionError,
      conversationSlugId,
      locale,
    }),
    enabled: showPersonal && !!viewerId && !!session.client,
  }));
  const personal = $derived(
    viewerId && (!own.isError || isTransientReadFailure(own.error))
      ? own.data
      : undefined,
  );
  const retryPersonal = $derived(!!viewerId && showReadRetry(own));
  async function awaitPersonal() {
    await Promise.all([
      own.isFetching && own.refetch({ cancelRefetch: false }),
      query.isPlaceholderData && query.refetch({ cancelRefetch: false }),
    ]);
    return own.isSuccess && query.isSuccess && !query.isPlaceholderData;
  }
  async function refresh(withdrawn = false) {
    const slug = conversationSlugId;
    const userId = viewerId;
    if (withdrawn) {
      // Do not fall back to a withdrawn response if the next read fails.
      await cache.resetQueries({
        queryKey: [ownGatheringResponseKey, userId, slug],
      });
    }
    await refreshLiveReportQueries({
      cache,
      filters: {
        predicate: ({ queryKey: [key, owner, target] }) =>
          key === ownGatheringResponseKey
            ? !withdrawn && owner === userId && target === slug
            : owner === slug &&
              (key === publicGatheringFormatKey ||
                key === publicGatheringResponsesKey),
      },
    });
  }
  function observeReport() {
    const slug = conversationSlugId;
    const userId = viewerId;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId: slug,
      method: "gathering",
      onGap() {
        if (slug !== conversationSlugId || userId !== viewerId) return;
        void refreshLiveReportQueries({
          cache,
          filters: { queryKey: [ownGatheringResponseKey, userId, slug] },
        });
      },
      async refresh() {
        if (slug === conversationSlugId && userId === viewerId) await refresh();
      },
    });
  }
  $effect(observeReport);
</script>

<RoutedActivityTabs
  {sharePublicSlug}
  bind:pinnedHeight
  {conversationSlugId}
  {href}
  method="gathering"
  analysis={!!activeSection}
  counts={report
    ? {
        kind: "gathering",
        participantCount: report.participantCount,
        responseCount: report.responseCount,
      }
    : undefined}
/>
<div
  style:--analysis-sticky-top={`${pinnedHeight}px`}
  class="
    grid min-w-0 grid-cols-1 gap-4
    [&_:is(input,textarea,button)]:scroll-mt-[calc(var(--analysis-sticky-top)+0.5rem)]
  "
>
  {#if showReadRetry(query)}
    <ReadRetry
      message={m.participant_conversation_load_error()}
      loading={query.isFetching}
      retry={() => void query.refetch()}
    />
  {/if}
  {#if report}
    {#if retryPersonal && showPersonal}
      <ReadRetry
        message={m.participant_conversation_load_error()}
        loading={own.isFetching}
        retry={() => void own.refetch()}
      />
    {/if}
    <div hidden={!formActive}>
      {#key conversationSlugId}
        <LiveGatheringParticipation
          {formActive}
          {conversationSlugId}
          {entry}
          {viewerId}
          {locale}
          {approvalRequired}
          {personal}
          {awaitPersonal}
          {retryPersonal}
          closed={closed || report.isClosed}
          format={fields}
          allowNewResponses={report.allowNewResponses}
          isAmendment={report.gatheringMode === "amend"}
          browseHref={`${href}?tab=analysis`}
          {refresh}
        />
      {/key}
    </div>
    {#if activeSection}
      <AnalysisReportLayout>
        {#snippet navigation()}
          <RoutedAnalysisTabs
            id={`${headingId}-navigation`}
            {sections}
            value={activeSection}
            defaultView="responses"
          />
        {/snippet}
        {#if activeSection === "survey"}
          <ActivitySurveyReport
            {scope}
            isGathering
            restriction={report.collectionRestriction}
            {headingId}
          />
        {:else if activeSection === "own"}
          <AnalysisReportSection
            {headingId}
            title={m.authoring_response_preview()}
          >
            {#if personal?.response}
              <GatheringAnswerList
                fields={getGatheringResponseFields({
                  responseFormat: fields,
                  answers: personal.response.answers,
                })}
              />
            {:else if session.identityStatus === "unavailable"}
              <p role="status">{m.auth_session_error()}</p>
            {:else if personal !== undefined || (!viewerId && session.identityStatus === "ready")}
              <p>{m.participant_gather_no_response()}</p>
            {:else if !retryPersonal}
              <span role="status" class="sr-only"
                >{m.participant_conversation_loading()}</span
              >
              <Skeleton class="h-24 w-full rounded-xl" />
            {/if}
          </AnalysisReportSection>
        {:else if report.collectionRestriction}
          <AnalysisReportSection {headingId} title={m.authoring_responses()}>
            <p
              >{report.collectionRestriction === "while_closed"
                ? m.gathering_response_visibility_waiting()
                : m.participant_gather_private()}</p
            >
          </AnalysisReportSection>
        {:else if activeSection === "history"}
          <AnalysisReportSection {headingId} title={m.moderation_history()}>
            <ParticipantFeedback
              view="history"
              {client}
              {conversationSlugId}
              {locale}
              {fields}
              viewerId={undefined}
            />
          </AnalysisReportSection>
        {:else if report.responseVisibility === "everyone"}
          {#key JSON.stringify([conversationSlugId, locale, viewerId])}
            <PublicGatheringResponses
              {scope}
              responseFormat={fields}
              {headingId}
            />
          {/key}
        {/if}
      </AnalysisReportLayout>
    {/if}
  {:else if !showReadRetry(query)}
    <ActivitySkeleton view={activeSection ? "analysis" : "form"} />
  {/if}
</div>
