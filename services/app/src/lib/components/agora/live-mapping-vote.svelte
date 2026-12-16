<script lang="ts">
  import {
    createInfiniteQuery,
    createQuery,
    type InfiniteData,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, onMount, type Snippet, tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { refreshActiveSession } from "#lib/api/active-session.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import type {
    PostApiV1ConversationParticipantFeedbackResponse,
    PostApiV1OpinionFetchPageResponse,
  } from "#lib/api/generated/types.gen.js";
  import {
    type BallotUpdate,
    createMappingBallot,
  } from "#lib/api/mapping-ballot.js";
  import {
    type MappingOpinion,
    mappingOpinionPageOptions,
    mappingOpinionPageQueryPrefix,
    mappingOpinionQueryPrefix,
    mappingVotesOptions,
    MAX_MAPPING_OPINION_EXCLUSIONS,
    nextMappingOpinionOptions,
  } from "#lib/api/mapping-vote.js";
  import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import OneAtATime from "$ui/agora/one-at-a-time.svelte";
  import OpinionCardBody from "$ui/agora/opinion-card-body.svelte";
  import OpinionVoteBar from "$ui/agora/opinion-vote-bar.svelte";
  import OpinionVoteControls from "$ui/agora/opinion-vote-controls.svelte";
  import StatementCard from "$ui/agora/statement-card.svelte";
  import type { OpinionVoteChoice } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";

  import { buildRealtimeConversationTopic } from "../../../../../shared/src/types/sse.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import ClosedVoteWithdrawal from "./closed-vote-withdrawal.svelte";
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
  import { getProjectManagementSession } from "./project-management-session.js";
  import StatementRemovalButton from "./statement-removal-button.svelte";
  import type {
    ParticipantStatementControls,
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
  let composer = $state.raw<{
    begin: (trigger: HTMLElement, item?: MappingOpinion) => Promise<void>;
    isOpen: () => boolean;
  }>();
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
  const add = $derived<ParticipantStatementControls["add"]>(
    allowStatements
      ? {
          disabled: !enabled || isClosed || !entry || !session.client,
          open: (trigger: HTMLButtonElement) => void composer?.begin(trigger),
        }
      : undefined,
  );
  const canVote = () => enabled && !isClosed && readable && !destroyed;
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
  const votesOptions = $derived(
    mappingVotesOptions({
      client: session.client,
      conversationSlugId,
      viewerId,
      active: enabled,
    }),
  );
  const votes = createQuery(() => votesOptions);
  onMount(() => {
    // Reload can discard the optimistic receipt after acceptance but before
    // the vote buffer flushes. Recheck once without persisting private choices.
    const navigation = performance.getEntriesByType("navigation").at(0);
    if (
      !(navigation instanceof PerformanceNavigationTiming) ||
      navigation.type !== "reload" ||
      navigation.name !== location.href
    )
      return;
    const timer = window.setTimeout(() => {
      if (
        enabled &&
        viewerId &&
        !ballot &&
        votes.isSuccess &&
        votes.data &&
        !votes.isFetching
      )
        void votes.refetch();
    }, 2000);
    return () => {
      window.clearTimeout(timer);
    };
  });
  const readable = $derived(
    !viewerId ||
      (!!votes.data && (!votes.isError || isTransientReadFailure(votes.error))),
  );
  const persisted = $derived(
    new Map(votes.data?.votes.map((vote) => [vote.opinionSlugId, vote])),
  );
  const opinions = $derived.by(() => {
    if (
      (!admitted && !handingOff) ||
      (pages.isError && !isTransientReadFailure(pages.error))
    )
      return new Map<string, MappingOpinion>();
    return opinionList<MappingOpinion>({
      pages: pages.data?.pages ?? [],
      key: (item) =>
        item.moderation.status === "unmoderated" &&
        item.opinionSlugId !== unavailableSlug
          ? item.opinionSlugId
          : undefined,
      target: pages.isPending ? undefined : target.opinion,
    });
  });

  type Card = MappingOpinion & { id: string };
  function emptyHistory() {
    return { position: 0, cards: new Array<Card>() };
  }
  let histories = $state({ discover: emptyHistory(), new: emptyHistory() });
  const history = $derived(histories[order]);
  const current = $derived(history.cards.at(history.position));
  const changes = new SvelteMap<string, BallotUpdate>();
  // The signed page and vote history can finish in either order. Keep the
  // accepted choice visible but read-only through both parts of the handoff.
  let guestCard = $state<string>();
  const handingOff = $derived(
    (!oneAtATime && pages.isPlaceholderData) ||
      (!!guestCard &&
        (!oneAtATime || current?.id === guestCard) &&
        (!admitted || votes.isPending)),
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
    const position = histories[source].cards.findIndex(
      ({ id }) => id !== current?.id && feedbackSlugs.has(id),
    );
    if (position >= 0) return { source, position };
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
    // Keep the target in the bounded exclusions even after a long session.
    const slug = target.request?.slug;
    const ids = [
      ...new Set([...history.cards.map((card) => card.id), ...changes.keys()]),
    ];
    if (!slug) return ids.slice(-MAX_MAPPING_OPINION_EXCLUSIONS);
    const others = ids.filter((id) => id !== slug);
    return [...others.slice(1 - MAX_MAPPING_OPINION_EXCLUSIONS), slug];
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
          !persisted.size &&
          !changes.size &&
          !failures.size
        : pages.isSuccess && !pages.hasNextPage && !opinions.size),
  );
  // Insert the target once, preserving the unanswered turn immediately after
  // it. Prefetches and the guest handoff must never rewind the reader.
  let presented: typeof target.request;
  function presentNext() {
    if (!enabled || !oneAtATime || target.pending) return;
    if (
      unavailableSlug &&
      history.cards.some((card) => card.id === unavailableSlug)
    )
      removeFromHistories(new Set([unavailableSlug]));
    const opinion = target.opinion;
    if (opinion && target.request !== presented) {
      presented = target.request;
      const id = opinion.opinionSlugId;
      const index = history.cards.findIndex((card) => card.id === id);
      if (index >= 0) history.position = index;
      history.cards.splice(history.position, index >= 0 ? 1 : 0, {
        ...opinion,
        id,
      });
      return;
    }
    if (current || next.isError || next.data?.status !== "ready") return;
    const item = next.data.opinion;
    if (history.cards.some((card) => card.id === item.opinionSlugId)) return;
    history.cards.push({ ...item, id: item.opinionSlugId });
  }
  $effect(presentNext);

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
    proposal = undefined;
    pendingAdvance = undefined;
    guestCard = undefined;
    ballot?.stop();
    ballot = undefined;
    changes.clear();
    originalVotes.clear();
    failures.clear();
    checking = undefined;
    returnTo = undefined;
  }
  function resetSources() {
    ++revision;
    proposal = undefined;
    pendingAdvance = undefined;
    presented = undefined;
    target.invalidate();
    guestCard = undefined;
    returnTo = undefined;
    if (heading()?.parentElement?.contains(document.activeElement))
      heading()?.focus({ preventScroll: true });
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
  let observedViewer: string | undefined;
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
    // Only the newly provisioned guest can inherit a visitor's pending vote.
    // A concurrent sign-in must start from that account's own history.
    if (reader !== viewerId && (reader || session.userId))
      untrack(() => {
        if (target.request?.kind === "publication") target.clear();
        presented = undefined;
        resetBallot();
        histories = { discover: emptyHistory(), new: emptyHistory() };
        if (selection === "my_votes" || selection === "my_statements")
          selection = "discover";
        if (reader) removeViewerQueries(reader);
      });
  }
  $effect(observeViewer);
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
        void votes.refetch();
      }
    };
  }
  $effect(lifecycle);
  function removeFromHistories(removed: ReadonlySet<string>) {
    // Keep the visible card pinned when an earlier card disappears.
    for (const stack of [histories.discover, histories.new]) {
      stack.position -= stack.cards
        .slice(0, stack.position)
        .filter((card) => removed.has(card.id)).length;
      stack.cards = stack.cards.filter((card) => !removed.has(card.id));
    }
  }
  function redact(slugs: readonly string[]) {
    const removed = new Set(slugs);
    if (target.request?.slug && removed.has(target.request.slug)) {
      if (current?.id === target.request.slug) presented = undefined;
      target.invalidate();
    }
    for (const slug of removed) {
      if (proposal?.slug === slug) proposal = undefined;
      ballot?.retire(slug);
      originalVotes.delete(slug);
      failures.delete(slug);
      if (guestCard === slug) guestCard = undefined;
      if (checking === slug) checking = undefined;
      if (returnTo?.item.opinionSlugId === slug) returnTo = undefined;
    }
    removeFromHistories(removed);
    const list = {
      queryKey: mappingOpinionPageQueryPrefix(conversationSlugId),
    };
    const feedback = {
      queryKey: ["contribution-submissions", viewerId, conversationSlugId],
    };
    void cache.cancelQueries(list);
    void cache.cancelQueries(feedback);
    cache.setQueriesData<InfiniteData<PostApiV1OpinionFetchPageResponse>>(
      list,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.filter(
              (item) => !removed.has(item.opinionSlugId),
            ),
          })),
        },
    );
    // Counts and notification decisions share the feedback prefix but are
    // single responses, not pages. A decision can also carry old wording.
    void cache.resetQueries({ queryKey: [...feedback.queryKey, "decision"] });
    for (const view of ["mine", "history"])
      cache.setQueriesData<
        InfiniteData<PostApiV1ConversationParticipantFeedbackResponse>
      >(
        { queryKey: [...feedback.queryKey, view] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter(
                (card) =>
                  card.kind !== "opinion" ||
                  !removed.has(card.opinion.opinionSlugId),
              ),
            })),
          },
      );
    void cache.resetQueries({
      queryKey: mappingOpinionQueryPrefix(conversationSlugId),
    });
    void cache.invalidateQueries(list);
    void cache.invalidateQueries(feedback);
    if (viewerId) void votes.refetch();
    refresh();
  }
  function observeSources() {
    function refreshWithdrawal() {
      if (enabled && isClosed && viewerId)
        void cache.invalidateQueries({
          queryKey: ["mapping-withdrawal", conversationSlugId, viewerId],
        });
    }
    return liveRefresh?.subscribe({
      topic: buildRealtimeConversationTopic({ conversationSlugId }),
      conversationSlugId,
      onReconnect: () => {
        if (enabled && viewerId) void votes.refetch();
        refreshWithdrawal();
      },
      onAnalysis: refreshWithdrawal,
      onSourceInvalidation: (slugs) => {
        if (slugs) redact(slugs);
        else resetSources();
      },
    });
  }
  function historyDenied() {
    resetBallot();
    void cache.cancelQueries({ queryKey: votesOptions.queryKey });
    cache.setQueryData(votesOptions.queryKey, null);
  }
  function withdrawn(target: MappingWithdrawal | { kind: "comparison" }) {
    if (target.kind !== "mapping") return;
    const slug = target.opinionSlugId;
    ballot?.retire(slug);
    originalVotes.delete(slug);
    failures.delete(slug);
    // Stop an older read from restoring this vote. Preserve the snapshot time
    // so this local edit cannot settle receipts for unrelated statements.
    void cache.cancelQueries({ queryKey: votesOptions.queryKey });
    cache.setQueryData(
      votesOptions.queryKey,
      (snapshot) =>
        snapshot && {
          ...snapshot,
          votes: snapshot.votes.filter((vote) => vote.opinionSlugId !== slug),
        },
    );
    void cache.invalidateQueries({
      queryKey: mappingOpinionPageQueryPrefix(conversationSlugId),
      refetchType: "none",
    });
    refresh();
  }
  function published({ slug, edit }: { slug: string; edit: boolean }) {
    if (edit) {
      selection = filter;
      redact([slug]);
      target.publish(slug);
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
    if (viewerId) void votes.refetch();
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
    const snapshot = votes.data;
    const updated = votes.dataUpdatedAt;
    if (!updated || snapshot === undefined) return;
    untrack(() => {
      // Give a new guest the full correction window once voting unlocks.
      const request = pendingAdvance;
      if (request && request.item.opinionSlugId === guestCard) {
        pendingAdvance = undefined;
        if (
          snapshot &&
          viewerId &&
          session.isGuest &&
          oneAtATime &&
          current?.id === guestCard &&
          current.displayContent.sourceVersion ===
            request.item.displayContent.sourceVersion &&
          request.opener.isConnected &&
          canVote() &&
          !voteLocked(guestCard) &&
          selected(request.item) === request.choice
        )
          request.advance?.();
      }
      guestCard = undefined;
      if (snapshot === null) resetBallot();
      else ballot?.observeHistory(snapshot);
    });
  }
  $effect(observeSnapshot);

  function cardId(slug: string) {
    return `${headingId}-ballot-${slug}`;
  }
  function heading() {
    return active && !destroyed ? document.getElementById(headingId) : null;
  }
  function displayed(slug: string) {
    return oneAtATime
      ? current
      : feedbackView
        ? personalList?.opinion(slug)
        : opinions.get(slug);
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

  function savedVote(item: MappingOpinion) {
    const vote = persisted.get(item.opinionSlugId);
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
    return (
      handingOff ||
      !readable ||
      !admitted ||
      changes.get(slug)?.phase === "unconfirmed" ||
      (!viewerId && changes.size > 0)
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
    if (
      original?.sourceVersion === item.displayContent.sourceVersion &&
      original.agree === item.numAgrees &&
      original.disagree === item.numDisagrees &&
      original.pass === item.numPasses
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
  }
  let pendingAdvance: VoteRequest | undefined;
  let proposal = $state.raw<{
    slug: string;
    currentRequest: () => VoteRequest | undefined;
  }>();
  let confirmationTitle = $state("");
  let confirmationTrigger: HTMLElement | undefined;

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
    if (isClosed) {
      if (before === choice && withdrawal?.canWithdraw())
        withdrawal.request({ kind: "mapping", opinionSlugId: slug });
      return;
    }
    if (!entry) return;
    const opener =
      card.querySelector<HTMLElement>(`[data-value="${choice}"]`) ?? card;
    // Admission can still be pending before the countdown starts. Only the
    // original mounted card gets this grace period, not a later review.
    const correcting =
      isAdvancing &&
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
    confirmationTitle =
      before === choice
        ? m.participant_mapping_withdraw_title()
        : m.participant_mapping_change_title({ choice: choiceLabels[choice] });
    proposal = {
      slug,
      currentRequest() {
        const offered = displayed(slug);
        if (
          canVote() &&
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
  function cast(request: VoteRequest) {
    const { item, choice, advance, opener } = request;
    const signed = session.client;
    const participation = entry;
    if (!signed || !participation) return;
    const slug = item.opinionSlugId;
    const before = selected(item);
    const clearing = before === choice;
    const reader = viewerId;
    const source = revision;
    const pageCount = pages.data?.pages.length ?? 0;
    const sourceVersion = item.displayContent.sourceVersion;
    const visible = () =>
      canVote() &&
      source === revision &&
      displayed(slug)?.opinionSlugId === slug &&
      displayed(slug)?.displayContent.sourceVersion === sourceVersion;
    failures.delete(slug);
    returnTo = undefined;
    if (advance) pendingAdvance = request;
    ballot ??= createMappingBallot({
      client: signed,
      conversationSlugId,
      locale,
      update,
      onDenied: historyDenied,
      reportError: session.reportSessionError,
    });
    // Anchor the tally before the first optimistic choice, including changes
    // queued while participation or an earlier cast is still being checked.
    if (!oneAtATime && !baseline(item))
      originalVotes.set(slug, {
        sourceVersion,
        agree: item.numAgrees,
        disagree: item.numDisagrees,
        pass: item.numPasses,
        choice: before,
      });
    ballot.choose({
      opinionSlugId: slug,
      sourceVersion,
      choice: clearing ? undefined : choice,
      async admit(onpresent) {
        if (!visible() || reader !== viewerId) return false;
        const admission = await participation.requestParticipation({
          action: "vote",
          opener,
          focusFallback: heading,
          onpresent,
        });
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
        if (
          !visible() ||
          admission.viewerId !== viewerId ||
          reader !== viewerId
        )
          return false;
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
      reject(denial) {
        if (reader !== viewerId || destroyed) return;
        if (!reader) guestCard = undefined;
        const changed = denial?.reason === "statement_changed";
        failures.set(
          slug,
          changed
            ? m.participant_statement_unavailable()
            : m.participant_mapping_vote_failed(),
        );
        if (visible()) {
          advance?.(false);
          if (changed) resetSources();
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
    const result =
      pages.hasNextPage && (!pages.isError || pages.isFetchNextPageError)
        ? await pages.fetchNextPage({ cancelRefetch: false })
        : await pages.refetch();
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
  function identity(item: MappingOpinion): StatementIdentity {
    if (item.isSeed) return { kind: "seed" };
    if (!item.username) return { kind: "deleted-account" };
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
    if (!choice || oneAtATime || (!admitted && !handingOff)) return;
    const counts = {
      agree: item.numAgrees,
      disagree: item.numDisagrees,
      pass: item.numPasses,
    };
    // An empty snapshot can also mean no public counts are available.
    if (!counts.agree && !counts.disagree && !counts.pass) return;
    const original = baseline(item);
    if (original && original.choice !== choice) {
      if (original.choice && counts[original.choice]) counts[original.choice]--;
      counts[choice]++;
    }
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
  {#if changes.get(slug)?.phase === "unconfirmed"}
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
  {:else if failures.has(slug)}
    <p role="status">{failures.get(slug)}</p>
  {/if}
{/snippet}

{#snippet statement(
  item: MappingOpinion,
  advance?: (ready?: boolean) => void,
  isAdvancing?: () => boolean,
)}
  {@const slug = item.opinionSlugId}
  {@const contentId = `${cardId(slug)}-statement`}
  {@const voting = item.moderation.status === "unmoderated"}
  {@const highlighted = slug === target.opinion?.opinionSlugId}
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
    <OpinionReading {item} {conversationSlugId} {locale} {enabled}>
      {#snippet children(html: string, control: Snippet)}
        <StatementCard
          {highlighted}
          identity={identity(item)}
          edited={item.isEdited}
          compactBallot={voting}
        >
          {#snippet actions()}
            <AbuseMenu
              {publicSlug}
              target={{
                kind: "opinion",
                conversationSlugId,
                opinionSlugId: slug,
                sourceVersion: item.displayContent.sourceVersion,
              }}
              username={item.isSeed ? undefined : item.username}
              displayedText={html}
            />
          {/snippet}
          <OpinionCardBody {html} {contentId} {voting} />
          {#if advance}
            {@const pause = () => {
              pendingAdvance = undefined;
              advance(false);
            }}
            <div role="presentation" onfocusin={pause} onpointerdown={pause}>
              {@render control()}
            </div>
          {:else}
            {@render control()}
          {/if}
          {#if item.moderation.status === "unmoderated"}
            {@const vote = selected(item)}
            <OpinionVoteControls
              label={m.authoring_statement()}
              labelledby={contentId}
              activation={isClosed ? "withdraw" : "toggle"}
              selected={vote}
              onvote={(choice: OpinionVoteChoice) => {
                choose({ item, choice, advance, isAdvancing });
              }}
              disabled={isClosed
                ? !vote || !withdrawal?.canWithdraw()
                : !session.client || !entry || (!readable && !handingOff)}
              locked={voteLocked(slug)}
            />
            {@const voteBreakdown = breakdown({ item, choice: vote })}
            {#if voteBreakdown}
              <OpinionVoteBar {voteBreakdown} aligned />
            {/if}
            {#if allowStatements && !item.isSeed && item.management?.editing.allowed}
              <Button
                size="control"
                variant="neutral"
                disabled={isClosed}
                onclick={(
                  event: MouseEvent & { currentTarget: HTMLButtonElement },
                ) => void composer?.begin(event.currentTarget, item)}
              >
                {m.authoring_edit_statement()}
              </Button>
            {/if}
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
          {#if !item.isSeed && item.management?.canDelete && viewerId && session.client && item.displayContent.sourceVersion}
            <StatementRemovalButton
              body={{
                conversationSlugId,
                expectedViewerId: viewerId,
                sourceVersion: item.displayContent.sourceVersion,
                target: { kind: "opinion", opinionSlugId: slug },
              }}
              content={item.opinion}
              removed={() => {
                if (!destroyed) redact([slug]);
              }}
            />
          {/if}
        </StatementCard>
      {/snippet}
    </OpinionReading>
    {@render feedback(slug)}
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
        !persisted.size,
    }}
    bind:filterOpen
    controls={{
      items: filters,
      value: filter,
      onfilter: (value: ParticipantStatementFilter) => {
        if (value !== "voting" && value !== filter) {
          target.clear();
          selection = value;
        }
      },
      add: emptyMapping ? undefined : add,
    }}
  >
    {#snippet panels()}
      <div class="grid min-w-0 gap-3">
        {#if session.identityStatus === "unavailable" && !handingOff}
          <p role="status">{m.auth_session_error()}</p>
        {:else if !admitted && !handingOff}
          <ActivitySkeleton view={oneAtATime ? "single" : "statements"} />
        {:else}
          {#if viewerId && (votes.isError || votes.data === null)}
            <div class="grid justify-items-start gap-2">
              <p role="status">{m.participant_mapping_votes_load_error()}</p>
              <Button
                variant="neutral"
                size="control"
                loading={votes.isFetching}
                onclick={() => void votes.refetch()}>{m.auth_retry()}</Button
              >
            </div>
          {/if}
          {#if isClosed && viewerId && session.client}
            {#key viewerId}
              <ClosedVoteWithdrawal
                bind:this={withdrawal}
                method="mapping"
                enabled={!!votes.data?.votes.length}
                {activityTitle}
                client={session.client}
                {viewerId}
                {conversationSlugId}
                refresh={() => {
                  void votes.refetch();
                  refresh();
                }}
                ondenied={historyDenied}
                onwithdrawn={withdrawn}
              />
            {/key}
          {/if}
          {#if showReadRetry(target.query)}
            <p role="status">{m.participant_statement_load_error()}</p>
            <Button
              variant="neutral"
              size="control"
              loading={target.query.isFetching}
              onclick={() => void target.query.refetch()}
              >{m.auth_retry()}</Button
            >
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
                bind:requestedPosition={history.position}
                paused={!active ||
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
                  {@render statement(item, advance, isAdvancing)}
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
                  {:else if next.isPending || next.data.status === "ready" || (!history.cards.length && viewerId && votes.isPending)}
                    <ActivitySkeleton view="single" />
                  {:else if history.cards.length || persisted.size}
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
            {#if pages.isError || pages.hasNextPage}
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
            {:else if pages.isPending}
              <ActivitySkeleton view="statements" />
            {:else if emptyMapping}
              <MappingEmptyState {add} />
            {:else if !opinions.size && !target.request}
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
