<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import { activeSessionOptions } from "#lib/api/active-session.js";
  import { refreshActivityReports } from "#lib/api/activity-report-cache.js";
  import { participantReportScope } from "#lib/api/activity-report-scope.js";
  import {
    type ConversationPage,
    conversationPageQueryOptions,
    type ConversationPageRead,
    createPublicConversationPageClient,
    type InitialConversationPage,
  } from "#lib/api/conversation-page-query.js";
  import { postApiV1OpinionFetchCommentStatsByConversation } from "#lib/api/generated/sdk.gen.js";
  import { createLiveRead } from "#lib/api/live-read.js";
  import {
    forgetParticipationStatus,
    type ParticipationEntry,
    participationStatusOptions,
  } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import LiveComparisonBallot from "./live-comparison-ballot.svelte";
  import LiveConversationExport from "./live-conversation-export.svelte";
  import LiveMappingVote from "./live-mapping-vote.svelte";
  import LiveParticipationEntry from "./live-participation-entry.svelte";
  import LiveQvBallot from "./live-qv-ballot.svelte";
  import { getLiveRefresh } from "./live-refresh.js";
  import type {
    ParticipantCounts,
    ParticipantReportHandle,
  } from "./participant-count-details.js";
  import { restrictionNotice } from "./participant-moderation.js";
  import ParticipantStatementRemoval from "./participant-statement-removal.svelte";
  import {
    applyRestriction,
    setParticipationAccess,
  } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedMappingReport from "./published-mapping-report.svelte";
  import RoutedActivityTabs from "./routed-activity-tabs.svelte";
  import StandaloneConversationHeader from "./standalone-conversation-header.svelte";
  import StandaloneGatheringFormat from "./standalone-gathering-format.svelte";
  import {
    type RemovalReview,
    setStatementRemoval,
  } from "./statement-removal.js";
  import { setSurveyEntry } from "./survey-entry.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    conversationSlugId,
    embedded = false,
    publicSlug,
    locale,
    initial,
  }: {
    conversationSlugId: string;
    embedded?: boolean;
    publicSlug?: string;
    locale: Locale;
    initial: InitialConversationPage;
  } = $props();

  const client = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  const session = getProjectManagementSession();
  let participationEntry = $state<ParticipationEntry>();
  setSurveyEntry(() => participationEntry);
  const opinionParams = $derived(
    embedded ? [] : page.url.searchParams.getAll("opinion"),
  );
  const workspace = getWorkspaceProjects();
  const liveRefresh = getLiveRefresh();
  const userId = $derived(workspace.participantSession.owner.userId);
  let removal = $state.raw<RemovalReview>();
  let invalidated = $state(false);
  setStatementRemoval((review) => {
    invalidated = false;
    removal = review;
  });
  function observeRemoval() {
    if (
      removal &&
      (removal.body.expectedViewerId !== userId ||
        removal.body.conversationSlugId !== conversationSlugId)
    )
      removal = undefined;
  }
  $effect(observeRemoval);
  const cache = useQueryClient();
  const publicOptions = $derived(
    conversationPageQueryOptions({
      client,
      conversationSlugId,
      publicSlug,
      locale,
    }),
  );
  const initialData = $derived<ConversationPageRead | undefined>(
    initial.kind === "loaded"
      ? { kind: "available", conversation: initial.conversation }
      : initial.kind === "failed"
        ? { kind: "initial-failure" }
        : undefined,
  );
  const options = $derived(
    userId
      ? conversationPageQueryOptions({
          client: session.client,
          userId,
          conversationSlugId,
          locale,
          publicSlug,
        })
      : publicOptions,
  );
  const query = createQuery<ConversationPageRead>(() => ({
    ...options,
    enabled: browser,
    initialData: userId ? undefined : initialData,
    placeholderData: userId
      ? () => cache.getQueryData<ConversationPageRead>(publicOptions.queryKey)
      : undefined,
    initialDataUpdatedAt: "updatedAt" in initial ? initial.updatedAt : 0,
    // SSR already attempted the read. Keep its failure stale so focus or
    // reconnect can recover, but don't immediately repeat it on hydration.
    refetchOnMount: (cached) =>
      userId ? "always" : cached.state.data?.kind !== "initial-failure",
  }));
  const unavailable = $derived(query.data?.kind === "unavailable");
  const analysis = $derived(
    !embedded && page.url.searchParams.get("tab") === "analysis",
  );
  // An in-app visit by a guest may have no anonymous query or SSR snapshot.
  // Keep the public activity mounted through sign-in without carrying over
  // the previous reader's restriction or translation controls.
  let lastActivity: ConversationPage | undefined;
  const conversation = $derived.by(() => {
    if (query.data?.kind === "available") return query.data.conversation;
    // TanStack drops the public placeholder on a failed first signed read.
    // Keep drafts mounted during an outage without admitting a private write.
    if (userId && query.isError && isTransientReadFailure(query.error)) {
      const cached = cache.getQueryData<ConversationPageRead>(
        publicOptions.queryKey,
      );
      if (cached?.kind === "available") return cached.conversation;
    }
    if (
      query.isPending ||
      (query.isError && isTransientReadFailure(query.error))
    ) {
      if (lastActivity?.conversationSlugId === conversationSlugId)
        return lastActivity;
      if (query.isPending && initial.kind === "loaded")
        return initial.conversation;
    }
  });
  const embeddedPolis = $derived(
    embedded && conversation?.presentation.conversationType === "polis",
  );
  function rememberActivity() {
    if (query.data?.kind === "unavailable") lastActivity = undefined;
    if (query.isPlaceholderData || query.data?.kind !== "available") return;
    const current = query.data.conversation;
    const { conversationSlugId: slug, isClosed: closed } = current;
    if (
      lastActivity?.conversationSlugId === slug &&
      lastActivity.isClosed !== closed
    )
      showStatusToast({
        id: `activity-${slug}`,
        message: closed
          ? m.participant_activity_closed()
          : m.participant_activity_reopened(),
      });
    lastActivity = {
      conversationSlugId: slug,
      isClosed: closed,
      presentation: current.presentation,
      participantStatements: current.participantStatements,
      preModerationEnabled: current.preModerationEnabled,
      readStartedAt: current.readStartedAt,
      projectTitle: current.projectTitle,
      projectSlugId: current.projectSlugId,
      linkedConversation: current.linkedConversation,
      followUpConversations: current.followUpConversations,
      publicProjectSlug: current.publicProjectSlug,
      bannerImageUrl: current.bannerImageUrl,
      bannerGradient: current.bannerGradient,
      displayContent: { ...current.displayContent, translationControl: null },
    };
  }
  let tabBarHeight = $state(0);
  const statsKey = $derived(["mapping-stats", conversationSlugId] as const);
  const stats = createQuery(() => ({
    queryKey: statsKey,
    enabled:
      !!client &&
      conversation?.conversationSlugId === conversationSlugId &&
      conversation.presentation.conversationType === "polis",
    ...safeReadRetry,
    staleTime: 30_000,
    async queryFn({ signal, queryKey: [, slug] }) {
      if (!client) throw new Error("Missing activity client");
      const { data } = await postApiV1OpinionFetchCommentStatsByConversation({
        client,
        body: { conversationSlugId: slug },
        signal,
        throwOnError: true,
      });
      return data;
    },
  }));
  const counts = $derived(
    stats.data === cache.getQueryData(statsKey) &&
      (!stats.isError || isTransientReadFailure(stats.error))
      ? stats.data
      : undefined,
  );
  let mappingReport = $state.raw<
    ParticipantReportHandle & { loadingLiveReport(): boolean }
  >();
  const mappingCounts = $derived.by((): ParticipantCounts | undefined => {
    if (analysis) {
      if (!mappingReport?.loadingLiveReport())
        return mappingReport?.displayedCounts();
      if (
        !admitted ||
        hasFailure ||
        !stats.isSuccess ||
        stats.isStale ||
        counts?.isClosed !== conversation?.isClosed
      )
        return undefined;
    }
    return counts && { kind: "mapping", displayed: counts, latest: counts };
  });
  function refreshStats() {
    if (!stats.isEnabled) return;
    // A post-write refresh must not join an initial read from before the write.
    const filter = { queryKey: statsKey, exact: true };
    void cache.cancelQueries(filter);
    void cache.refetchQueries(filter);
  }
  const admitted = $derived(
    !query.isPlaceholderData &&
      query.data?.kind === "available" &&
      query.data.conversation.conversationSlugId === conversationSlugId,
  );
  // The public document can supply the heading, but not the reader's ballot.
  const ballotReady = $derived(
    admitted &&
      session.identityStatus === "ready" &&
      query.data === cache.getQueryData(options.queryKey),
  );
  const restriction = $derived(
    ballotReady && userId && query.data?.kind === "available"
      ? query.data.conversation.participationRestriction
      : undefined,
  );
  let previousRestriction: ConversationPage["participationRestriction"];
  function observeRestriction() {
    if (restriction === previousRestriction) return;
    previousRestriction = restriction;
    forgetParticipationStatus({ cache, conversationSlugId });
  }
  $effect(observeRestriction);
  async function preloadParticipationStatus() {
    const client = session.client;
    if (!client || analysis || !ballotReady || conversation?.isClosed !== false)
      return;
    const active = cache.getQueryData(
      activeSessionOptions({ client }).queryKey,
    );
    if (!active || ("userId" in active ? active.userId : undefined) !== userId)
      return;
    const statusOptions = participationStatusOptions({
      client,
      conversationSlugId,
      viewerId: userId,
      locale,
      sessionKind: active.kind,
      allowRecentStatus: true,
    });
    try {
      await cache.query(statusOptions);
    } catch {
      return;
    }
  }
  function observeParticipationScope() {
    void preloadParticipationStatus();
  }
  $effect(observeParticipationScope);
  const access = setParticipationAccess({
    get restriction() {
      return restriction;
    },
    get canContribute() {
      return ballotReady && !restriction;
    },
    get canVote() {
      return ballotReady && restriction !== "all";
    },
    get canAnswerSurvey() {
      return ballotReady && restriction !== "all";
    },
    get notice() {
      return restriction && restrictionNotice(restriction);
    },
    reportRestriction(error) {
      return applyRestriction({ cache, userId, conversationSlugId, error });
    },
  });
  async function confirmActivity() {
    // Login can finish before the signed page replaces the public placeholder.
    if (query.isPlaceholderData || query.isPending) {
      await query.refetch({ cancelRefetch: false });
      await tick();
    }
    return ballotReady;
  }
  const hasFailure = $derived(
    showReadRetry(query) || query.data?.kind === "initial-failure",
  );
  const title = $derived(
    conversation?.displayContent.content.title ?? m.collection_activity(),
  );

  function observeConversationSettings() {
    if (!liveRefresh || !admitted) return;
    const scope = options;
    const slug = conversationSlugId;
    const cached = cache.getQueryData<ConversationPageRead>(scope.queryKey);
    if (cached?.kind !== "available") return;
    let wasClosed = cached.conversation.isClosed;
    let active = true;
    let queued = false;
    let draining = false;
    const freshOptions = { ...scope, staleTime: 0 };

    function isCurrent() {
      return active && admitted && scope === options;
    }

    async function drain() {
      try {
        while (queued && isCurrent()) {
          if (cache.getQueryState(scope.queryKey)?.fetchStatus === "fetching") {
            // A read already in flight may predate the wakeup. Let it finish,
            // then cover every signal received so far with a fresh read.
            try {
              await cache.query(freshOptions);
            } catch {
              // The page query owns read failures and the Retry UI.
            }
          }
          if (!isCurrent()) return;
          queued = false;
          try {
            const result = await cache.query(freshOptions);
            if (!isCurrent() || result.kind !== "available") return;
            const { isClosed, presentation } = result.conversation;
            // Mounted reports subscribe directly to settings and readiness.
            // Only a lifecycle transition needs another cross-view refresh.
            if (isClosed === wasClosed) continue;
            void refreshActivityReports({
              cache,
              conversationSlugId: slug,
              method:
                presentation.conversationType === "polis"
                  ? "mapping"
                  : presentation.conversationType === "gathering"
                    ? "gathering"
                    : presentation.prioritizationType,
              // Reopening can revoke access to results from the closed round.
              mode: wasClosed && !isClosed ? "reset" : "invalidate",
            });
            wasClosed = isClosed;
          } catch {
            // Keep the last confirmed state; another signal or Retry can read again.
          }
        }
      } finally {
        draining = false;
      }
    }

    function onWakeup() {
      if (!isCurrent()) return;
      queued = true;
      if (draining) return;
      draining = true;
      queueMicrotask(() => void drain());
    }

    const statsFilter = { queryKey: statsKey, exact: true };
    let refreshingStats = false;
    const statsReads = createLiveRead(async () => {
      if (!isCurrent() || !stats.isEnabled) return;
      refreshingStats = true;
      try {
        await cache.refetchQueries(statsFilter, { cancelRefetch: false });
      } finally {
        refreshingStats = false;
      }
    });

    // A selection event can name the original frame, not the served one.
    // Even complete counters and higher snapshot IDs can belong to a replay.
    function wakeStats(replaceFrame = false) {
      if (!isCurrent() || !stats.isEnabled) return;
      // Retire pre-subscription reads. Let a slow live read make progress
      // through bursts, but never publish a superseded selection.
      if (replaceFrame || !refreshingStats)
        void cache.cancelQueries(statsFilter);
      void cache.invalidateQueries({ ...statsFilter, refetchType: "none" });
      statsReads.wake();
    }

    // Login or a locale change can replace this subscription without
    // replacing the public stats observer or reconnecting the stream.
    if (cache.getQueryState(statsKey)?.isInvalidated) statsReads.wake();

    const unsubscribe = liveRefresh.subscribe({
      topic: buildRealtimeConversationTopic({ conversationSlugId: slug }),
      conversationSlugId: slug,
      onReconnect: () => {
        forgetParticipationStatus({ cache, conversationSlugId: slug });
        onWakeup();
        wakeStats(true);
      },
      onNewOpinion: () => {
        wakeStats();
      },
      onAnalysis(event) {
        if (event.changeKind === "descriptions") return;
        const lifecycleChanged =
          event.isClosed !== undefined && event.isClosed !== wasClosed;
        wakeStats(
          lifecycleChanged ||
            event.closedSelectionChanged === true ||
            event.closingCheckpointIds !== undefined,
        );
        if (lifecycleChanged) onWakeup();
      },
      onOpinionStats(event) {
        const lifecycleChanged = event.isClosed !== wasClosed;
        wakeStats(lifecycleChanged);
        if (lifecycleChanged) onWakeup();
      },
      onSourceInvalidation: (change) => {
        if (change && "opinions" in change) onWakeup();
        wakeStats();
        const target = removal?.body.target;
        if (
          !change ||
          (target?.kind === "opinion" &&
            ("opinions" in change
              ? change.opinions.some(
                  (item) => item.opinionSlugId === target.opinionSlugId,
                )
              : change.opinionSlugId === target.opinionSlugId))
        )
          invalidated = true;
      },
      onComparisonItems: () => {
        if (removal?.body.target.kind === "prioritizationItem")
          invalidated = true;
      },
      onSettings: () => {
        forgetParticipationStatus({ cache, conversationSlugId: slug });
        onWakeup();
        wakeStats(true);
        void cache.invalidateQueries({
          queryKey: ["participation-survey", slug],
        });
      },
      onReport: (kind, configChanged) => {
        if (kind === "survey" && configChanged) {
          forgetParticipationStatus({ cache, conversationSlugId: slug });
          void cache.invalidateQueries({
            queryKey: ["participation-survey", slug],
          });
        }
      },
    });
    return () => {
      active = false;
      statsReads.dispose();
      unsubscribe();
    };
  }
