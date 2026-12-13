<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { SvelteURLSearchParams } from "svelte/reactivity";

  import { refreshActivityReports } from "#lib/api/activity-report-cache.js";
  import {
    conversationPageQueryOptions,
    type ConversationPageRead,
    createPublicConversationPageClient,
    type InitialConversationPage,
  } from "#lib/api/conversation-page-query.js";
  import { postApiV1OpinionFetchCommentStatsByConversation } from "#lib/api/generated/sdk.gen.js";
  import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import Button from "$ui/shared/button.svelte";
  import { showStatusToast } from "$ui/shared/toast.js";

  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import LinkedMappingOpinion from "./linked-mapping-opinion.svelte";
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
  import ParticipantStatementRemoval from "./participant-statement-removal.svelte";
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
  let checkingParticipation = $state(false);

  function canOpenMappingBallot() {
    return (
      conversation?.presentation.conversationType === "polis" &&
      !conversation.isClosed &&
      !conversation.preModerationEnabled
    );
  }

  async function openMappingBallot(opener: HTMLElement) {
    if (!participationEntry || checkingParticipation || !canOpenMappingBallot())
      return;
    const origin = page.url.href;
    checkingParticipation = true;
    try {
      const result = await participationEntry.requestParticipation({
        action: "vote",
        opener,
      });
      if (
        (result.kind === "ready" ||
          (result.kind === "returned" && result.completed)) &&
        result.viewerId === userId &&
        page.url.href === origin &&
        !navigating.to &&
        canOpenMappingBallot()
      ) {
        await goto(
          participantConversationHref({
            conversationSlugId,
            publicSlug,
            locale,
          }),
        );
      }
    } finally {
      checkingParticipation = false;
    }
  }
  const opinionParams = $derived(
    embedded ? [] : page.url.searchParams.getAll("opinion"),
  );
  // Invalid links show unavailable rather than opening an unrelated ballot.
  const hasOpinionLink = $derived(opinionParams.length > 0);
  const linkedOpinionSlugId = $derived(
    opinionParams.length === 1 && /^[A-Za-z0-9_-]{1,10}$/.test(opinionParams[0])
      ? opinionParams[0]
      : undefined,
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
      : initial.kind === "standalone"
        ? { kind: "standalone" }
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
    refetchOnMount: (cached) => cached.state.data?.kind !== "initial-failure",
  }));
  const unavailable = $derived(query.data?.kind === "unavailable");
  const analysis = $derived(
    !embedded && page.url.searchParams.get("tab") === "analysis",
  );
  const fallbackHref = $derived.by(() => {
    const href = participantConversationHref({ conversationSlugId });
    if (analysis) return href + page.url.search;
    if (!hasOpinionLink) return href;
    const params = new SvelteURLSearchParams();
    for (const value of opinionParams) params.append("opinion", value);
    return `${href}?${params}`;
  });
  async function replaceFormerBrand() {
    try {
      await goto(fallbackHref, { replace: true });
    } catch {
      // The visible link remains usable when automatic navigation fails.
    }
  }
  const conversation = $derived(
    query.data?.kind === "available"
      ? query.data.conversation
      : query.isPending && initial.kind === "loaded"
        ? initial.conversation
        : undefined,
  );
  let lastStatus: { slug: string; closed: boolean } | undefined;
  function announceStatus() {
    if (query.isPlaceholderData || query.data?.kind !== "available") return;
    const { conversationSlugId: slug, isClosed: closed } =
      query.data.conversation;
    if (lastStatus?.slug === slug && lastStatus.closed !== closed)
      showStatusToast({
        id: `activity-${slug}`,
        message: closed
          ? m.participant_activity_closed()
          : m.participant_activity_reopened(),
      });
    lastStatus = { slug, closed };
  }
  let tabBarHeight = $state(0);
  const showLiveMappingBallot = $derived(
    !hasOpinionLink && conversation?.presentation.conversationType === "polis",
  );
  const stats = createQuery(() => ({
    queryKey: ["mapping-stats", conversationSlugId],
    enabled:
      !!client && conversation?.presentation.conversationType === "polis",
    ...safeReadRetry,
    staleTime: 30_000,
    async queryFn({ signal }) {
      if (!client) throw new Error("Missing activity client");
      const { data } = await postApiV1OpinionFetchCommentStatsByConversation({
        client,
        body: { conversationSlugId },
        signal,
        throwOnError: true,
      });
      return data;
    },
  }));
  const counts = $derived(
    !stats.isError || isTransientReadFailure(stats.error)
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
    if (stats.isEnabled) void stats.refetch({ cancelRefetch: false });
  }
  const admitted = $derived(
    !query.isPlaceholderData &&
      query.data?.kind === "available" &&
      query.data.conversation.conversationSlugId === conversationSlugId,
  );
  // The public document can supply the heading, but not the reader's ballot.
  const ballotReady = $derived(admitted && session.identityStatus === "ready");
  const hasFailure = $derived(
    query.isError || query.data?.kind === "initial-failure",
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

    const unsubscribe = liveRefresh.subscribe({
      topic: buildRealtimeConversationTopic({ conversationSlugId: slug }),
      conversationSlugId: slug,
      onReconnect: () => {
        onWakeup();
        refreshStats();
      },
      onAnalysis: refreshStats,
      onSourceInvalidation: (slugs) => {
        refreshStats();
        const target = removal?.body.target;
        if (
          !slugs ||
          (target?.kind === "opinion" && slugs.includes(target.opinionSlugId))
        )
          invalidated = true;
        if (
          hasOpinionLink &&
          (!slugs ||
            (linkedOpinionSlugId && slugs.includes(linkedOpinionSlugId)))
        )
          void cache.resetQueries({
            queryKey: ["linked-opinion", userId, locale, slug],
          });
      },
      onComparisonItems: () => {
        if (removal?.body.target.kind === "prioritizationItem")
          invalidated = true;
      },
      onSettings: () => {
        onWakeup();
        void cache.invalidateQueries({
          queryKey: ["participation-survey", slug],
        });
      },
      onReport: (kind, configChanged) => {
        if (kind === "survey" && configChanged)
          void cache.invalidateQueries({
            queryKey: ["participation-survey", slug],
          });
      },
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }
</script>

<svelte:head>
  <title>{title} · {m.brand_name()}</title>
</svelte:head>

<article
  {@attach observeConversationSettings}
  {@attach announceStatus}
  style:--analysis-sticky-top={`${tabBarHeight}px`}
  class="
    mx-auto grid min-h-(--conversation-min-height) w-full max-w-240 min-w-0
    grid-cols-1 content-start px-4 pt-4 pb-12
    sm:px-6 sm:pt-6
    lg:px-10 lg:pt-10
  "
>
  {#if conversation}
    <div class="mb-5 grid min-w-0 grid-cols-1 gap-4">
      <StandaloneConversationHeader
        {client}
        {embedded}
        {conversation}
        {publicSlug}
        {locale}
        confirmed={!query.isPlaceholderData}
        refresh={() => query.refetch({ cancelRefetch: false })}
      />
      <LiveParticipationEntry
        continuationHref={embedded
          ? participantConversationHref({ conversationSlugId })
          : undefined}
        bind:this={participationEntry}
        {conversationSlugId}
        {locale}
        viewerId={userId}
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
        viewerId={userId}
        entry={participationEntry}
        approvalRequired={conversation.preModerationEnabled}
        closed={conversation.isClosed}
        refreshSettings={() => void query.refetch({ cancelRefetch: false })}
        {client}
        {conversationSlugId}
        {locale}
        {publicSlug}
      />
    {:else if conversation.presentation.conversationType === "polis" || conversation.presentation.prioritizationType === "comparisons"}
      {@const href = participantConversationHref({
        conversationSlugId,
        publicSlug,
      })}
      {#if conversation.presentation.conversationType === "prioritizing"}
        {#key conversationSlugId}
          <LiveComparisonBallot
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
        <RoutedActivityTabs
          bind:pinnedHeight={tabBarHeight}
          {conversationSlugId}
          {href}
          {analysis}
          method="polis"
          counts={mappingCounts}
          statementCount={counts?.opinionCount}
        />
      {/if}
      {#if showLiveMappingBallot && conversation.presentation.conversationType === "polis"}
        {#key conversationSlugId}
          <LiveMappingVote
            activityTitle={title}
            {publicSlug}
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
      {/if}
      {#if session.identityStatus === "checking" && conversation.presentation.conversationType === "polis" && (analysis || hasOpinionLink)}
        <ActivitySkeleton view={analysis ? "analysis" : "single"} />
      {:else if analysis && conversation.presentation.conversationType === "polis"}
        <!-- Route updates can reevaluate this key without changing the reader. -->
        {#key JSON.stringify([conversationSlugId, userId, session.userId])}
          <PublishedMappingReport
            bind:this={mappingReport}
            scope={session.userId && session.client
              ? {
                  client: session.client,
                  conversationSlugId,
                  locale,
                  audience: "participant",
                  getUserId: () => session.userId,
                  onSessionError: session.reportSessionError,
                }
              : { client, conversationSlugId, locale, audience: "participant" }}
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
      {:else if hasOpinionLink && conversation.presentation.conversationType === "polis"}
        {#key `${conversationSlugId}:${linkedOpinionSlugId ?? ""}:${userId ?? ""}`}
          <LinkedMappingOpinion
            {publicSlug}
            client={userId ? session.client : client}
            {userId}
            {locale}
            {conversationSlugId}
            opinionSlugId={linkedOpinionSlugId}
          />
        {/key}
        {#if !conversation.preModerationEnabled}
          <Button
            class="mt-4 justify-self-start"
            variant="solid"
            size="control"
            disabled={!browser || !session.client || conversation.isClosed}
            loading={checkingParticipation}
            onclick={(
              event: MouseEvent & { currentTarget: HTMLButtonElement },
            ) => void openMappingBallot(event.currentTarget)}
            >{m.app_nav_participate()}</Button
          >
        {/if}
      {/if}
    {:else}
      {#key conversationSlugId}
        <LiveQvBallot
          {conversationSlugId}
          {client}
          {locale}
          {analysis}
          admitted={ballotReady}
          href={participantConversationHref({ conversationSlugId, publicSlug })}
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
        disabled={!browser || query.isFetching}
        onclick={() => void query.refetch()}>{m.auth_retry()}</Button
      >
    </div>
  {:else if query.data?.kind === "standalone"}
    <Button
      href={fallbackHref}
      variant="neutral"
      {@attach () => {
        void replaceFormerBrand();
      }}
    >
      {m.linked_conversation_project_view()}
    </Button>
  {:else if !conversation && !unavailable}
    <ActivitySkeleton header view={analysis ? "analysis" : "statements"} />
  {/if}
</article>
