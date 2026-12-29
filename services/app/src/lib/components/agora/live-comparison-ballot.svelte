<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick, untrack } from "svelte";

  import {
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import { participantReportScope } from "#lib/api/activity-report-scope.js";
  import {
    type BallotChange,
    type BallotRecoveryScope,
    type ComparisonBallot,
    ComparisonRejectedError,
    comparisonStatementIdentity,
    readBallot,
    recheckBallot,
    submitBallotChange,
  } from "#lib/api/comparison-ballot.js";
  import { comparisonReportOptions } from "#lib/api/comparison-report.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    forgetParticipationStatus,
    type ParticipationEntry,
  } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    comparisonChange,
    comparisonTiming,
    comparisonTurn,
    isCompleteSelection,
  } from "$logic/agora/comparison-turn.js";
  import { isEmbedRoute } from "$logic/agora/participant-paths.js";
  import { encodePlainText } from "$logic/agora/prioritization-item.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import ComparisonChoices from "$ui/agora/comparison-choices.svelte";
  import OneAtATime from "$ui/agora/one-at-a-time.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import type { BwsSelection } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { planComparisonEdit } from "../../../../../shared/src/utils/comparisonRevision.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import ClosedVoteWithdrawal from "./closed-vote-withdrawal.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import LiveMappingComposer from "./live-mapping-composer.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import { participantComparisonFilters } from "./participant-comparison-filter.js";
  import type {
    ParticipantCounts,
    ParticipantReportHandle,
  } from "./participant-count-details.js";
  import ParticipantFeedback from "./participant-feedback.svelte";
  import ParticipantStatementLayout from "./participant-statement-layout.svelte";
  import { getParticipationAccess } from "./participation-access.js";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedComparisonReport from "./published-comparison-report.svelte";
  import RoutedActivityTabs from "./routed-activity-tabs.svelte";
  import { getStatementRemoval } from "./statement-removal.js";
  import type {
    LiveStatementComposerHandle,
    ParticipantStatementFilter,
  } from "./view-types.js";
  import VoteConfirmation from "./vote-confirmation.svelte";

  let {
    activityTitle,
    conversationSlugId,
    sharePublicSlug,
    viewerId,
    locale,
    client,
    entry,
    active,
    closed,
    allowStatements,
    approvalRequired,
    refresh,
    href,
  }: {
    activityTitle: string;
    conversationSlugId: string;
    sharePublicSlug: string | undefined;
    viewerId: string | undefined;
    locale: Locale;
    client: Client | undefined;
    entry: ParticipationEntry | undefined;
    active: boolean;
    closed: boolean;
    allowStatements: boolean;
    approvalRequired: boolean;
    refresh: () => void;
    href: string;
  } = $props();
  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const reviewRemoval = getStatementRemoval();
  const cache = useQueryClient();
  const lifetime = new AbortController();
  onDestroy(() => {
    lifetime.abort();
  });
  const key = $derived([
    "comparison-ballot",
    conversationSlugId,
    viewerId,
    locale,
  ]);
  const query = createQuery<ComparisonBallot>(() => ({
    queryKey: key,
    // Keep the public card mounted through the first guest session refresh.
    // Private history must never cross the viewer boundary.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === undefined &&
      previousQuery?.queryKey[1] === conversationSlugId
        ? previous
        : undefined,
    ...safeReadRetry,
    gcTime: 0,
    enabled:
      session.identityStatus === "ready" &&
      !!client &&
      (!viewerId || !!session.client),
    queryFn: async ({ signal }): Promise<ComparisonBallot> => {
      const reader = viewerId ? session.client : client;
      if (!reader) throw new Error("Missing reader");
      const previous = cache.getQueryData<ComparisonBallot>(key);
      const fresh = await readBallot({
        client: reader,
        conversationSlugId,
        locale,
        signal,
      });
      throwIfAborted(signal);
      const present = reconcileCatalog(fresh);
      // The signed read can finish before the onboarding dialog closes. Keep
      // the public offer in place so the original focus target stays mounted.
      if (
        edit &&
        edit.owner === undefined &&
        edit.revision === fresh.revision &&
        fresh.answerCount === 0
      )
        return { ...fresh, next: [...edit.task.set] };
      // Routing shuffles candidates. A report wakeup must not rearrange the
      // choices under someone's pointer when their ballot is unchanged.
      return previous?.revision === fresh.revision &&
        previous.next.every(present)
        ? { ...fresh, next: previous.next }
        : fresh;
    },
  }));
  const reportScope = $derived(
    participantReportScope({
      client,
      conversationSlugId,
      getUserId: () => viewerId,
      locale,
      session,
    }),
  );
  const report = createQuery(() =>
    comparisonReportOptions({ scope: reportScope, enabled: active }),
  );
  let comparisonReport = $state.raw<ParticipantReportHandle>();
  const counts = $derived.by((): ParticipantCounts | undefined => {
    if (!active) return comparisonReport?.displayedCounts();
    if (report.isError && !isTransientReadFailure(report.error)) return;
    if (report.data?.kind !== "report" || !report.data.frame) return;
    const displayed = report.data.frame.counts;
    return { kind: "comparisons", displayed, latest: displayed };
  });
  const liveRefresh = getLiveRefresh();
  function refreshWithdrawal() {
    if (!closed || !viewerId) return;
    return cache.invalidateQueries({
      queryKey: ["comparisons-withdrawal", conversationSlugId, viewerId],
    });
  }
  function observe() {
    return subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "comparisons",
      onGap: () => void refreshWithdrawal(),
      onComparisonItems: () => {
        rememberTurn();
        void cache.resetQueries({
          queryKey: ["contribution-submissions", viewerId, conversationSlugId],
        });
        void cache.resetQueries({ queryKey: key });
      },
      refresh: async () => {
        await Promise.all([
          query.isEnabled && query.refetch(),
          refreshWithdrawal(),
          report.isEnabled && report.refetch(),
        ]);
      },
    });
  }
  let composer = $state.raw<LiveStatementComposerHandle>();
  let selectionMode = $state<"voting" | "moderated" | "my_statements">(
    "voting",
  );
  const mode = $derived(
    !viewerId && selectionMode === "my_statements" ? "voting" : selectionMode,
  );
  const reader = $derived(viewerId ? session.client : client);
  let filterOpen = $state(false);
  let tabBarHeight = $state(0);
  let helpOpen = $state(false);
  let readingChoice = false;
  function pauseForReader() {
    // The deck cancels its countdown on focusout, but the participant may
    // already be waiting for a slow vote acknowledgement when they open it.
    const pending = untrack(() => editing);
    if (pending) pending.waiting = false;
    readingChoice = true;
    return () => {
      readingChoice = false;
    };
  }
  const paused = $derived(
    !active ||
      closed ||
      mode !== "voting" ||
      filterOpen ||
      helpOpen ||
      !!composer?.isOpen(),
  );
  const ballot = $derived(
    query.isError && !isTransientReadFailure(query.error)
      ? undefined
      : query.data,
  );
  interface Task {
    id: string;
    position: number;
    set: string[];
    saved?: BwsSelection;
    withdrawn?: true;
  }
  interface DeletedItem {
    id: string;
    createdAt?: number;
  }
  interface RememberedTurn extends Pick<Task, "id" | "position" | "set"> {
    deleted: DeletedItem[];
  }
  const turnScope = $derived.by(() => {
    if (!active || mode !== "voting") return;
    const scope = $state<{
      viewerId: string | undefined;
      conversationSlugId: string;
      turn?: RememberedTurn;
    }>({ viewerId, conversationSlugId });
    return scope;
  });
  let catalogVersion = 0;
  // Both reconnects and vote confirmations can reveal a removal before the event.
  function reconcileCatalog(fresh: ComparisonBallot) {
    const present = (id: string) =>
      fresh.items.some((item) => item.slugId === id);
    if (turnScope?.turn) {
      if (turnScope.turn.set.every(present)) turnScope.turn = undefined;
    } else if (task && !task.set.every(present)) rememberTurn();
    if (edit && !edit.task.set.every(present)) edit = undefined;
    return present;
  }
  function rememberTurn(deleted?: DeletedItem) {
    catalogVersion++;
    if (!turnScope) return;
    // The event identifies only the activity. Never carry wording, credit or
    // selections across the reset. A second event can arrive during the read.
    if (task && !turnScope.turn)
      turnScope.turn = {
        id: "unavailable",
        position: task.position,
        set: [...task.set],
        deleted: [],
      };
    if (deleted && turnScope.turn?.set.includes(deleted.id))
      turnScope.turn.deleted.push(deleted);
  }
  function removalConfirmed(item: DeletedItem) {
    const scope = turnScope;
    return () => {
      // The stream may already have replaced the item with an unavailable slot.
      if (!lifetime.signal.aborted && scope === turnScope) rememberTurn(item);
    };
  }
  const unavailableTurn = $derived(
    ballot &&
      turnScope?.turn?.set.some(
        (id) => !ballot.items.some((item) => item.slugId === id),
      )
      ? turnScope.turn
      : undefined,
  );
  interface ComparisonWithdrawal {
    kind: "comparison";
    position: number;
    revision: string;
  }
  interface WithdrawalCard extends ComparisonWithdrawal {
    index: number;
    set: string[];
  }
  let withdrawal = $state.raw<{
    request: (target: ComparisonWithdrawal) => void;
    canWithdraw: () => boolean;
  }>();
  const review = $derived.by(() => {
    if (!closed || !viewerId) return;
    const cards = $state<{
      pending?: WithdrawalCard;
      cleared: WithdrawalCard[];
    }>({ cleared: [] });
    return cards;
  });
  interface Edit {
    owner: string | undefined;
    task: Task;
    selection: BwsSelection;
    revision: string;
    revisiting: boolean;
    change?: {
      request: BallotChange;
      position: number;
      answerCount: number;
    };
    phase: "idle" | "sending" | "checking" | "unconfirmed" | "interrupted";
    waiting: false | "automatic" | "manual";
    slow: boolean;
  }
  let edit = $state<Edit>();
  let deck = $state.raw<{
    advanceSaved: () => void;
    focusCard: () => void;
  }>();
  let cursor = $state<number>();
  let changed = $state(false);
  let observedViewer: string | undefined;
  function observeViewer() {
    if (observedViewer === viewerId) return;
    const previous = observedViewer;
    observedViewer = viewerId;
    untrack(() => {
      if (!previous && edit?.change && !edit.owner) return;
      edit = undefined;
      cursor = undefined;
      changed = false;
    });
  }
  $effect(observeViewer);
  const draft = $derived.by(() => {
    if (closed || !edit || edit.owner !== viewerId) return;
    if (edit.change) return edit;
    if (edit.revision !== ballot?.revision) return;
    if (
      access.canVote ||
      (edit.task.saved &&
        (edit.phase === "idle" || !isCompleteSelection(edit.selection)))
    )
      return edit;
  });
  const awaitingRevision = $derived(
    review?.cleared.find((card) => card.revision === ballot?.revision),
  );
  const tasks = $derived.by(() => {
    if (!ballot) return [];
    const list: Task[] = ballot.history
      .filter(({ position }) => position !== awaitingRevision?.position)
      .map(({ position, answer }) => ({
        id: String(position),
        position,
        set: answer.set,
        saved: answer,
      }));
    if (ballot.next.length)
      list.push({
        id: String(ballot.answerCount),
        position: ballot.answerCount,
        set: ballot.next,
      });
    if (review) {
      // The server compacts history. Keep a blank card at each reviewed
      // index without changing the server positions of the remaining answers.
      for (const card of review.cleared) {
        if (
          !card.set.every((id) =>
            ballot.items.some((item) => item.slugId === id),
          )
        )
          continue;
        list.splice(card.index, 0, {
          id: `withdrawn-${card.revision}`,
          position: card.position,
          set: card.set,
          withdrawn: true,
        });
      }
    }
    if (
      draft?.task.set.every((id) =>
        ballot.items.some((item) => item.slugId === id),
      )
    ) {
      const i = list.findIndex((task) => task.position === draft.task.position);
      if (i >= 0) list[i] = draft.task;
    }
    if (unavailableTurn) {
      // Removing a candidate can also compact earlier answers. Never place
      // the disabled turn after the new unanswered task.
      const index = list.findIndex(
        (item) =>
          (!item.saved && !item.withdrawn) ||
          item.position >= unavailableTurn.position,
      );
      list.splice(index < 0 ? list.length : index, 0, unavailableTurn);
    }
    return list;
  });
  const position = $derived(
    unavailableTurn
      ? tasks.indexOf(unavailableTurn)
      : Math.min(cursor ?? ballot?.history.length ?? 0, tasks.length),
  );
  const task = $derived(tasks.at(position));
  const editing = $derived(draft && task === draft.task ? draft : undefined);
  const interruptedWithdrawal = $derived(
    editing?.phase === "interrupted" &&
      !!editing.task.saved &&
      !isCompleteSelection(editing.selection),
  );
  const selection = $derived(
    interruptedWithdrawal ||
      (editing?.revisiting && editing.change?.request.answer === null)
      ? (task?.saved ?? {})
      : (editing?.selection ?? task?.saved ?? {}),
  );
  const pairwise = $derived(ballot?.comparisonMethod === "pairwise");
  interface Candidate {
    id: string;
    content: string;
    translation?: Snippet;
  }
  const prompt = $derived(
    pairwise
      ? m.participant_comparison_pairwise_prompt()
      : m.participant_comparison_bws_prompt(),
  );
  const busy = $derived(
    !!editing?.waiting &&
      (editing.phase === "sending" || editing.phase === "checking"),
  );
  const revisiting = $derived(
    !closed && !!task?.saved && (!editing || editing.revisiting),
  );
  const dirty = $derived(
    revisiting &&
      !pairwise &&
      !!editing &&
      (selection.best !== task?.saved?.best ||
        selection.worst !== task?.saved?.worst),
  );
  const reviewPending = $derived(revisiting && !!editing?.change);
  const disabled = $derived(
    closed ||
      !!unavailableTurn ||
      query.isPlaceholderData ||
      session.identityStatus !== "ready" ||
      !session.client ||
      (!!draft?.change && !editing) ||
      draft?.phase === "unconfirmed",
  );
  const choiceMode = $derived.by(() => {
    if (disabled) return "disabled";
    if (entry && access.canVote) return "vote";
    return viewerId && task?.saved && !editing?.change ? "clear" : "disabled";
  });
  const currentRevision = $derived(editing?.revision === ballot?.revision);
  function emptyProposal() {
    const pending = $state<{ choice?: BwsSelection }>({});
    return pending;
  }
  const withdrawalProposal = $derived(
    !paused && !disabled && editing && currentRevision
      ? emptyProposal()
      : undefined,
  );
  const replacementProposal = $derived(
    withdrawalProposal && entry && access.canVote ? emptyProposal() : undefined,
  );
  const proposed = $derived(
    withdrawalProposal?.choice ?? replacementProposal?.choice,
  );
  function plan({ local, choice }: { local: Edit; choice: BwsSelection }) {
    if (local.revision !== ballot?.revision) return;
    const answer = isCompleteSelection(choice)
      ? { best: choice.best, worst: choice.worst, set: [...local.task.set] }
      : null;
    const { discardedPositions, position } = planComparisonEdit({
      items: ballot.items.map(({ slugId }) => slugId),
      history: ballot.history,
      position: local.task.position,
      answer,
    });
    return { answer, position, discardCount: discardedPositions.length };
  }
  const proposedConflicts = $derived(
    editing && proposed
      ? plan({ local: editing, choice: proposed })?.discardCount
      : undefined,
  );
  function propose(choice: BwsSelection) {
    const proposal = isCompleteSelection(choice)
      ? replacementProposal
      : withdrawalProposal;
    if (proposal) proposal.choice = choice;
  }
  const canWithdraw = $derived(
    withdrawal?.canWithdraw() === true &&
      !!review &&
      !!task?.saved &&
      !awaitingRevision &&
      session.identityStatus === "ready",
  );
  function requestWithdrawal() {
    if (!canWithdraw || !review || !withdrawal || !task || !ballot) return;
    const target: ComparisonWithdrawal = {
      kind: "comparison",
      position: task.position,
      revision: ballot.revision,
    };
    review.pending = { ...target, index: position, set: task.set };
    withdrawal.request(target);
  }
  function withdrawn(target: ComparisonWithdrawal | { kind: "mapping" }) {
    if (target.kind !== "comparison" || !review) return;
    const { pending } = review;
    if (
      pending?.position === target.position &&
      pending.revision === target.revision
    ) {
      review.cleared.push(pending);
      review.cleared.sort((a, b) => a.index - b.index);
      review.pending = undefined;
    }
    edit = undefined;
    void query.refetch();
  }
  function move(next: number) {
    if (draft) draft.waiting = false;
    if (editing && (next > position || (editing.task.saved && !editing.change)))
      edit = undefined;
    cursor = unavailableTurn && next > position ? position : next;
    if (turnScope) turnScope.turn = undefined;
  }
  function retryChoice(local: Edit) {
    if (!withdrawalProposal || proposed || local !== editing) return;
    local.phase = "idle";
    if (local.task.saved) {
      if (dirty) {
        saveChanges();
        return;
      }
      propose(local.selection);
      local.selection = local.task.saved;
      return;
    }
    local.waiting = isCompleteSelection(local.selection) ? "manual" : false;
    void send(local);
  }
  function beforeNext({ automatic }: { automatic: boolean }) {
    if (dirty || reviewPending) return false;
    if (unavailableTurn) return !automatic;
    if (!editing) return !!task?.saved || !!task?.withdrawn;
    if (!isCompleteSelection(selection) || proposed) return false;
    if (interruptedWithdrawal) return !automatic;
    if (editing.phase === "interrupted") {
      // A cancelled visit or rejected change needs a deliberate retry.
      if (!automatic) retryChoice(editing);
      return false;
    }
    if (editing.phase === "idle")
      return (
        editing.task.saved?.best === selection.best &&
        editing.task.saved.worst === selection.worst
      );
    editing.waiting = automatic ? "automatic" : "manual";
    return false;
  }
  function choose({
    choice,
    advance,
    withdraw = false,
  }: {
    choice: BwsSelection;
    advance: (ready?: boolean) => void;
    withdraw?: boolean;
  }) {
    if (
      !task ||
      !ballot ||
      choiceMode === "disabled" ||
      reviewPending ||
      (choiceMode === "clear" && isCompleteSelection(choice)) ||
      paused ||
      proposed
    )
      return;
    changed = false;
    cursor = position;
    if (!editing) {
      edit = {
        owner: viewerId,
        task,
        selection: task.saved ?? choice,
        revision: ballot.revision,
        revisiting: !!task.saved,
        phase: "idle",
        waiting: false,
        slow: false,
      };
    }
    if (!edit) return;
    if (edit.phase === "interrupted") {
      edit.phase = "idle";
      if (edit.task.saved) edit.selection = edit.task.saved;
    }
    edit.waiting = false;
    if (edit.revisiting || choiceMode === "clear") {
      advance(false);
      if (withdraw || pairwise || choiceMode === "clear") propose(choice);
      else edit.selection = choice;
      return;
    }
    edit.selection = choice;
    advance(isCompleteSelection(choice));
    if (!edit.change) void send(edit);
  }
  function saveChanges() {
    if (
      !editing ||
      !dirty ||
      !replacementProposal ||
      proposed ||
      editing.change ||
      !isCompleteSelection(editing.selection)
    )
      return;
    editing.phase = "idle";
    editing.waiting = "manual";
    void send(editing);
  }
  function cancelChoice() {
    if (withdrawalProposal) withdrawalProposal.choice = undefined;
    if (replacementProposal) replacementProposal.choice = undefined;
  }
  function confirmChoice() {
    if (!editing || !proposed) return;
    const choice = proposed;
    cancelChoice();
    editing.selection = choice;
    editing.waiting = isCompleteSelection(choice) ? "manual" : false;
    if (!editing.change) void send(editing, false, true);
  }
  function interrupt(local: Edit) {
    local.phase = "interrupted";
    local.change = undefined;
    local.waiting = false;
  }
  async function send(local: Edit, checkOnly = false, discardApproved = false) {
    const signed = session.client;
    const opener = document.activeElement;
    if (
      !signed ||
      lifetime.signal.aborted ||
      edit !== local ||
      local.owner !== viewerId
    )
      return;
    if (!checkOnly) {
      const planned = plan({ local, choice: local.selection });
      if (!planned || !ballot) return;
      const change = comparisonChange({
        selection: local.selection,
        saved:
          local.task.saved && isCompleteSelection(local.task.saved)
            ? local.task.saved
            : undefined,
        conflicts: discardApproved ? 0 : planned.discardCount,
      });
      const turn = comparisonTurn({
        change,
        phase: local.phase,
        active: !paused,
        advanceRequested: !!local.waiting,
      });
      if (turn === "confirm-removal" && editing === local) {
        local.waiting = false;
        propose(local.selection);
        return;
      }
      if (turn === "advance" && editing === local) {
        local.waiting = false;
        deck?.advanceSaved();
        return;
      }
      if (
        (turn !== "save" && turn !== "cancel") ||
        change.kind === "incomplete" ||
        change.kind === "confirmed"
      )
        return;
      if (change.kind === "save" && !access.canVote) {
        interrupt(local);
        return;
      }
      local.change = {
        request: {
          operationId: crypto.randomUUID(),
          conversationSlugId,
          comparisonMethod: ballot.comparisonMethod,
          revision: local.revision,
          position: local.task.position,
          discardCount: planned.discardCount,
          answer: planned.answer,
        },
        position: planned.position,
        answerCount:
          ballot.answerCount +
          (!local.task.saved ? 1 : planned.answer ? 0 : -1) -
          planned.discardCount,
      };
    }
    const pending = local.change;
    if (!pending) return;
    const change = pending.request;
    local.phase = checkOnly ? "checking" : "sending";
    const timer = setTimeout(() => {
      local.slow = true;
    }, comparisonTiming.slowWriteMs);
    const stillEditing = () =>
      !lifetime.signal.aborted &&
      change.conversationSlugId === conversationSlugId &&
      edit === local;
    const current = () => stillEditing() && local.owner === viewerId;
    try {
      if (!checkOnly && change.answer === null) {
        const identity = await readSessionForLogin({
          client: signed,
          queryClient: cache,
        });
        if (!current()) return;
        if (
          !local.task.saved ||
          (identity.kind !== "guest" && identity.kind !== "signed-in") ||
          identity.userId !== local.owner ||
          local.revision !== ballot?.revision ||
          disabled ||
          paused
        ) {
          interrupt(local);
          return;
        }
      } else if (!checkOnly) {
        if (!entry || !(opener instanceof HTMLElement)) {
          interrupt(local);
          return;
        }
        const choice = local.selection;
        const admission = await entry.requestParticipation({
          action: "vote",
          allowRecentStatus: true,
          opener,
        });
        if (!stillEditing()) return;
        const onboarded = admission.kind === "ready" && admission.onboarded;
        if (
          admission.kind !== "interrupted" &&
          admission.viewerId === viewerId
        ) {
          const transfer = local.owner === undefined && !!viewerId;
          // The public offer can remain visible while the signed read runs.
          // A revision covers both the catalog and the viewer's answer history.
          const refreshBallot = transfer
            ? query.isPlaceholderData || query.isFetching || query.isPending
            : onboarded && current();
          if (refreshBallot) {
            await query.refetch({ cancelRefetch: false });
            await tick();
            if (!stillEditing()) return;
          }
          if (admission.viewerId !== viewerId) return;
          if (
            (!transfer && local.owner !== viewerId) ||
            (transfer &&
              (!query.isSuccess ||
                query.isPlaceholderData ||
                ballot?.answerCount !== 0)) ||
            local.revision !== ballot?.revision
          ) {
            edit = undefined;
            cursor = undefined;
            changed = onboarded;
            return;
          }
          if (transfer) local.owner = viewerId;
        }
        if (!current()) return;
        if (
          admission.kind !== "ready" ||
          admission.viewerId !== viewerId ||
          !access.canVote ||
          (!local.task.saved && !isCompleteSelection(local.selection)) ||
          paused ||
          (onboarded &&
            (!query.isSuccess || disabled || local.selection !== choice))
        ) {
          cancelChoice();
          interrupt(local);
          return;
        }
        // Moving focus to onboarding cancelled the deck's advance timer.
        if (onboarded && change.answer && !readingChoice && !document.hidden)
          local.waiting = "automatic";
      }
      const version = catalogVersion;
      const scope: BallotRecoveryScope = {
        client: signed,
        conversationSlugId,
        locale,
        signal: lifetime.signal,
        identify: async () => {
          if (local.owner) return current();
          if (!current()) return false;
          const owner = await refreshActiveSession({
            client: signed,
            queryClient: cache,
          });
          await tick();
          if (owner.kind !== "guest" || owner.userId !== viewerId) return false;
          local.owner = owner.userId;
          return current();
        },
        onChecking: () => {
          local.phase = "checking";
        },
        onError: (error) => {
          if (current()) session.reportSessionError(error);
        },
      };
      let result = checkOnly
        ? await recheckBallot({ ...scope, operationId: change.operationId })
        : await submitBallotChange({ ...scope, change });
      if (!current()) return;
      if (result && version !== catalogVersion) {
        // A pre-reset outcome must not overwrite the refreshed catalog.
        const fresh = await query.refetch();
        if (!current()) return;
        result = fresh.isSuccess ? fresh.data : undefined;
      } else if (result) {
        await cache.cancelQueries({ queryKey: key });
        if (!current()) return;
        reconcileCatalog(result);
        cache.setQueryData(key, result);
        if (!current()) return;
      }
      if (!result) {
        local.phase = "unconfirmed";
        return;
      }
      const index = result.history.findIndex(
        (row) => row.position === pending.position,
      );
      const saved = index < 0 ? undefined : result.history[index].answer;
      if (
        result.answerCount !== pending.answerCount ||
        (change.answer &&
          (saved?.best !== change.answer.best ||
            saved.worst !== change.answer.worst ||
            saved.set.length !== change.answer.set.length ||
            !saved.set.every((id) => change.answer?.set.includes(id))))
      ) {
        edit = undefined;
        cursor = undefined;
        changed = true;
        return;
      }
      if (!change.answer && local.revisiting) {
        edit = undefined;
        cursor = result.history.filter(
          (row) => row.position < pending.position,
        ).length;
        return;
      }
      if (change.answer && local.revisiting) cursor = index;
      local.task = {
        ...local.task,
        position: pending.position,
        id: String(pending.position),
        saved: change.answer ? saved : undefined,
      };
      local.revision = result.revision;
      local.change = undefined;
      local.phase = "idle";
      await tick();
      if (!current() || proposed) return;
      const desired = comparisonChange({
        selection: local.selection,
        saved: change.answer ? saved : undefined,
        conflicts: 0,
      });
      if (desired.kind === "confirmed") {
        if (editing !== local) edit = undefined;
        else if (local.waiting && !paused) {
          local.waiting = false;
          if (
            local.revisiting &&
            !pairwise &&
            document.activeElement === document.body
          )
            deck?.focusCard();
          deck?.advanceSaved();
        }
      } else if (desired.kind === "save" || desired.kind === "cancel") {
        if (checkOnly || paused) interrupt(local);
        else void send(local);
      }
    } catch (error) {
      if (!current()) return;
      forgetParticipationStatus({ cache, conversationSlugId });
      cancelChoice();
      interrupt(local);
      if (error instanceof ComparisonRejectedError) {
        if (
          editing === local &&
          !paused &&
          opener instanceof HTMLElement &&
          opener === document.activeElement
        )
          entry?.showParticipationRejection({ status: error.status, opener });
        else refresh();
        return;
      }
      session.reportSessionError(error);
      if (access.reportRestriction(error)) return;
      changed = true;
      refresh();
      const fresh = await query.refetch();
      if (current() && fresh.data?.revision !== local.revision) {
        edit = undefined;
        cursor = undefined;
      }
    } finally {
      clearTimeout(timer);
      local.slow = false;
    }
  }
  function resume() {
    if (draft?.phase !== "unconfirmed") return;
    draft.waiting =
      !!editing &&
      !paused &&
      !readingChoice &&
      !document.hidden &&
      isCompleteSelection(draft.selection)
        ? "manual"
        : false;
    void send(draft, true);
  }
  function showRanking() {
    const url = `${href}?tab=analysis&view=personal`;
    if (isEmbedRoute(page.route.id))
      window.open(url, "_blank", "noopener,noreferrer");
    else void goto(url);
  }
  function reload() {
    edit = undefined;
    cursor = undefined;
    if (review) {
      review.pending = undefined;
      review.cleared = [];
    }
    void query.refetch();
  }
