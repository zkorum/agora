<script lang="ts">
  import {
    createInfiniteQuery,
    createQuery,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import {
    getAbortSignal,
    onDestroy,
    onMount,
    type Snippet,
    tick,
    untrack,
  } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import {
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { linkedOpinionOptions } from "#lib/api/linked-opinion.js";
  import { createLiveRead } from "#lib/api/live-read.js";
  import {
    type BallotUpdate,
    createMappingBallot,
    mappingProgress,
  } from "#lib/api/mapping-ballot.js";
  import {
    invalidateOpinionSources,
    mappingBallotOptions,
    type MappingOpinion,
    mappingOpinionPageOptions,
    mappingOpinionPageQueryPrefix,
    mappingOpinionQueryPrefix,
    MAX_MAPPING_OPINION_EXCLUSIONS,
    nextMappingOpinionOptions,
    type OpinionNotice,
    type OpinionSlot,
    replaceOpinionSlots,
    unlinkOpinionAuthor,
  } from "#lib/api/mapping-vote.js";
  import {
    forgetParticipationStatus,
    hasRecentAdmission,
    type ParticipationEntry,
    type ParticipationResult,
  } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { beforeNavigate } from "$app/navigation";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import OneAtATime from "$ui/agora/one-at-a-time.svelte";
  import OpinionCardBody from "$ui/agora/opinion-card-body.svelte";
  import OpinionVoteControls from "$ui/agora/opinion-vote-controls.svelte";
  import StatementCard from "$ui/agora/statement-card.svelte";
  import type { OpinionVoteChoice } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import { dismissToast, showErrorToast } from "$ui/shared/toast.js";

  import {
    buildRealtimeConversationTopic,
    type SSEEventDataByType,
  } from "../../../../../shared/src/types/sse.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import ClosedVoteWithdrawal from "./closed-vote-withdrawal.svelte";
  import { focusedMenuTrigger } from "./focused-menu-trigger.js";
  import LiveMappingComposer from "./live-mapping-composer.svelte";
  import { getLiveRefresh } from "./live-refresh.js";
  import MappingEmptyState from "./mapping-empty-state.svelte";
  import { createMappingOpinionTarget } from "./mapping-opinion-target.svelte.js";
  import { opinionList } from "./opinion-list.js";
  import { moderationReasons } from "./opinion-moderation.js";
  import OpinionReading from "./opinion-reading.svelte";
  import ParticipantFeedback from "./participant-feedback.svelte";
  import {
    oneAtATimeOrder,
    type ParticipantOpinionFilter,
    participantOpinionFilters,
  } from "./participant-opinion-filter.js";
  import ParticipantStatementLayout from "./participant-statement-layout.svelte";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getStatementRemoval } from "./statement-removal.js";
  import { getTranslationRequests } from "./translation-requests.svelte.js";
  import type {
    LiveStatementComposerHandle,
    ParticipantStatementFilter,
  } from "./view-types.js";
  import VoteConfirmation from "./vote-confirmation.svelte";

  let {
    activityTitle,
    publicSlug,
    publicClient,
    opinionParams,
    tabBarHeight = 0,
    viewerId,
    conversationSlugId,
    locale,
    active,
    admitted,
    isClosed,
    entry,
    votingPresentation,
    discoverOnly = false,
    allowStatements,
    approvalRequired = false,
    refresh,
  }: {
    activityTitle: string;
    publicSlug: string | undefined;
    publicClient: Client | undefined;
    opinionParams: readonly string[];
    tabBarHeight?: number;
    viewerId: string | undefined;
    conversationSlugId: string;
    locale: Locale;
    active: boolean;
    admitted: boolean;
    isClosed: boolean;
    entry: ParticipationEntry | undefined;
    votingPresentation: "list" | "one_at_a_time";
    discoverOnly?: boolean;
    allowStatements: boolean;
    approvalRequired?: boolean;
    refresh: () => void;
  } = $props();

  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const reviewRemoval = getStatementRemoval();
  const translations = getTranslationRequests();
  const liveRefresh = getLiveRefresh();
  const cache = useQueryClient();
  const headingId = $props.id();
  interface MappingWithdrawal {
    kind: "mapping";
    opinionSlugId: string;
  }
  let withdrawal = $state.raw<{
    request: (target: MappingWithdrawal) => void;
    canWithdraw: () => boolean;
  }>();
  let composer = $state.raw<LiveStatementComposerHandle>();
  let filterOpen = $state(false);
  let selection = $state<ParticipantOpinionFilter>("discover");
  const client = $derived(viewerId ? session.client : publicClient);
  const enabled = $derived(active && admitted);
  const target = createMappingOpinionTarget(() => ({
    opinionParams,
    active,
    client: enabled ? client : undefined,
    userId: viewerId,
    locale,
    conversationSlugId,
  }));
  const filters = $derived(
    participantOpinionFilters({
      showPersonalFilters: !!viewerId,
      moderatedCount: 0,
    }).filter(
      ({ value }) =>
        !discoverOnly || (value !== "new" && value !== "moderated"),
    ),
  );
  const filter = $derived.by(() => {
    if (target.opinion?.moderation.status === "moderated") return "moderated";
    if (target.request?.kind === "link") return "discover";
    return (
      filters.find((item) => item.value === selection)?.value ?? "discover"
    );
  });
  const selectedOrder = $derived(
    oneAtATimeOrder({ votingPresentation, filter }),
  );
  const oneAtATime = $derived(selectedOrder !== undefined);
  const order = $derived(selectedOrder ?? "discover");
  const feedbackView = $derived(
    filter === "my_statements"
      ? "mine"
      : filter === "moderated"
        ? "history"
        : undefined,
  );
  let personalList = $state.raw<{
    opinion: (slug: string) => MappingOpinion | undefined;
  }>();
  const add = $derived(composer?.addControl());
  const ballotActive = () => enabled && !isClosed && readable && !destroyed;
  const isAlive = () => !destroyed;
  const pages = createInfiniteQuery(() => ({
    ...mappingOpinionPageOptions({
      client,
      viewerId,
      conversationSlugId,
      locale,
      filter,
      active: enabled && !oneAtATime && !feedbackView,
    }),
    // Returning to the tab must not implicitly press “Show new statements”.
    // Explicit refresh and stream gaps still revalidate the whole list.
    refetchOnWindowFocus: () => !hasNewOpinions,
    refetchOnReconnect: () => !hasNewOpinions,
    // Keep only public pages through the first guest vote or publication.
    placeholderData: (previous, query) =>
      viewerId &&
      query?.queryKey[1] === conversationSlugId &&
      query.queryKey[2] === undefined &&
      query.queryKey[3] === locale &&
      query.queryKey[4] === filter
        ? previous
        : undefined,
  }));
  const includeProgress = $derived(
    votingPresentation === "one_at_a_time" && !isClosed,
  );
  interface Card {
    id: string;
    slot: OpinionSlot;
    spokenLanguageRevision: number;
  }
  function emptyHistory() {
    return {
      position: 0,
      cards: new Array<Card>(),
      positions: new SvelteMap<string, number>(),
    };
  }
  function indexCards({
    stack,
    start,
  }: {
    stack: ReturnType<typeof emptyHistory>;
    start: number;
  }) {
    for (let i = start; i < stack.cards.length; i++)
      stack.positions.set(stack.cards[i].id, i);
  }
  function removeCard({
    stack,
    slug,
  }: {
    stack: ReturnType<typeof emptyHistory>;
    slug: string;
  }) {
    const index = stack.positions.get(slug);
    if (index === undefined) return;
    if (index < stack.position) stack.position--;
    stack.cards.splice(index, 1);
    stack.positions.delete(slug);
    indexCards({ stack, start: index });
  }
  let histories = $state({ discover: emptyHistory(), new: emptyHistory() });
  const history = $derived(histories[order]);
  const current = $derived(history.cards.at(history.position));
  const changes = new SvelteMap<string, BallotUpdate>();
  const priorChoices = new SvelteMap<string, OpinionVoteChoice | undefined>();
  let observedViewer: string | undefined;
  let guestCard = $state<string>();
  let onboarding = $state.raw<{ request: VoteRequest; checking: boolean }>();
  function opinionSlugIds() {
    return untrack(() => {
      if (observedViewer && observedViewer !== viewerId) return [];
      const ids: string[] = [];
      if (onboarding) ids.push(onboarding.request.item.opinionSlugId);
      if (guestCard) ids.push(guestCard);
      if (target.request?.slug) ids.push(target.request.slug);
      if (current) ids.push(current.id);
      for (const [slug, change] of changes)
        if (change.phase === "unconfirmed") ids.push(slug);
      for (const [slug, change] of changes)
        if (change.phase !== "unconfirmed" && change.phase !== "confirmed")
          ids.push(slug);
      for (const [slug, change] of changes)
        if (change.phase === "confirmed") ids.push(slug);
      for (const stack of [
        history,
        histories[order === "new" ? "discover" : "new"],
      ])
        for (const card of stack.cards
          .slice(-MAX_MAPPING_OPINION_EXCLUSIONS)
          .reverse())
          ids.push(card.id);
      return ids;
    });
  }
  const votesOptions = $derived(
    mappingBallotOptions({
      client,
      conversationSlugId,
      viewerId,
      active: enabled && includeProgress,
      opinionSlugIds,
    }),
  );
  const votes = createQuery(() => votesOptions);
  const voteSnapshot = $derived(
    includeProgress && votes.data === cache.getQueryData(votesOptions.queryKey)
      ? votes.data
      : undefined,
  );
  let wakeVotes: (() => void) | undefined;
  function observeVoteReads() {
    const options = votesOptions;
    if (!options.enabled) return;
    let requestedAt = 0;
    const reads = createLiveRead(async () => {
      const snapshot = votes.isFetching
        ? (await votes.refetch({ cancelRefetch: false })).data
        : votes.data;
      if (destroyed || options !== votesOptions) return;
      if (snapshot && snapshot.startedAt >= requestedAt) return;
      await votes.refetch({ cancelRefetch: false });
    });
    wakeVotes = () => {
      requestedAt = performance.now();
      reads.wake();
    };
    return () => {
      wakeVotes = undefined;
      reads.dispose();
    };
  }
  $effect(observeVoteReads);
  onMount(() => {
    const navigation = performance.getEntriesByType("navigation").at(0);
    if (
      !(navigation instanceof PerformanceNavigationTiming) ||
      navigation.type !== "reload" ||
      navigation.name !== location.href
    )
      return;
    const reader = viewerId;
    const timer = window.setTimeout(() => {
      if (
        !enabled ||
        !viewerId ||
        (reader && reader !== viewerId) ||
        ballot ||
        isClosed
      )
        return;
      if (oneAtATime && voteSnapshot && !votes.isFetching)
        void votes.refetch({ cancelRefetch: false });
      if (
        pages.isEnabled &&
        pages.isSuccess &&
        !pages.isPlaceholderData &&
        !hasNewOpinions
      )
        void pages.refetch({ cancelRefetch: false });
    }, 2000);
    return () => {
      window.clearTimeout(timer);
    };
  });
  let historyUnavailable = $state(false);
  const readable = $derived.by(() => {
    if (!viewerId) return true;
    if (historyUnavailable || voteSnapshot === null) return false;
    if (!includeProgress || !oneAtATime) return true;
    return (
      !!voteSnapshot && (!votes.isError || isTransientReadFailure(votes.error))
    );
  });
  const persisted = $derived(
    new Map(voteSnapshot?.votes.map((vote) => [vote.opinionSlugId, vote])),
  );
  const opinions = $derived.by(() => {
    if (
      (!admitted && !handingOff) ||
      (pages.isError && !isTransientReadFailure(pages.error))
    )
      return new Map<string, OpinionSlot>();
    return opinionList<OpinionSlot>({
      pages: pages.data?.pages ?? [],
      key: (item) =>
        "notice" in item ||
        (item.moderation.status === "unmoderated" &&
          item.opinionSlugId !== unavailableSlug)
          ? item.opinionSlugId
          : undefined,
      target: pages.isPending ? undefined : target.opinion,
    });
  });

  function insertCard(slot: MappingOpinion) {
    const index = history.positions.get(slot.opinionSlugId);
    const card = {
      id: slot.opinionSlugId,
      slot,
      spokenLanguageRevision: translations.spokenLanguageRevision,
    };
    if (index !== undefined) {
      history.position = index;
      history.cards[index] = card;
    } else {
      history.cards.splice(history.position, 0, card);
      indexCards({ stack: history, start: history.position });
    }
  }
  const handingOff = $derived(
    (!oneAtATime && !feedbackView && pages.isPlaceholderData) ||
      (!!guestCard &&
        (!oneAtATime || current?.id === guestCard) &&
        (!admitted || (oneAtATime && includeProgress && votes.isPending))),
  );
  const progress = $derived(
    includeProgress && enabled && readable && !handingOff
      ? mappingProgress({
          snapshot: voteSnapshot,
          savedChoice,
          changes,
        })
      : undefined,
  );
  // A page fetched alongside the lookup can still contain a removed statement.
  const unavailableSlug = $derived(
    target.unavailable || (target.pending && !handingOff)
      ? target.request?.slug
      : undefined,
  );
  const failures = new SvelteMap<string, string>();
  const feedbackSlugs = $derived(
    new Set([
      ...[...changes.values()]
        .filter((change) => change.phase === "unconfirmed")
        .map((change) => change.opinionSlugId),
      ...failures.keys(),
    ]),
  );
  function findReviewTarget(source: typeof order) {
    for (const slug of feedbackSlugs) {
      const position = histories[source].positions.get(slug);
      if (position !== undefined && slug !== current?.id)
        return { source, position };
    }
  }
  const reviewTarget = $derived(
    oneAtATime && current && feedbackSlugs.size
      ? (findReviewTarget(order) ??
          findReviewTarget(order === "discover" ? "new" : "discover"))
      : undefined,
  );
  async function reviewVote() {
    if (!reviewTarget) return;
    const { source, position } = reviewTarget;
    if (source !== filter) target.clear();
    selection = source;
    histories[source].position = position;
    await tick();
    if (active && !destroyed && current)
      document.getElementById(cardId(current.id))?.focus();
  }
  const exclusions = $derived.by(() => {
    const slug = target.request?.slug;
    const ids = history.cards
      .slice(-MAX_MAPPING_OPINION_EXCLUSIONS)
      .map((card) => card.id)
      .filter((id) => id !== slug);
    const limit = MAX_MAPPING_OPINION_EXCLUSIONS - Number(!!slug);
    if (ids.length > limit) ids.shift();
    if (ids.length < limit) {
      for (const id of changes.keys()) {
        if (id !== slug && !history.positions.has(id)) ids.push(id);
        if (ids.length === limit) break;
      }
    }
    if (slug) ids.push(slug);
    return ids;
  });
  const next = createQuery(() =>
    nextMappingOpinionOptions({
      client,
      viewerId,
      conversationSlugId,
      locale,
      order,
      active: enabled && oneAtATime,
      excludedOpinionSlugIds: exclusions,
    }),
  );
  // The unanswered queue also ends when the reader has already voted.
  const emptyMapping = $derived(
    filter === "discover" &&
      !handingOff &&
      !target.request &&
      (oneAtATime
        ? next.isSuccess &&
          next.data.status === "caught_up" &&
          !history.cards.length &&
          readable &&
          (!includeProgress || !viewerId || voteSnapshot?.votedCount === 0) &&
          !changes.size &&
          !failures.size
        : pages.isSuccess && !pages.hasNextPage && !opinions.size),
  );
  let presented: typeof target.request;
  function presentNext() {
    if (!enabled || !oneAtATime || target.pending) return;
    if (unavailableSlug) {
      const index = history.positions.get(unavailableSlug);
      const card = index === undefined ? undefined : history.cards[index];
      if (card && !("notice" in card.slot))
        for (const stack of [histories.discover, histories.new])
          removeCard({ stack, slug: unavailableSlug });
    }
    const opinion = target.opinion;
    if (opinion && target.request !== presented) {
      presented = target.request;
      insertCard(opinion);
      return;
    }
    if (current || next.isError || next.data?.status !== "ready") return;
    const item = next.data.opinion;
    if (exclusions.includes(item.opinionSlugId)) return;
    removeCard({ stack: history, slug: item.opinionSlugId });
    insertCard(item);
  }
  $effect(presentNext);

  // History outlives the next-opinion query. Refresh only the visible turn,
  // without replacing its attribution, counts or in-progress vote.
  function observeCardLanguage() {
    if (!enabled || !oneAtATime || !client || !viewerId || !current) return;
    const card = current;
    const { spokenLanguageRevision } = translations;
    if (card.spokenLanguageRevision === spokenLanguageRevision) return;
    const { slot } = card;
    if ("notice" in slot || slot.moderation.status !== "unmoderated") return;
    const sourceVersion = slot.displayContent.sourceVersion;
    const lifetime = getAbortSignal();
    const reader = viewerId;
    const language = locale;
    const options = linkedOpinionOptions({
      client,
      userId: reader,
      locale: language,
      conversationSlugId,
      opinionSlugId: card.id,
    });
    async function refreshText() {
      let item: MappingOpinion | null;
      try {
        item = await cache.query({ ...options, staleTime: 0 });
      } catch {
        // Leave the last reading intact and try again on the next visit.
        return;
      }
      if (
        lifetime.aborted ||
        reader !== viewerId ||
        language !== locale ||
        spokenLanguageRevision !== translations.spokenLanguageRevision ||
        current !== card ||
        card.slot !== slot ||
        item?.moderation.status !== "unmoderated" ||
        item.displayContent.sourceVersion !== sourceVersion
      )
        return;
      card.slot = { ...slot, displayContent: item.displayContent };
      card.spokenLanguageRevision = spokenLanguageRevision;
    }
    void refreshText();
  }
  $effect(observeCardLanguage);

  let ballot: ReturnType<typeof createMappingBallot> | undefined;
  let revision = 0;
  let destroyed = false;
  let checking = $state<string>();
  let returnTo = $state.raw<{
    viewerId: string | undefined;
    item: MappingOpinion;
    choice: OpinionVoteChoice;
    pageCount: number;
  }>();
  function resetBallot() {
    historyUnavailable = false;
    liveCounts.clear();
    newOpinion = undefined;
    proposal = undefined;
    correctionOpener = undefined;
    pendingAdvance = undefined;
    guestCard = undefined;
    ballot?.stop();
    ballot = undefined;
    changes.clear();
    priorChoices.clear();
    originalVotes.clear();
    failures.clear();
    checking = undefined;
    returnTo = undefined;
  }
  function ownsFocus(node: HTMLElement) {
    return node.contains(document.activeElement) || !!focusedMenuTrigger(node);
  }
  function resetSources() {
    ++revision;
    onboarding = undefined;
    edits.clear();
    liveCounts.clear();
    newOpinion = undefined;
    proposal = undefined;
    correctionOpener = undefined;
    pendingAdvance = undefined;
    presented = undefined;
    target.invalidate();
    guestCard = undefined;
    returnTo = undefined;
    const title = heading();
    if (title?.parentElement && ownsFocus(title.parentElement))
      title.focus({ preventScroll: true });
    histories = { discover: emptyHistory(), new: emptyHistory() };
    void cache.resetQueries({
      queryKey: mappingOpinionQueryPrefix(conversationSlugId),
    });
    void cache.resetQueries({
      queryKey: mappingOpinionPageQueryPrefix(conversationSlugId),
    });
    void cache.invalidateQueries({
      queryKey: ["contribution-submissions", viewerId, conversationSlugId],
    });
  }
  function removeViewerQueries(reader: string) {
    const slug = conversationSlugId;
    cache.removeQueries({
      queryKey: [...mappingOpinionPageQueryPrefix(slug), reader],
    });
    cache.removeQueries({
      queryKey: [...mappingOpinionQueryPrefix(slug), reader],
    });
    cache.removeQueries({ queryKey: ["mapping-votes", slug, reader] });
  }
  // Route changes can invalidate the viewer prop without changing accounts.
  // Removing a still-observed query would detach it from its active reader.
  function observeViewer() {
    const reader = observedViewer;
    observedViewer = viewerId;
    // A sign-in starts with that account's own history. Only the gate can
    // authorize transferring an unsubmitted choice to the new ballot.
    if (reader !== viewerId && (reader || session.userId))
      untrack(() => {
        if (target.request?.kind === "publication") target.clear();
        edits.clear();
        presented = undefined;
        resetBallot();
        histories = { discover: emptyHistory(), new: emptyHistory() };
        if (selection === "my_votes" || selection === "my_statements")
          selection = "discover";
        if (reader) removeViewerQueries(reader);
      });
  }
  onDestroy(() => {
    destroyed = true;
    ballot?.stop();
    if (observedViewer) removeViewerQueries(observedViewer);
  });
  function lifecycle() {
    const closed = isClosed;
    return () => {
      if (closed && !destroyed) {
        resetBallot();
        resetSources();
      }
    };
  }
  $effect(lifecycle);
  type Redaction = SSEEventDataByType["opinion_redacted"]["opinions"][number];
  const edits = new SvelteMap<string, symbol>();
  function replaceSlots({
    ids,
    replace,
    pinned,
  }: {
    ids: Iterable<string>;
    replace: (slot: OpinionSlot) => OpinionSlot;
    pinned?: MappingOpinion;
  }) {
    for (const id of ids) {
      for (const stack of [histories.discover, histories.new]) {
        const index = stack.positions.get(id);
        const card = index === undefined ? undefined : stack.cards[index];
        if (card) card.slot = replace(card.slot);
      }
    }
    replaceOpinionSlots({
      cache,
      conversationSlugId,
      viewerId,
      replace,
      pinned:
        pinned && !oneAtATime
          ? { item: pinned, feedback: !!feedbackView }
          : undefined,
    });
  }
  function changeSources(
    events: readonly (Redaction | { opinionSlugId: string; action: "edit" })[],
  ) {
    const affected = new Map(
      events.map((event) => [event.opinionSlugId, event.action]),
    );
    if (
      includeProgress &&
      events.some(({ action }) => action !== "unlink_author")
    )
      wakeVotes?.();
    const pinned =
      target.opinion && affected.has(target.opinion.opinionSlugId)
        ? target.opinion
        : undefined;
    const heights = new SvelteMap<string, number>();
    for (const [slug, action] of affected) {
      const node = document.getElementById(cardId(slug));
      if (node) heights.set(slug, node.getBoundingClientRect().height);
      if (action === "unlink_author") continue;
      if (onboarding?.request.item.opinionSlugId === slug)
        onboarding = undefined;
      if (node && ownsFocus(node)) node.focus({ preventScroll: true });
      edits.delete(slug);
      liveCounts.delete(slug);
      if (pendingAdvance?.item.opinionSlugId === slug)
        pendingAdvance = undefined;
      if (proposal?.slug === slug) proposal = undefined;
      ballot?.retire(slug);
      originalVotes.delete(slug);
      failures.delete(slug);
      if (guestCard === slug) guestCard = undefined;
      if (checking === slug) checking = undefined;
      if (returnTo?.item.opinionSlugId === slug) returnTo = undefined;
    }
    invalidateOpinionSources({ cache, conversationSlugId, viewerId });
    if (
      next.isFetching ||
      (next.data?.status === "ready" &&
        affected.has(next.data.opinion.opinionSlugId))
    )
      void cache.resetQueries({
        queryKey: mappingOpinionQueryPrefix(conversationSlugId),
      });
    const reload = new SvelteSet<string>();
    replaceSlots({
      ids: affected.keys(),
      pinned,
      replace(slot) {
        const slug = slot.opinionSlugId;
        const action = affected.get(slug);
        if (!action) return slot;
        if (action === "unlink_author") return unlinkOpinionAuthor(slot);
        if ("notice" in slot && slot.notice === "deleted") return slot;
        if (action === "edit") reload.add(slug);
        const notice = action === "edit" ? "loading" : "deleted";
        const height = heights.get(slug) ?? 0;
        if ("notice" in slot)
          return { ...slot, notice, height: slot.height || height };
        return {
          opinionSlugId: slug,
          createdAt: slot.createdAt,
          isEdited: slot.isEdited,
          voting: slot.moderation.status === "unmoderated",
          height,
          authorUnlinked: !slot.username,
          previousSourceVersion: slot.displayContent.sourceVersion,
          notice,
        };
      },
    });
    if (target.request?.slug && affected.has(target.request.slug)) {
      if (pinned && heights.has(target.request.slug)) {
        selection = filter;
        target.clear();
      } else target.invalidate();
    }
    for (const slug of reload) void readEdit(slug);
  }
  async function readEdit(slug: string) {
    const reader = viewerId;
    const language = locale;
    const request = Symbol();
    edits.set(slug, request);
    const options = linkedOpinionOptions({
      client,
      userId: reader,
      locale: language,
      conversationSlugId,
      opinionSlugId: slug,
    });
    let replacement: MappingOpinion | OpinionNotice["notice"];
    try {
      await cache.cancelQueries({ queryKey: options.queryKey });
      if (edits.get(slug) !== request || destroyed) return;
      const item = await cache.query({ ...options, staleTime: 0 });
      replacement =
        item?.moderation.status === "unmoderated" ? item : "unavailable";
    } catch {
      replacement = "failed";
    }
    if (
      destroyed ||
      reader !== viewerId ||
      language !== locale ||
      edits.get(slug) !== request
    )
      return;
    edits.delete(slug);
    replaceSlots({
      ids: [slug],
      replace(slot) {
        if (
          slot.opinionSlugId !== slug ||
          !("notice" in slot) ||
          (slot.notice !== "loading" && slot.notice !== "failed")
        )
          return slot;
        if (typeof replacement === "string")
          return { ...slot, notice: replacement };
        // A replica can still serve the wording the event just retired.
        if (
          replacement.displayContent.sourceVersion ===
          slot.previousSourceVersion
        )
          return { ...slot, notice: "failed" };
        return slot.authorUnlinked
          ? unlinkOpinionAuthor(replacement)
          : replacement;
      },
    });
  }
  function edit(opinionSlugId: string) {
    changeSources([{ opinionSlugId, action: "edit" }]);
  }
  const firstPageStartedAt = $derived(pages.data?.pages[0]?.startedAt ?? 0);
  let newOpinion = $state.raw<{
    filter: ParticipantOpinionFilter;
    receivedAt: number;
  }>();
  const hasNewOpinions: boolean = $derived(
    !isClosed &&
      newOpinion?.filter === filter &&
      newOpinion.receivedAt >= firstPageStartedAt,
  );
  async function showNewOpinions() {
    const notice = newOpinion;
    const opener = document.activeElement;
    const result = await pages.refetch({ cancelRefetch: false });
    await tick();
    if (!enabled || destroyed || notice?.filter !== filter) return;
    const toastId = `new-statements-${conversationSlugId}`;
    if (result.isError) {
      // The sticky action can be many screens away from the inline Retry.
      showErrorToast({
        id: toastId,
        message: m.participant_mapping_opinions_load_error(),
      });
      return;
    }
    dismissToast(toastId);
    if (
      notice !== newOpinion ||
      (document.activeElement !== opener &&
        document.activeElement !== document.body)
    )
      return;
    const first = opinions.keys().next().value;
    const start = first ? document.getElementById(cardId(first)) : heading();
    start?.focus({ preventScroll: true });
    start?.scrollIntoView({ block: "start" });
  }
  type VoteCounts =
    SSEEventDataByType["opinion_vote_counts_updated"]["opinionVoteCounts"][number];
  const liveCounts = new SvelteMap<
    string,
    {
      counts: VoteCounts;
      timestamp: number;
      delivery: number | undefined;
      receivedAt: number;
    }
  >();
  const pageStartBySlot = $derived(
    new Map(
      pages.data?.pages.flatMap(({ items, startedAt }) =>
        items.map((slot): [OpinionSlot, number] => [slot, startedAt]),
      ),
    ),
  );
  function tally(item: MappingOpinion) {
    const latest = liveCounts.get(item.opinionSlugId);
    return latest && latest.receivedAt >= (pageStartBySlot.get(item) ?? 0)
      ? latest.counts
      : item;
  }
  function observeSources() {
    if (!liveRefresh) return;
    const arrivals = createLiveRead(async () => {
      if (!enabled || isClosed) return;
      if (next.isEnabled && next.data?.status === "caught_up")
        await next.refetch({ cancelRefetch: false });
      else if (pages.isEnabled && !opinions.size && filter !== "my_votes")
        await pages.refetch({ cancelRefetch: false });
    });
    function refreshWithdrawal() {
      if (enabled && isClosed && viewerId)
        void cache.invalidateQueries({
          queryKey: ["mapping-withdrawal", conversationSlugId, viewerId],
        });
    }
    const unsubscribe = liveRefresh.subscribe({
      topic: buildRealtimeConversationTopic({ conversationSlugId }),
      conversationSlugId,
      onReconnect: () => {
        wakeVotes?.();
        if (enabled && viewerId && pages.isEnabled && !hasNewOpinions)
          void pages.refetch({ cancelRefetch: false });
        refreshWithdrawal();
      },
      onNewOpinion({ opinionSlugId }) {
        if (!enabled || isClosed) return;
        if (includeProgress) wakeVotes?.();
        if (filter !== "discover" && filter !== "new") return;
        if (oneAtATime || !opinions.size) arrivals.wake();
        else if (!opinions.has(opinionSlugId))
          newOpinion = { filter, receivedAt: performance.now() };
      },
      onVoteCounts({ opinionVoteCounts, timestamp, delivery }) {
        if (!enabled || !pages.isEnabled || handingOff) return;
        for (const counts of opinionVoteCounts) {
          const slug = counts.opinionSlugId;
          const item = opinions.get(slug);
          if (!item || "notice" in item || !selected(item)) continue;
          const previous = liveCounts.get(slug);
          if (
            previous &&
            (delivery !== undefined && previous.delivery !== undefined
              ? delivery <= previous.delivery
              : timestamp < previous.timestamp)
          )
            continue;
          liveCounts.set(slug, {
            counts,
            timestamp,
            delivery,
            receivedAt: performance.now(),
          });
        }
      },
      onAnalysis(event) {
        if (event.changeKind !== "descriptions") refreshWithdrawal();
      },
      onSourceInvalidation: (change) => {
        if (!change) {
          resetSources();
          if (includeProgress) wakeVotes?.();
        } else if ("opinions" in change) changeSources(change.opinions);
        else if (
          displayed(change.opinionSlugId)?.displayContent.sourceVersion !==
          change.sourceVersion
        )
          edit(change.opinionSlugId);
      },
    });
    return () => {
      arrivals.dispose();
      unsubscribe();
    };
  }
  function historyDenied() {
    forgetParticipationStatus({ cache, conversationSlugId });
    resetBallot();
    if (includeProgress) {
      void cache.cancelQueries({ queryKey: votesOptions.queryKey });
      cache.setQueryData(votesOptions.queryKey, null);
    } else historyUnavailable = true;
  }
  function refreshInlineVotes() {
    historyUnavailable = false;
    resetSources();
    refresh();
  }
  function updateLinkedVote({
    slug,
    choice,
    sourceVersion,
  }: {
    slug: string;
    choice: OpinionVoteChoice | undefined;
    sourceVersion?: string;
  }) {
    if (target.request?.slug !== slug || !viewerId) return;
    const { queryKey } = linkedOpinionOptions({
      client,
      userId: viewerId,
      locale,
      conversationSlugId,
      opinionSlugId: slug,
    });
    if (!sourceVersion) void cache.cancelQueries({ queryKey });
    cache.setQueryData<MappingOpinion | null>(queryKey, (item) => {
      if (
        !item ||
        item.viewerVote === choice ||
        (sourceVersion && item.displayContent.sourceVersion !== sourceVersion)
      )
        return;
      return { ...item, viewerVote: choice };
    });
  }
  function withdrawn(selection: MappingWithdrawal | { kind: "comparison" }) {
    if (selection.kind !== "mapping") return;
    const slug = selection.opinionSlugId;
    ballot?.retire(slug);
    originalVotes.delete(slug);
    failures.delete(slug);
    invalidateOpinionSources({ cache, conversationSlugId, viewerId });
    replaceSlots({
      ids: [slug],
      replace: (slot) =>
        slot.opinionSlugId === slug && !("notice" in slot)
          ? { ...slot, viewerVote: undefined }
          : slot,
    });
    updateLinkedVote({ slug, choice: undefined });
    void cache.invalidateQueries({
      queryKey: mappingOpinionPageQueryPrefix(conversationSlugId),
      refetchType: "none",
    });
    refresh();
  }
  function deleteAction(item: MappingOpinion) {
    const { opinionSlugId, opinion, displayContent } = item;
    const { sourceVersion } = displayContent;
    const owner = viewerId;
    if (
      item.isSeed ||
      !item.management?.canDelete ||
      !owner ||
      !session.client ||
      !sourceVersion
    )
      return;
    return (trigger: HTMLElement) => {
      reviewRemoval({
        body: {
          conversationSlugId,
          expectedViewerId: owner,
          sourceVersion,
          target: { kind: "opinion", opinionSlugId },
        },
        content: opinion,
        trigger,
        removed() {
          if (destroyed) return;
          changeSources([{ opinionSlugId, action: "redact" }]);
          refresh();
        },
      });
    };
  }
  function published({
    slug,
    previousSourceVersion,
  }: {
    slug: string;
    previousSourceVersion: string | undefined;
  }) {
    if (previousSourceVersion) {
      selection = filter;
      // The stream can deliver the author's edit before the write reply.
      const shown = displayed(slug);
      if (
        !edits.has(slug) &&
        (!shown || shown.displayContent.sourceVersion === previousSourceVersion)
      )
        edit(slug);
      refresh();
      return;
    }
    selection = filter === "new" ? "new" : "discover";
    target.publish(slug);
    // Keep the list and the current one-at-a-time turn in place while refreshing.
    void cache.invalidateQueries({
      queryKey: mappingOpinionPageQueryPrefix(conversationSlugId),
    });
    void cache.invalidateQueries({
      queryKey: mappingOpinionQueryPrefix(conversationSlugId),
    });
    void cache.invalidateQueries({
      queryKey: ["contribution-submissions", viewerId, conversationSlugId],
    });
    wakeVotes?.();
    refresh();
  }
  function update(slug: string, value: BallotUpdate | undefined) {
    if (
      pendingAdvance?.item.opinionSlugId === slug &&
      guestCard !== slug &&
      value?.phase !== "admitting"
    )
      pendingAdvance = undefined;
    if (!value) {
      changes.delete(slug);
      priorChoices.delete(slug);
      return;
    }
    changes.set(slug, value);
    if (value.phase === "confirmed") {
      // Re-read personal lists at the next visit, without reordering a list
      // while the voter is moving through its controls.
      void cache.invalidateQueries({
        queryKey: mappingOpinionPageQueryPrefix(conversationSlugId),
        refetchType: "none",
      });
    }
  }
  function observeSnapshot() {
    if (!viewerId) return;
    if (!includeProgress) {
      if (admitted && !pages.isPlaceholderData && !pages.isPending)
        guestCard = undefined;
      return;
    }
    const snapshot = voteSnapshot;
    const updated = votes.dataUpdatedAt;
    if (!updated || snapshot === undefined) return;
    untrack(() => {
      const request = pendingAdvance;
      if (request && request.item.opinionSlugId === guestCard) {
        pendingAdvance = undefined;
        if (
          snapshot &&
          session.isGuest &&
          oneAtATime &&
          current?.id === guestCard &&
          !("notice" in current.slot) &&
          current.slot.displayContent.sourceVersion ===
            request.item.displayContent.sourceVersion &&
          request.opener.isConnected &&
          ballotActive() &&
          !voteLocked(guestCard) &&
          selected(request.item) === request.choice
        )
          request.advance?.();
      }
      guestCard = undefined;
      if (snapshot === null) resetBallot();
      else {
        const { startedAt, requested } = snapshot;
        if (requested.size) {
          replaceSlots({
            ids: requested,
            replace(slot) {
              const slug = slot.opinionSlugId;
              if (
                !requested.has(slug) ||
                "notice" in slot ||
                (pageStartBySlot.get(slot) ?? 0) > startedAt
              )
                return slot;
              const vote = persisted.get(slug);
              if (
                vote &&
                vote.sourceVersion !== slot.displayContent.sourceVersion
              )
                return slot;
              const viewerVote = vote?.votingAction;
              return slot.viewerVote === viewerVote
                ? slot
                : { ...slot, viewerVote };
            },
          });
          for (const slug of requested) {
            const choice = persisted.get(slug)?.votingAction;
            if (changes.has(slug)) priorChoices.set(slug, choice);
            if (target.opinion?.opinionSlugId === slug)
              updateLinkedVote({
                slug,
                choice,
                sourceVersion:
                  persisted.get(slug)?.sourceVersion ??
                  target.opinion.displayContent.sourceVersion,
              });
          }
        }
        ballot?.observeHistory({ startedAt, persisted, requested });
      }
    });
  }
  $effect(observeSnapshot);

  function observeListVotes() {
    if (
      includeProgress ||
      !viewerId ||
      !pages.isEnabled ||
      !pages.isSuccess ||
      pages.isPlaceholderData
    )
      return;
    const data = pages.data;
    untrack(() => {
      if (!ballot || !changes.size) return;
      for (const { items, startedAt } of data.pages) {
        const requested = new SvelteSet<string>();
        const saved: typeof persisted = new SvelteMap();
        for (const item of items) {
          if ("notice" in item) continue;
          const { opinionSlugId, viewerVote, displayContent } = item;
          const change = changes.get(opinionSlugId);
          if (
            change?.sourceVersion !== displayContent.sourceVersion ||
            !("recordedAt" in change) ||
            change.recordedAt >= startedAt
          )
            continue;
          updateLinkedVote({
            slug: opinionSlugId,
            choice: viewerVote,
            sourceVersion: change.sourceVersion,
          });
          requested.add(opinionSlugId);
          if (viewerVote)
            saved.set(opinionSlugId, {
              opinionSlugId,
              sourceVersion: change.sourceVersion,
              votingAction: viewerVote,
            });
        }
        if (requested.size)
          ballot.observeHistory({ startedAt, requested, persisted: saved });
      }
    });
  }
  $effect(observeListVotes);

  function cardId(slug: string) {
    return `${headingId}-ballot-${slug}`;
  }
  function heading() {
    return active && !destroyed ? document.getElementById(headingId) : null;
  }
  function displayed(slug: string) {
    const slot = oneAtATime
      ? current?.slot
      : feedbackView
        ? personalList?.opinion(slug)
        : opinions.get(slug);
    return slot && !("notice" in slot) && slot.opinionSlugId === slug
      ? slot
      : undefined;
  }
  function restoreFocus() {
    const pending = returnTo;
    if (!pending || !enabled) return;
    if (pending.viewerId !== viewerId || isClosed) {
      returnTo = undefined;
      return;
    }
    const slug = pending.item.opinionSlugId;
    const offered = displayed(slug);
    if (
      !oneAtATime &&
      !offered &&
      !pages.isError &&
      pages.hasNextPage &&
      (pages.data?.pages.length ?? 0) < pending.pageCount
    ) {
      if (!pages.isFetching) void pages.fetchNextPage({ cancelRefetch: false });
      return;
    }
    if (
      !readable ||
      (!offered && (oneAtATime ? next.isPending : pages.isPending))
    )
      return;
    if (
      offered?.opinionSlugId === slug &&
      offered.displayContent.sourceVersion ===
        pending.item.displayContent.sourceVersion &&
      (document.activeElement === document.body ||
        document.activeElement === heading())
    ) {
      document
        .getElementById(cardId(slug))
        ?.querySelector<HTMLElement>(`[data-value="${pending.choice}"]`)
        ?.focus();
    }
    returnTo = undefined;
  }
  $effect(restoreFocus);

  function savedChoice(slug: string) {
    if (voteSnapshot?.requested.has(slug))
      return persisted.get(slug)?.votingAction;
    return priorChoices.has(slug)
      ? priorChoices.get(slug)
      : displayed(slug)?.viewerVote;
  }
  function savedVote(item: MappingOpinion) {
    if (!viewerId || handingOff) return undefined;
    const slug = item.opinionSlugId;
    if (
      !voteSnapshot?.requested.has(slug) ||
      (pageStartBySlot.get(item) ?? 0) > voteSnapshot.startedAt
    )
      return item.viewerVote;
    const vote = persisted.get(slug);
    return vote?.sourceVersion === item.displayContent.sourceVersion
      ? vote.votingAction
      : undefined;
  }
  function selected(item: MappingOpinion) {
    if (!readable && !handingOff) return undefined;
    const local = changes.get(item.opinionSlugId);
    return local?.sourceVersion === item.displayContent.sourceVersion
      ? local.choice
      : savedVote(item);
  }
  function voteLocked(slug: string) {
    const change = changes.get(slug);
    return (
      checkingVote !== undefined ||
      onboarding?.request.item.opinionSlugId === slug ||
      handingOff ||
      !readable ||
      !admitted ||
      (change?.phase === "unconfirmed" && change.choice !== undefined) ||
      (!viewerId && (guestCard !== undefined || changes.size > 0))
    );
  }
  // The first guest read replaces the public card with a new object, often
  // with the same published counts. Only adjust that unchanged count frame.
  const originalVotes = new SvelteMap<
    string,
    {
      sourceVersion: string;
      agree: number;
      disagree: number;
      pass: number;
      choice: OpinionVoteChoice | undefined;
    }
  >();
  function baseline(item: MappingOpinion) {
    const original = originalVotes.get(item.opinionSlugId);
    const counts = tally(item);
    if (
      original?.sourceVersion === item.displayContent.sourceVersion &&
      original.agree === counts.numAgrees &&
      original.disagree === counts.numDisagrees &&
      original.pass === counts.numPasses
    )
      return original;
  }
  const choiceLabels = $derived({
    agree: m.authoring_agree(),
    disagree: m.authoring_disagree(),
    pass: m.authoring_unsure(),
  });
  interface VoteSelection {
    item: MappingOpinion;
    choice: OpinionVoteChoice;
    advance?: (ready?: boolean) => void;
  }
  interface VoteRequest extends VoteSelection {
    opener: HTMLElement;
    admission?: Extract<ParticipationResult, { kind: "ready" }>;
  }
  let pendingAdvance: VoteRequest | undefined;
  let correctionOpener: HTMLElement | undefined;
  let mountedAdvance: VoteSelection["advance"];
  const checkingVote = $derived(
    onboarding?.checking ? onboarding.request.item.opinionSlugId : undefined,
  );
  beforeNavigate(({ from, to }) => {
    if (from?.url.href !== to?.url.href) {
      ++revision;
      onboarding = undefined;
      proposal = undefined;
      correctionOpener = undefined;
    }
  });
  let proposal = $state.raw<{
    slug: string;
    currentRequest: () => VoteRequest | undefined;
  }>();
  let confirmationTitle = $state("");
  let confirmationTrigger: HTMLElement | undefined;
  $effect.pre(observeViewer);

  function choose({
    item,
    choice,
    advance,
    isAdvancing,
  }: VoteSelection & { isAdvancing?: () => boolean }) {
    const slug = item.opinionSlugId;
    const card = document.getElementById(cardId(slug));
    if (
      !card ||
      proposal ||
      !active ||
      voteLocked(slug) ||
      !session.client ||
      item.moderation.status !== "unmoderated"
    )
      return;
    const before = selected(item);
    const clearing = before === choice;
    if (isClosed) {
      if (clearing && withdrawal?.canWithdraw())
        withdrawal.request({ kind: "mapping", opinionSlugId: slug });
      return;
    }
    if (!entry || (!clearing && !access.canVote)) return;
    const opener =
      card.querySelector<HTMLElement>(`[data-value="${choice}"]`) ?? card;
    const correcting =
      isAdvancing &&
      card.contains(correctionOpener ?? null) &&
      (isAdvancing() || card.contains(pendingAdvance?.opener ?? null));
    advance?.(false);
    if (!before || correcting) {
      cast({ item, choice, advance, opener });
      return;
    }
    const activity = conversationSlugId;
    const reader = viewerId;
    const tab = filter;
    const sourceVersion = item.displayContent.sourceVersion;
    confirmationTrigger = opener;
    confirmationTitle = clearing
      ? m.participant_mapping_withdraw_title()
      : m.participant_mapping_change_title({ choice: choiceLabels[choice] });
    proposal = {
      slug,
      currentRequest() {
        const offered = displayed(slug);
        if (
          ballotActive() &&
          (clearing || access.canVote) &&
          !voteLocked(slug) &&
          conversationSlugId === activity &&
          viewerId === reader &&
          filter === tab &&
          opener.isConnected &&
          offered?.opinionSlugId === slug &&
          offered.displayContent.sourceVersion === sourceVersion &&
          offered.moderation.status === "unmoderated" &&
          selected(offered) === before
        )
          return { item: offered, choice, advance, opener };
      },
    };
  }
  function dismissStaleProposal() {
    if (proposal && !proposal.currentRequest()) proposal = undefined;
  }
  $effect(dismissStaleProposal);
  function confirmVote() {
    const request = proposal?.currentRequest();
    proposal = undefined;
    correctionOpener = undefined;
    if (request) cast(request);
  }
  function restoreVoteFocus(event: Event) {
    event.preventDefault();
    const trigger = confirmationTrigger;
    confirmationTrigger = undefined;
    if (!active || destroyed) return;
    if (trigger?.isConnected && !trigger.matches(":disabled"))
      trigger.focus({ preventScroll: true });
    else heading()?.focus({ preventScroll: true });
  }
  async function transferVote({
    request,
    admission,
  }: {
    request: VoteRequest;
    admission: Extract<ParticipationResult, { kind: "ready" }>;
  }) {
    const slug = request.item.opinionSlugId;
    const version = request.item.displayContent.sourceVersion;
    const scope = votesOptions;
    const currentVisit = () =>
      onboarding?.request === request &&
      scope === votesOptions &&
      admission.viewerId === viewerId &&
      ballotActive() &&
      (!includeProgress || (votes.isSuccess && !!voteSnapshot)) &&
      (oneAtATime || (pages.isSuccess && !pages.isPlaceholderData)) &&
      !changes.has(slug);
    function unavailable() {
      showErrorToast({
        id: cardId(slug),
        message: m.participant_statement_unavailable(),
      });
    }
    await Promise.all([
      includeProgress &&
        (votes.isPending || votes.isFetching) &&
        votes.refetch({ cancelRefetch: false }),
      (target.pending || target.query.isFetching) &&
        target.query.refetch({ cancelRefetch: false }),
      oneAtATime
        ? !current && next.isPending && next.refetch({ cancelRefetch: false })
        : (pages.isPending || pages.isPlaceholderData || pages.isFetching) &&
          pages.refetch({ cancelRefetch: false }),
    ]);
    await tick();
    if (!currentVisit()) return;
    if (
      !displayed(slug) ||
      (oneAtATime &&
        !voteSnapshot?.requested.has(slug) &&
        target.opinion?.opinionSlugId !== slug)
    ) {
      const options = linkedOpinionOptions({
        client,
        userId: admission.viewerId,
        locale,
        conversationSlugId,
        opinionSlugId: slug,
      });
      let item: MappingOpinion | null;
      try {
        item = await cache.query({ ...options, staleTime: 0 });
      } catch {
        if (currentVisit())
          showErrorToast({
            id: cardId(slug),
            message: m.participant_statement_load_error(),
          });
        return;
      }
      if (!currentVisit()) return;
      if (
        item?.moderation.status !== "unmoderated" ||
        item.displayContent.sourceVersion !== version
      ) {
        unavailable();
        return;
      }
      if (oneAtATime) {
        insertCard(item);
      } else {
        replaceSlots({ ids: [], pinned: item, replace: (slot) => slot });
      }
      await tick();
    }
    const item = displayed(slug);
    const opener = document
      .getElementById(cardId(slug))
      ?.querySelector<HTMLElement>(`[data-value="${request.choice}"]`);
    if (!currentVisit()) return;
    if (
      !opener ||
      item?.moderation.status !== "unmoderated" ||
      item.displayContent.sourceVersion !== version
    ) {
      unavailable();
      return;
    }
    const saved = persisted.get(slug);
    if (saved && saved.sourceVersion !== version) {
      unavailable();
      return;
    }
    const previous = item.viewerVote ?? saved?.votingAction;
    if (previous) {
      returnTo = { viewerId, item, choice: previous, pageCount: 0 };
      return;
    }
    cast({
      item,
      choice: request.choice,
      opener,
      advance: mountedAdvance,
      admission,
    });
    returnTo = { viewerId, item, choice: request.choice, pageCount: 0 };
  }
  function cast(request: VoteRequest) {
    const { item, choice, advance, opener } = request;
    const signed = session.client;
    const participation = entry;
    if (!signed || !participation) return;
    const slug = item.opinionSlugId;
    const before = selected(item);
    const clearing = before === choice;
    if (!clearing && !access.canVote) return;
    const reader = viewerId;
    const source = revision;
    const pageCount = pages.data?.pages.length ?? 0;
    const sourceVersion = item.displayContent.sourceVersion;
    const visible = () =>
      ballotActive() &&
      source === revision &&
      displayed(slug)?.opinionSlugId === slug &&
      displayed(slug)?.displayContent.sourceVersion === sourceVersion;
    const canAdmit = () =>
      reader === viewerId && (clearing || access.canVote) && visible();
    failures.delete(slug);
    onboarding = undefined;
    returnTo = undefined;
    if (advance) {
      pendingAdvance = request;
      if (!before) correctionOpener = opener;
    }
    ballot ??= createMappingBallot({
      client: signed,
      conversationSlugId,
      locale,
      update,
      onDenied: historyDenied,
      reportError: session.reportSessionError,
    });
    if (!oneAtATime && !baseline(item)) {
      const counts = tally(item);
      originalVotes.set(slug, {
        sourceVersion,
        agree: counts.numAgrees,
        disagree: counts.numDisagrees,
        pass: counts.numPasses,
        choice: before,
      });
    }
    if (includeProgress) {
      const previous = changes.get(slug);
      if (!previous) priorChoices.set(slug, savedVote(item));
      else if (
        previous.phase === "confirmed" &&
        voteSnapshot &&
        previous.recordedAt <= voteSnapshot.startedAt &&
        !voteSnapshot.requested.has(slug)
      )
        priorChoices.set(slug, previous.choice);
    }
    ballot.choose({
      opinionSlugId: slug,
      sourceVersion,
      choice: clearing ? undefined : choice,
      optimistic:
        !!request.admission ||
        hasRecentAdmission({
          cache,
          client: signed,
          conversationSlugId,
          viewerId: reader,
          locale,
        }),
      async admit({ onpresent, previous }) {
        if (!canAdmit()) return false;
        if (clearing) {
          if (!reader || (!savedVote(item) && !previous?.choice)) return false;
          const identity = await readSessionForLogin({
            client: signed,
            queryClient: cache,
          });
          return (
            (identity.kind === "guest" || identity.kind === "signed-in") &&
            identity.userId === reader &&
            canAdmit()
          );
        }
        if (!request.admission) onboarding = { request, checking: true };
        try {
          const admission =
            request.admission ??
            (await participation.requestParticipation({
              action: "vote",
              allowRecentStatus: true,
              opener,
              focusFallback: heading,
              onpresent() {
                if (onboarding?.request === request && onpresent())
                  onboarding = { request, checking: false };
              },
            }));
          if (
            source !== revision ||
            (!request.admission && onboarding?.request !== request)
          )
            return false;
          if (admission.kind !== "ready") {
            if (
              active &&
              !destroyed &&
              (viewerId === reader ||
                (admission.kind === "returned" &&
                  admission.viewerId === viewerId))
            )
              returnTo = { viewerId, item, choice, pageCount };
            return false;
          }
          if (admission.viewerId !== viewerId) return false;
          if (
            request.admission &&
            (persisted.has(slug) || displayed(slug)?.viewerVote)
          )
            return false;
          if (admission.onboarded && !request.admission) {
            const resumed = { request, checking: true };
            onboarding = resumed;
            if (
              includeProgress &&
              reader &&
              reader === viewerId &&
              votes.isFetching
            ) {
              const history = await votes.refetch({ cancelRefetch: false });
              if (!history.data || history.isError || reader !== viewerId)
                return false;
            }
            if (
              onboarding !== resumed ||
              source !== revision ||
              !enabled ||
              isClosed ||
              destroyed
            )
              return false;
            if (reader !== viewerId) {
              if (viewerId && !before)
                await transferVote({ request, admission });
              return false;
            }
            const offered = displayed(slug);
            if (!offered || selected(offered) !== before) return false;
            if (advance) pendingAdvance = request;
          }
        } finally {
          if (onboarding?.request === request) onboarding = undefined;
        }
        if (!canAdmit()) return false;
        if (!reader) guestCard = slug;
        else if (pendingAdvance === request && opener.isConnected)
          advance?.(!clearing);
        return true;
      },
      async identify() {
        if (reader) return reader === viewerId;
        if (viewerId || destroyed) return false;
        const result = await refreshActiveSession({
          client: signed,
          queryClient: cache,
        });
        await tick();
        if (result.kind !== "guest" || result.userId !== viewerId || !isAlive())
          return false;
        if (!oneAtATime && source === revision && pageCount && active)
          returnTo = { viewerId, item, choice, pageCount };
        return true;
      },
      reject({ denial, error, superseded }) {
        if (reader !== viewerId || destroyed) return;
        forgetParticipationStatus({ cache, conversationSlugId });
        if (!reader) guestCard = undefined;
        if (access.reportRestriction(error)) {
          if (visible()) advance?.(false);
          return;
        }
        // A queued correction needs fresh admission but owns its own feedback.
        if (superseded) return;
        const changed = denial?.reason === "statement_changed";
        failures.set(
          slug,
          changed
            ? m.participant_statement_unavailable()
            : m.participant_mapping_vote_failed(),
        );
        if (visible()) {
          advance?.(false);
          if (changed) edit(slug);
          else if (
            denial?.participationStatus.status === "blocked" &&
            opener === document.activeElement
          )
            participation.showParticipationRejection({
              status: denial.participationStatus,
              opener,
            });
        }
        if (denial && !changed) refresh();
      },
    });
  }
  async function check(slug: string) {
    if (checking || !ballot || !session.client) return;
    checking = slug;
    try {
      if (!viewerId)
        await refreshActiveSession({
          client: session.client,
          queryClient: cache,
        });
      if (viewerId) await ballot.check(slug);
      await tick();
      if (
        !destroyed &&
        document.activeElement === document.body &&
        changes.get(slug)?.phase === "confirmed"
      ) {
        const card = document.getElementById(cardId(slug));
        (
          card?.querySelector<HTMLElement>('[aria-checked="true"]') ??
          card ??
          heading()
        )?.focus({ preventScroll: true });
      }
    } catch (error) {
      session.reportSessionError(error);
    } finally {
      checking = undefined;
    }
  }
  async function readMore(opener: HTMLButtonElement) {
    if (pages.isFetching) return;
    const before = opinions;
    const reader = viewerId;
    const initial = filter;
    const result = await pages.fetchNextPage({ cancelRefetch: false });
    await tick();
    if (
      destroyed ||
      !active ||
      reader !== viewerId ||
      filter !== initial ||
      result.isError ||
      (document.activeElement !== opener &&
        document.activeElement !== document.body)
    )
      return;
    const first = [...opinions.keys()].find((slug) => !before.has(slug));
    if (first) document.getElementById(cardId(first))?.focus();
    else if (!opener.isConnected) heading()?.focus();
  }
  function identity(item: OpinionSlot): StatementIdentity {
    if ("notice" in item || !item.username)
      return { kind: "deleted-account", createdAt: Date.parse(item.createdAt) };
    if (item.isSeed) return { kind: "seed" };
    return {
      kind: "submitted",
      participant: { username: item.username },
      createdAt: Date.parse(item.createdAt),
    };
  }
  function breakdown({
    item,
    choice,
  }: {
    item: MappingOpinion;
    choice: OpinionVoteChoice | undefined;
  }) {
    if (
      !choice ||
      oneAtATime ||
      item.voteCountsVisible === false ||
      (!admitted && !handingOff)
    )
      return;
    const latest = tally(item);
    const counts = {
      agree: latest.numAgrees,
      disagree: latest.numDisagrees,
      pass: latest.numPasses,
    };
    const empty = !counts.agree && !counts.disagree && !counts.pass;
    if (empty && !item.voteCountsVisible) return;
    const original = baseline(item);
    if (original && original.choice !== choice) {
      if (original.choice && counts[original.choice]) counts[original.choice]--;
      counts[choice]++;
    }
    if (counts[choice] === 0) counts[choice] = 1;
    const total = counts.agree + counts.disagree + counts.pass;
    const choices: OpinionVoteChoice[] = ["disagree", "pass", "agree"];
    const rows = choices.map((key) => ({
      choice: key,
      label: choiceLabels[key],
      count: counts[key],
      percentage: Math.floor((100 * counts[key]) / total),
    }));
    const extra = 100 - rows.reduce((sum, row) => sum + row.percentage, 0);
    for (const row of [...rows]
      .sort((a, b) => ((100 * b.count) % total) - ((100 * a.count) % total))
      .slice(0, extra))
      row.percentage++;
    return rows;
  }
</script>

{#snippet feedback(slug: string)}
  {#if checkingVote === slug}
    {#if !oneAtATime}
      <LoadingStatus
        label={m.participant_mapping_votes_checking()}
        delayMs={200}
      />
    {/if}
  {:else if changes.get(slug)?.phase === "unconfirmed"}
    <div class="grid justify-items-start gap-2">
      <p role="status">{m.settings_change_unconfirmed()}</p>
      <Button
        variant="neutral"
        size="control"
        loading={checking === slug}
        aria-disabled={!!checking}
        onclick={() => void check(slug)}
        >{m.project_create_check_again()}</Button
      >
    </div>
  {/if}
  {#if failures.has(slug)}
    <p role="status">{failures.get(slug)}</p>
  {/if}
{/snippet}

{#snippet statement(
  slot: OpinionSlot,
  advance?: (ready?: boolean) => void,
  isAdvancing?: () => boolean,
)}
  {@const slug = slot.opinionSlugId}
  {@const contentId = `${cardId(slug)}-statement`}
  {@const highlighted =
    !("notice" in slot) && slug === target.opinion?.opinionSlugId}
  <div
    id={cardId(slug)}
    tabindex="-1"
    aria-labelledby={highlighted ? contentId : undefined}
    data-linked-opinion={highlighted ? "" : undefined}
    {@attach highlighted && target.reveal}
    class="
      grid min-w-0 gap-2
      data-linked-opinion:focus:outline-hidden
    "
  >
    {#if "notice" in slot}
      {@const deleted = slot.notice === "deleted"}
      <div
        class={[
          "grid min-h-(--slot-height)",
          !deleted &&
            `
              content-center justify-items-start gap-2 rounded-xl border
              border-sky-lighter bg-sky-white p-4 text-ink-light
            `,
        ]}
        style:--slot-height={`${slot.height}px`}
        role={deleted ? undefined : "status"}
      >
        {#if deleted}
          <StatementCard
            identity={identity(slot)}
            edited={slot.isEdited}
            compactBallot={slot.voting}
          >
            <p
              id={contentId}
              role="status"
              class={[
                "wrap-anywhere text-ink-light italic",
                slot.voting
                  ? `
                    mb-4 text-statement-vote
                    compact-ballot:mb-2 compact-ballot:text-base/snug
                  `
                  : "text-statement",
              ]}>{m.statement_deleted()}</p
            >
            {#if slot.voting}
              <OpinionVoteControls
                label={m.authoring_statement()}
                labelledby={contentId}
                selected={undefined}
                onvote={undefined}
                disabled
              />
            {/if}
          </StatementCard>
        {:else if slot.notice === "loading"}
          <span>{m.polis_analysis_edited()}</span>
        {:else if slot.notice === "failed"}
          <p>{m.participant_statement_load_error()}</p>
          <Button
            variant="neutral"
            size="control"
            onclick={() => {
              edit(slug);
            }}>{m.auth_retry()}</Button
          >
        {:else}
          <p>{m.participant_statement_unavailable()}</p>
        {/if}
      </div>
    {:else}
      {@const item = slot}
      {@const voting = item.moderation.status === "unmoderated"}
      {@const editable =
        voting &&
        allowStatements &&
        !item.isSeed &&
        item.management?.editing.allowed}
      {@const pause = () => {
        if (!advance) return;
        pendingAdvance = undefined;
        advance(false);
      }}
      <OpinionReading {item} {conversationSlugId} {locale} {enabled}>
        {#snippet children(html: string, control: Snippet)}
          {@const capture = () => {
            mountedAdvance = advance;
            return () => {
              if (mountedAdvance === advance) mountedAdvance = undefined;
            };
          }}
          <StatementCard
            {highlighted}
            identity={identity(item)}
            edited={item.isEdited}
            compactBallot={voting}
          >
            {#snippet actions()}
              <div
                role="presentation"
                onfocusin={pause}
                onpointerdowncapture={pause}
                onkeydowncapture={pause}
              >
                <AbuseMenu
                  {publicSlug}
                  target={{
                    kind: "opinion",
                    conversationSlugId,
                    opinionSlugId: slug,
                    sourceVersion: item.displayContent.sourceVersion,
                  }}
                  displayedText={html}
                  edit={editable
                    ? {
                        disabled: isClosed || !access.canContribute,
                        open: (trigger: HTMLElement) =>
                          void composer?.begin(trigger, item),
                      }
                    : undefined}
                  ondelete={deleteAction(item)}
                />
              </div>
            {/snippet}
            <div
              role="presentation"
              {@attach advance && capture}
              onfocusin={pause}
              onpointerdown={pause}
              class="
                mb-2
                empty:hidden
                [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:rounded-lg
                [&_button]:bg-primary-lightest [&_button]:px-3
                [&_button:not([aria-disabled=true])]:text-primary-dark
              "
            >
              {@render control()}
            </div>
            <OpinionCardBody {html} {contentId} {voting} />
            {#if item.moderation.status === "unmoderated"}
              {@const vote = selected(item)}
              <OpinionVoteControls
                label={m.authoring_statement()}
                labelledby={contentId}
                activation={isClosed || !access.canVote ? "withdraw" : "toggle"}
                selected={vote}
                voteBreakdown={breakdown({ item, choice: vote })}
                opinionSlugId={slug}
                onvote={(choice: OpinionVoteChoice) => {
                  choose({ item, choice, advance, isAdvancing });
                }}
                disabled={isClosed
                  ? !vote || !withdrawal?.canWithdraw()
                  : !session.client ||
                    !entry ||
                    (!access.canVote && !vote) ||
                    (!readable && !handingOff)}
                locked={voteLocked(slug)}
              />
            {:else}
              <p class="text-sm text-ink-light"
                >{m.moderation_moderated()} · {moderationReasons[
                  item.moderation.reason
                ]()}</p
              >
              {#if item.moderation.explanation}<p dir="auto"
                  >{item.moderation.explanation}</p
                >{/if}
            {/if}
          </StatementCard>
        {/snippet}
      </OpinionReading>
      {@render feedback(slug)}
    {/if}
  </div>
{/snippet}

<section
  {@attach observeSources}
  hidden={!active}
  style:--analysis-sticky-top={`${tabBarHeight}px`}
  class="min-w-0"
  aria-labelledby={headingId}
>
  <h2 id={headingId} data-statement-return tabindex="-1" class="sr-only">
    {oneAtATime
      ? m.authoring_statement()
      : m.participant_mapping_opinions_heading()}
  </h2>
  <ParticipantStatementLayout
    dir={getTextDirection()}
    {tabBarHeight}
    feedback={{
      conversationSlugId,
      viewerId,
      client,
      checkEmptyFilters:
        enabled &&
        emptyMapping &&
        filters.length > 1 &&
        readable &&
        !voteSnapshot?.votedCount,
    }}
    bind:filterOpen
    updates={pages.isEnabled && hasNewOpinions
      ? { busy: pages.isFetching, show: showNewOpinions }
      : undefined}
    controls={{
      items: filters,
      value: filter,
      onfilter: (value: ParticipantStatementFilter) => {
        if (value !== "voting" && value !== filter) {
          onboarding = undefined;
          target.clear();
          liveCounts.clear();
          newOpinion = undefined;
          selection = value;
        }
      },
      add: active && !emptyMapping ? add : undefined,
    }}
  >
    {#snippet panels()}
      <div class="grid min-w-0 gap-3">
        {#if session.identityStatus === "unavailable" && !handingOff}
          <p role="status">{m.auth_session_error()}</p>
        {:else if !admitted && !handingOff}
          <ActivitySkeleton view={oneAtATime ? "single" : "statements"} />
        {:else}
          {#if checkingVote && (oneAtATime || !displayed(checkingVote))}
            <LoadingStatus
              label={m.participant_mapping_votes_checking()}
              delayMs={200}
            />
          {/if}
          {#if viewerId && (historyUnavailable || (includeProgress && (votes.isError || voteSnapshot === null)))}
            <div class="grid justify-items-start gap-2">
              <p role="status">{m.participant_mapping_votes_load_error()}</p>
              <Button
                variant="neutral"
                size="control"
                loading={includeProgress && votes.isFetching}
                onclick={() => {
                  if (historyUnavailable) refreshInlineVotes();
                  else void votes.refetch({ cancelRefetch: false });
                }}>{m.auth_retry()}</Button
              >
            </div>
          {/if}
          {#if isClosed && viewerId && session.client}
            {#key viewerId}
              <ClosedVoteWithdrawal
                bind:this={withdrawal}
                method="mapping"
                {enabled}
                {activityTitle}
                client={session.client}
                {viewerId}
                {conversationSlugId}
                refresh={refreshInlineVotes}
                ondenied={historyDenied}
                onwithdrawn={withdrawn}
              />
            {/key}
          {/if}
          {#if showReadRetry(target.query)}
            <ReadRetry
              message={m.participant_statement_load_error()}
              loading={target.query.isFetching}
              retry={() => void target.query.refetch()}
            />
          {:else if target.unavailable}
            <p role="status" tabindex="-1" {@attach target.reveal}>
              {m.participant_statement_unavailable()}
            </p>
          {/if}
          {#if target.waitingToReveal && !handingOff && (oneAtATime || target.request?.kind === "link")}
            <ActivitySkeleton view="single" />
          {:else if feedbackView}
            <ParticipantFeedback
              bind:this={personalList}
              view={feedbackView}
              {client}
              {conversationSlugId}
              {viewerId}
              {entry}
              {locale}
              {active}
              closed={isClosed}
              {allowStatements}
              {statement}
              targetOpinion={target.opinion}
              {unavailableSlug}
            />
          {:else if emptyMapping && oneAtATime}
            <MappingEmptyState {add} />
          {:else if oneAtATime}
            {#if reviewTarget}
              <div
                class="
                  flex flex-wrap items-center justify-between gap-2 rounded-xl
                  border border-yellow-lighter bg-yellow-lightest p-3 text-sm
                  text-yellow-darkest
                "
              >
                <p role="status">{m.mapping_vote_needs_review()}</p>
                <Button
                  variant="neutral"
                  size="control"
                  onclick={() => void reviewVote()}
                  >{m.mapping_review_vote()}</Button
                >
              </div>
            {/if}
            {#key order}
              <OneAtATime
                statements={history.cards}
                mappingProgress={progress}
                bind:requestedPosition={
                  () => history.position,
                  (position: number) => {
                    onboarding = undefined;
                    correctionOpener = undefined;
                    history.position = position;
                  }
                }
                paused={!active ||
                  (!!current && "notice" in current.slot) ||
                  isClosed ||
                  !!proposal ||
                  filterOpen ||
                  composer?.isOpen()}
              >
                {#snippet card(
                  item: Card,
                  advance: (ready?: boolean) => void,
                  isAdvancing: () => boolean,
                )}
                  {@render statement(item.slot, advance, isAdvancing)}
                {/snippet}
                {#snippet liveEnd()}
                  {#if next.isError}
                    <p>{m.participant_statement_load_error()}</p>
                    <Button
                      variant="neutral"
                      size="control"
                      loading={next.isFetching}
                      onclick={() => void next.refetch()}
                      >{m.auth_retry()}</Button
                    >
                  {:else if next.isPending || next.data.status === "ready" || (!history.cards.length && includeProgress && votes.isPending)}
                    <ActivitySkeleton view="single" />
                  {:else if history.cards.length || voteSnapshot?.votedCount}
                    <EmptyState
                      variant="completion"
                      title={m.mapping_preview_complete()}
                      description={m.mapping_preview_thanks()}
                    />
                  {:else}
                    <p>{m.participant_voting_no_statements()}</p>
                  {/if}
                  {#if !next.isPending}
                    {#each feedbackSlugs as slug (slug)}
                      {@render feedback(slug)}
                    {/each}
                  {/if}
                {/snippet}
              </OneAtATime>
            {/key}
          {:else}
            {#if showReadRetry(pages) && !pages.isFetchNextPageError}
              <ReadRetry
                message={m.participant_mapping_opinions_load_error()}
                loading={pages.isFetching}
                retry={() => void pages.refetch({ cancelRefetch: false })}
              />
            {/if}
            {#if opinions.size}
              <ul
                class="
                  grid min-w-0 gap-4
                  md:gap-6
                  compact-ballot:gap-2
                "
              >
                {#each opinions as [slug, item] (slug)}
                  <li>{@render statement(item)}</li>
                {/each}
              </ul>
            {/if}
            {#if pages.isFetchNextPageError || (pages.hasNextPage && !pages.isError)}
              <div class="grid justify-items-start gap-2">
                {#if pages.isError}<p role="status"
                    >{m.participant_mapping_opinions_load_error()}</p
                  >{/if}
                <Button
                  variant="neutral"
                  size="control"
                  loading={pages.isFetchingNextPage ||
                    (pages.isError && pages.isFetching)}
                  onclick={(
                    event: MouseEvent & { currentTarget: HTMLButtonElement },
                  ) => void readMore(event.currentTarget)}
                >
                  {pages.isError
                    ? m.auth_retry()
                    : m.polis_analysis_load_more()}
                </Button>
              </div>
            {:else if pages.isPending && !showReadRetry(pages)}
              <ActivitySkeleton view="statements" />
            {:else if emptyMapping}
              <MappingEmptyState {add} />
            {:else if !pages.isError && !opinions.size && !target.request}
              <p role="status"
                >{filter === "my_votes"
                  ? m.polis_filter_empty_my_votes()
                  : m.participant_voting_no_statements()}</p
              >
            {/if}
            {#each feedbackSlugs as slug (slug)}
              {#if !opinions.has(slug)}{@render feedback(slug)}{/if}
            {/each}
          {/if}
        {/if}
      </div>
    {/snippet}
  </ParticipantStatementLayout>
</section>
<VoteConfirmation
  open={proposal !== undefined}
  title={confirmationTitle}
  oncancel={() => (proposal = undefined)}
  onconfirm={confirmVote}
  onclosefocus={restoreVoteFocus}
/>
<LiveMappingComposer
  {approvalRequired}
  bind:this={composer}
  {conversationSlugId}
  {viewerId}
  {locale}
  {entry}
  closed={isClosed}
  enabled={enabled && allowStatements}
  onpublished={published}
  {refresh}
/>