</script>

<svelte:head>
  <title>{title} · {m.brand_name()}</title>
</svelte:head>

<article
  {@attach observeConversationSettings}
  {@attach rememberActivity}
  style:--analysis-sticky-top={`${tabBarHeight}px`}
  class={[
    "mx-auto grid w-full max-w-240 min-w-0 grid-cols-1 content-start",
    embeddedPolis
      ? "px-3 pt-1 pb-3"
      : `
        px-4 pt-4 pb-6
        sm:px-6 sm:pt-6
        lg:px-10 lg:pt-10
      `,
  ]}
>
  {#if conversation}
    {@const href = participantConversationHref({
      conversationSlugId,
      publicSlug: embedded ? conversation.publicProjectSlug : publicSlug,
      locale,
    })}
    <div
      class={[
        "grid min-w-0 grid-cols-1",
        embeddedPolis ? "mb-1 gap-1" : "mb-5 gap-4",
      ]}
    >
      <StandaloneConversationHeader
        {client}
        embeddedActivityHref={embedded ? href : undefined}
        {embeddedPolis}
        {conversation}
        {publicSlug}
        {locale}
        confirmed={admitted}
        refresh={() => query.refetch({ cancelRefetch: false })}
      />
      {#if access.notice}
        <p role="status" class="text-ink-dark">{access.notice}</p>
      {/if}
      <LiveParticipationEntry
        continuationHref={embedded ? href : undefined}
        bind:this={participationEntry}
        {conversationSlugId}
        {locale}
        viewerId={userId}
        {confirmActivity}
        isGathering={conversation.presentation.conversationType === "gathering"}
        isClosed={conversation.isClosed}
        onBlocked={() => void query.refetch({ cancelRefetch: false })}
      />
      {#if removal && removal.body.expectedViewerId === userId && removal.body.conversationSlugId === conversationSlugId && session.client}
        {#key removal}
          <ParticipantStatementRemoval
            client={session.client}
            review={removal}
            {invalidated}
            onclose={() => {
              removal = undefined;
              void query.refetch();
            }}
          />
        {/key}
      {/if}
    </div>
    {#if conversation.presentation.conversationType === "gathering"}
      <StandaloneGatheringFormat
        {href}
        sharePublicSlug={conversation.publicProjectSlug}
        viewerId={userId}
        entry={participationEntry}
        approvalRequired={conversation.preModerationEnabled}
        closed={conversation.isClosed}
        refreshSettings={() => void query.refetch({ cancelRefetch: false })}
        {client}
        {conversationSlugId}
        {locale}
      />
    {:else if conversation.presentation.conversationType === "polis" || conversation.presentation.prioritizationType === "comparisons"}
      {#if conversation.presentation.conversationType === "prioritizing"}
        {#key conversationSlugId}
          <LiveComparisonBallot
            sharePublicSlug={conversation.publicProjectSlug}
            activityTitle={title}
            {conversationSlugId}
            viewerId={userId}
            {client}
            {locale}
            {href}
            entry={participationEntry}
            active={!analysis}
            closed={conversation.isClosed}
            allowStatements={conversation.participantStatements.supported &&
              conversation.participantStatements.enabled}
            approvalRequired={conversation.preModerationEnabled}
            refresh={() => void query.refetch()}
          />
        {/key}
      {/if}
      {#if conversation.presentation.conversationType === "polis"}
        {#if !analysis && !hasFailure && showReadRetry(stats)}
          <ReadRetry
            message={m.refresh_failed()}
            loading={stats.isFetching}
            retry={refreshStats}
          />
        {/if}
        <RoutedActivityTabs
          sharePublicSlug={conversation.publicProjectSlug}
          bind:pinnedHeight={tabBarHeight}
          {conversationSlugId}
          {href}
          {analysis}
          method="polis"
          counts={mappingCounts}
          statementCount={counts?.opinionCount}
        />
        {#key conversationSlugId}
          <LiveMappingVote
            activityTitle={title}
            {opinionParams}
            publicSlug={conversation.publicProjectSlug}
            {tabBarHeight}
            publicClient={client}
            viewerId={userId}
            {conversationSlugId}
            {locale}
            active={!analysis}
            admitted={ballotReady}
            isClosed={conversation.isClosed}
            entry={participationEntry}
            votingPresentation={embedded
              ? "one_at_a_time"
              : conversation.presentation.votingPresentation}
            discoverOnly={embedded}
            approvalRequired={conversation.preModerationEnabled}
            allowStatements={conversation.participantStatements.supported &&
              conversation.participantStatements.enabled}
            refresh={() => {
              refreshStats();
              void query.refetch();
            }}
          />
        {/key}
        {#if analysis && session.identityStatus === "checking"}
          <ActivitySkeleton view="analysis" />
        {:else if analysis}
          <!-- Route updates can reevaluate this key without changing the reader. -->
          {#key JSON.stringify([conversationSlugId, userId, session.userId])}
            <PublishedMappingReport
              publicSlug={conversation.publicProjectSlug}
              bind:this={mappingReport}
              scope={participantReportScope({
                client,
                conversationSlugId,
                getUserId: () => userId,
                locale,
                session,
              })}
            >
              {#snippet exportAction()}
                <LiveConversationExport
                  {conversationSlugId}
                  activityTitle={title}
                  audience="participant"
                />
              {/snippet}
            </PublishedMappingReport>
          {/key}
        {/if}
      {/if}
    {:else}
      {#key conversationSlugId}
        <LiveQvBallot
          sharePublicSlug={conversation.publicProjectSlug}
          {conversationSlugId}
          {client}
          {locale}
          {analysis}
          admitted={ballotReady}
          {href}
          viewerId={userId}
          entry={participationEntry}
          closed={conversation.isClosed}
          refresh={() => void query.refetch()}
        />
      {/key}
    {/if}
  {/if}

  {#if unavailable}
    <WorkspacePageHeading title={m.participant_conversation_not_found()} />
  {/if}
  {#if hasFailure}
    {#if !conversation && !unavailable}
      <WorkspacePageHeading {title} />
    {/if}
    <div
      class="
        grid min-w-0 grid-cols-1 justify-items-start gap-3
        not-first:mt-4
      "
    >
      <p role="status" class="text-ink-light"
        >{m.participant_conversation_load_error()}</p
      >
      <Button
        variant="neutral"
        size="control"
        disabled={!browser}
        loading={query.isFetching}
        onclick={() => void query.refetch()}>{m.auth_retry()}</Button
      >
    </div>
  {:else if !conversation && !unavailable}
    <ActivitySkeleton header view={analysis ? "analysis" : "statements"} />
  {/if}
</article>