</script>

<svelte:window ononline={resume} />
<svelte:document
  onvisibilitychange={() => {
    if (document.hidden && edit) edit.waiting = false;
  }}
/>
<div {@attach observe} style:--analysis-sticky-top={`${tabBarHeight}px`}>
  <RoutedActivityTabs
    {sharePublicSlug}
    bind:pinnedHeight={tabBarHeight}
    {conversationSlugId}
    {href}
    method="comparisons"
    analysis={!active}
    statementCount={ballot?.items.length}
    {counts}
  />
  <section
    hidden={!active}
    aria-label={m.app_nav_participate()}
    data-statement-return
    tabindex="-1"
    class="min-w-0 text-ink-dark"
  >
    <ParticipantStatementLayout
      dir={getTextDirection()}
      {tabBarHeight}
      bind:filterOpen
      feedback={{ conversationSlugId, viewerId, client: reader }}
      controls={{
        items: [
          ...participantComparisonFilters({ allowStatements: !!viewerId }),
          {
            value: "moderated",
            label: m.moderation_history(),
            description: m.polis_filter_moderated_help(),
          },
        ],
        value: mode,
        onfilter: (value: ParticipantStatementFilter) => {
          if (
            value === "my_statements" ||
            value === "moderated" ||
            value === "voting"
          )
            selectionMode = value;
        },
        add: active ? composer?.addControl() : undefined,
      }}
    >
      {#snippet panels()}
        {#if query.isError}<Button
            variant="neutral"
            loading={query.isFetching}
            onclick={() => void query.refetch()}>{m.auth_retry()}</Button
          >{/if}
        {#if mode !== "voting"}
          <ParticipantFeedback
            view={mode === "my_statements" ? "mine" : "history"}
            {conversationSlugId}
            {viewerId}
            client={reader}
            {locale}
            {entry}
            {closed}
            {active}
            {allowStatements}
          />
        {:else if ballot}
          {@const view = ballot}
          {#snippet detailsHeader(id: string, displayedText: string)}
            {@const source = view.items.find((item) => item.slugId === id)}
            {@const deleted = unavailableTurn?.deleted.find(
              (item) => item.id === id,
            )}
            {#if deleted}
              <StatementCardHeader
                identity={{
                  kind: "deleted-account",
                  createdAt: deleted.createdAt,
                }}
              />
            {:else if source?.displayContent.status === "available"}
              {@const content = source.displayContent.content.content}
              {@const sourceVersion = source.displayContent.sourceVersion}
              {@const owner = source.mine ? viewerId : undefined}
              <div class="pe-3 pt-1" {@attach pauseForReader}>
                <StatementCardHeader
                  identity={comparisonStatementIdentity(source)}
                >
                  {#snippet actions()}
                    <AbuseMenu
                      target={{
                        kind: "prioritizationItem",
                        conversationSlugId,
                        itemSlugId: id,
                        sourceVersion,
                      }}
                      {displayedText}
                      ondelete={owner
                        ? (trigger: HTMLElement) => {
                            reviewRemoval({
                              body: {
                                conversationSlugId,
                                expectedViewerId: owner,
                                sourceVersion,
                                target: {
                                  kind: "prioritizationItem",
                                  itemSlugId: id,
                                },
                              },
                              content,
                              trigger,
                              removed: removalConfirmed({
                                id,
                                createdAt:
                                  source.identity.kind === "redacted"
                                    ? undefined
                                    : Date.parse(source.identity.createdAt),
                              }),
                            });
                          }
                        : undefined}
                    />
                  {/snippet}
                </StatementCardHeader>
              </div>
            {/if}
          {/snippet}
          {#if tasks.length}
            {#snippet help()}<PrioritizationHelp
                topic="participation"
                method={view.comparisonMethod}
                allowExternalLinks
                bind:open={helpOpen}
              />{/snippet}
            <OneAtATime
              bind:this={deck}
              statements={tasks}
              bind:requestedPosition={() => position, move}
              paused={paused || !!proposed || !!unavailableTurn}
              comparison={{
                method: view.comparisonMethod,
                prompt,
                help,
                instruction: unavailableTurn
                  ? m.participant_comparison_changed()
                  : closed || !access.canVote
                    ? m.participant_comparison_review_hint()
                    : revisiting
                      ? dirty
                        ? m.participant_comparison_edit_hint()
                        : m.participant_comparison_saved_hint()
                      : pairwise
                        ? m.participant_comparison_pairwise_advance()
                        : m.participant_comparison_bws_advance(),
                progressPercent: view.progress,
                advanceMs: comparisonTiming.advanceMs,
                beforeNext,
                backwardDisabled: dirty || reviewPending,
                forwardDisabled:
                  dirty ||
                  reviewPending ||
                  (!unavailableTurn &&
                    !task?.withdrawn &&
                    !isCompleteSelection(selection)) ||
                  busy ||
                  !!proposed ||
                  editing?.phase === "unconfirmed" ||
                  (editing?.phase === "interrupted" && disabled),
                completion: {
                  title: m.participant_comparison_complete(),
                  description: m.participant_comparison_review_hint(),
                  action: view.ranking
                    ? {
                        label: m.participant_comparison_view_my_ranking(),
                        onclick: showRanking,
                      }
                    : undefined,
                },
              }}
            >
              {#snippet card(current: Task, advance: (ready?: boolean) => void)}
                {@const sources = current.set.map((id) =>
                  view.items.find((item) => item.slugId === id),
                )}
                {@const pause = () => {
                  advance(false);
                  if (editing) editing.waiting = false;
                }}
                <!-- Compose only this turn's two to four readings. The radio
                     group, linked reader and report all use the same variant. -->
                {#snippet choices(candidates: Candidate[])}
                  {@const source = sources[candidates.length]}
                  {@const id = current.set[candidates.length]}
                  {#if id && source?.displayContent.status === "available"}
                    <ContributionTranslation
                      {locale}
                      enabled={active && source.identity.kind !== "redacted"}
                      subject={{
                        kind: "ranking_item",
                        conversationSlugId,
                        itemSlugId: id,
                        sourceVersion: source.displayContent.sourceVersion,
                      }}
                      displayContent={source.displayContent}
                    >
                      {#snippet text(content: string, control: Snippet)}
                        {#snippet translation()}
                          <div
                            role="presentation"
                            class="
                              pointer-events-auto w-fit max-w-full wrap-anywhere
                              empty:hidden
                            "
                            onfocusin={pause}
                            onpointerdown={pause}
                          >
                            {@render control()}
                          </div>
                        {/snippet}
                        {@render choices([
                          ...candidates,
                          { id, content, translation },
                        ])}
                      {/snippet}
                    </ContributionTranslation>
                  {:else if unavailableTurn && id}
                    {@const message = source
                      ? m.participant_statement_load_error()
                      : unavailableTurn.deleted.some((item) => item.id === id)
                        ? m.statement_deleted()
                        : m.participant_statement_unavailable()}
                    {@render choices([
                      ...candidates,
                      { id, content: `<em>${encodePlainText(message)}</em>` },
                    ])}
                  {:else if candidates.length === current.set.length}
                    {#snippet header(id: string)}
                      {@const candidate = candidates.find(
                        (item) => item.id === id,
                      )}
                      {#if candidate}{@render detailsHeader(
                          id,
                          candidate.content,
                        )}{/if}
                    {/snippet}
                    <ComparisonChoices
                      method={view.comparisonMethod}
                      {candidates}
                      linkedGathering={view.linkedGathering}
                      detailsHeader={header}
                      disabled={closed
                        ? !canWithdraw
                        : choiceMode === "disabled" || reviewPending}
                      clearOnly={closed || choiceMode === "clear"}
                      {selection}
                      onchange={(choice: BwsSelection) => {
                        if (closed) requestWithdrawal();
                        else choose({ choice, advance });
                      }}
                    />
                    {#if revisiting && !pairwise}
                      <div class="mt-2 flex flex-wrap justify-end gap-2">
                        {#if dirty}
                          <Button
                            variant="neutral"
                            size="control"
                            disabled={reviewPending}
                            onclick={() => {
                              deck?.focusCard();
                              edit = undefined;
                            }}>{m.project_create_cancel()}</Button
                          >
                          <Button
                            variant="solid"
                            size="control"
                            disabled={!isCompleteSelection(selection) ||
                              reviewPending ||
                              choiceMode !== "vote"}
                            onclick={saveChanges}
                            >{m.conversation_settings_save()}</Button
                          >
                        {:else}
                          <Button
                            variant="quiet"
                            size="control"
                            disabled={choiceMode === "disabled" ||
                              reviewPending}
                            onclick={() => {
                              choose({ choice: {}, advance, withdraw: true });
                            }}>{m.participant_comparison_withdraw()}</Button
                          >
                        {/if}
                      </div>
                    {/if}
                  {/if}
                {/snippet}
                {@const needsRetry = sources.some((item) =>
                  item
                    ? item.displayContent.status !== "available"
                    : !unavailableTurn,
                )}
                {#if needsRetry}
                  <Button
                    variant="neutral"
                    loading={query.isFetching}
                    onclick={() => void query.refetch()}
                    >{m.auth_retry()}</Button
                  >
                {/if}
                {#if !needsRetry || unavailableTurn !== undefined}
                  {@render choices([])}
                {/if}
              {/snippet}
            </OneAtATime>
            <VoteConfirmation
              open={!!proposed}
              title={proposed && isCompleteSelection(proposed)
                ? m.participant_comparison_change_title()
                : m.participant_comparison_withdraw_title()}
              description={proposed && !isCompleteSelection(proposed)
                ? m.participant_comparison_withdraw_help()
                : proposedConflicts
                  ? m.participant_comparison_conflicts({
                      count: formatExactAmount(proposedConflicts),
                    })
                  : undefined}
              oncancel={cancelChoice}
              onconfirm={confirmChoice}
            />
            {#if editing?.phase === "interrupted" && !closed && (isCompleteSelection(editing.selection) || editing.task.saved)}
              {@const pending = editing}
              <Button
                variant="neutral"
                {disabled}
                onclick={() => {
                  retryChoice(pending);
                }}>{m.auth_retry()}</Button
              >
            {:else if draft?.phase === "unconfirmed"}
              <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <p role="status">{m.participant_comparison_unknown()}</p>
                <Button variant="neutral" size="control" onclick={resume}
                  >{m.org_check_again()}</Button
                >
              </div>
            {:else if draft?.slow}<p
                role="status"
                class="mt-2 text-sm text-ink-light"
                >{draft.phase === "checking"
                  ? m.participant_comparison_checking()
                  : m.participant_comparison_saving()}</p
              >
            {:else if changed}<p
                role="status"
                class="mt-2 text-sm text-ink-light"
                >{m.participant_comparison_changed()}</p
              >{/if}
          {:else}
            <p
              class="
                rounded-xl border border-sky-lighter bg-sky-white p-5
                text-ink-light
              "
            >
              {m.participant_comparison_not_enough_items()}
            </p>
          {/if}
        {:else if session.identityStatus === "unavailable"}
          <p role="status">{m.auth_session_error()}</p>
        {:else if !query.isError}<ActivitySkeleton view="ballot" />{/if}
        {#if closed && viewerId && session.client}
          {#key viewerId}
            <ClosedVoteWithdrawal
              bind:this={withdrawal}
              method="comparisons"
              enabled={!!ballot?.answerCount}
              {activityTitle}
              client={session.client}
              {viewerId}
              {conversationSlugId}
              onwithdrawn={withdrawn}
              ondenied={reload}
              refresh={() => {
                void query.refetch();
                refresh();
              }}
            />
          {/key}
        {/if}
      {/snippet}
    </ParticipantStatementLayout>
    <LiveMappingComposer
      bind:this={composer}
      method="comparisons"
      {conversationSlugId}
      {viewerId}
      {locale}
      {entry}
      {closed}
      enabled={allowStatements}
      {approvalRequired}
      onpublished={() => {
        void query.refetch();
        void cache.invalidateQueries({
          queryKey: ["contribution-submissions", viewerId, conversationSlugId],
        });
      }}
      {refresh}
    />
  </section>
  {#if !active}
    {#key viewerId}
      <PublishedComparisonReport
        bind:this={comparisonReport}
        scope={reportScope}
        personalBallot={viewerId ? ballot : undefined}
      />
    {/key}
  {/if}
</div>
