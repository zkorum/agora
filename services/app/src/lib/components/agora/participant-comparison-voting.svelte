<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { isCompleteSelection } from "$logic/agora/comparison-turn.js";
  import { createParticipantComparisonSession } from "$logic/agora/participant-comparison-tasks.js";
  import type { PrioritizationAnalysisItem } from "$logic/agora/prioritization-analysis.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ComparisonChoices from "$ui/agora/comparison-choices.svelte";
  import OneAtATime from "$ui/agora/one-at-a-time.svelte";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import StatementCard from "$ui/agora/statement-card.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import type {
    BwsSelection,
    ParticipationCompletion,
  } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";

  import type {
    ComparisonAnswer,
    RankingMode,
  } from "../../../../../shared/src/types/zod.js";
  import { planComparisonEdit } from "../../../../../shared/src/utils/comparisonRevision.js";
  import type { ParticipantComparisonFilter } from "./participant-comparison-filter.js";
  import {
    type EditLocalStatement,
    type ParticipantOpinionAction,
    participantStatementActions,
  } from "./participant-opinion-action.js";
  import ParticipantOpinionActionDialog from "./participant-opinion-action-dialog.svelte";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import type { LocalStatementSubmission } from "./view-types.js";
  import VoteConfirmation from "./vote-confirmation.svelte";

  interface OfferedTask {
    id: string;
    candidates: readonly PrioritizationAnalysisItem[];
  }

  type Advance = (ready: boolean) => void;
  interface Revision {
    answer: ComparisonAnswer | null;
    plan: ReturnType<typeof planComparisonEdit>;
  }

  let {
    method,
    items,
    paused,
    participation,
    completion,
    emptyBallot,
    allowExternalLinks = true,
  }: {
    method: RankingMode;
    items: readonly (PrioritizationAnalysisItem & {
      identity: StatementIdentity;
    })[];
    paused: boolean;
    participation:
      | { kind: "practice" }
      | {
          kind: "participant";
          filter: ParticipantComparisonFilter;
          submissions: readonly LocalStatementSubmission[];
          editSubmission: EditLocalStatement;
          deleteStatement: (id: string) => boolean;
          activityOpen: boolean;
          focusFallback: () => HTMLElement | null | undefined;
          linkedResponses: boolean;
          onboardingRequired: boolean;
          allowParticipation: (
            trigger?: HTMLElement,
            resume?: () => void,
          ) => boolean;
        };
    completion: ParticipationCompletion;
    emptyBallot?: Snippet;
    allowExternalLinks?: boolean;
  } = $props();
  const participant = $derived(
    participation.kind === "participant" ? participation : undefined,
  );
  const prompt = $derived(
    method === "pairwise"
      ? m.participant_comparison_pairwise_prompt()
      : m.participant_comparison_bws_prompt(),
  );
  const comparison = $derived.by(() => {
    const session = createParticipantComparisonSession({ method, items });
    const { nextTask } = session.initialStep;
    const tasks: OfferedTask[] = nextTask ? [nextTask] : [];
    const rounds: ComparisonAnswer[] = [];
    const draft: BwsSelection = {};
    const review: { draft?: BwsSelection; pending?: Revision } = {};
    const ballot = $state({
      session,
      tasks,
      rounds,
      draft,
      step: session.initialStep,
      position: 0,
      fresh: true,
      review,
    });
    return ballot;
  });
  export function getPersonalRanking() {
    return comparison.step.ranking;
  }
  const currentTask = $derived(
    comparison.position < comparison.tasks.length
      ? comparison.tasks[comparison.position]
      : undefined,
  );
  const committed = $derived(
    comparison.position < comparison.rounds.length
      ? comparison.rounds[comparison.position]
      : undefined,
  );
  const pending = $derived(comparison.review.pending);
  const reviewingBws = $derived(
    method === "bws" && !!committed && !comparison.fresh,
  );
  const dirty = $derived(comparison.review.draft !== undefined);
  const selection = $derived(
    comparison.review.draft ?? committed ?? comparison.draft,
  );
  const submittedById = $derived(
    new Map(participant?.submissions.map((item) => [item.id, item])),
  );
  const publishedById = $derived(new Map(items.map((item) => [item.id, item])));
  let action = $state.raw<ParticipantOpinionAction>();
  let actionReader: HTMLElement | null = null;
  function actionsFor(id: string) {
    if (!participant) return [];
    const local = submittedById.get(id);
    if (!local) return [];
    return participantStatementActions({
      id,
      local,
      text: local.plainText,
      mode: "ranking_item",
      activityOpen: participant.activityOpen,
      allowParticipation: participant.allowParticipation,
      editSubmission: participant.editSubmission,
      remove: participant.deleteStatement,
      open: (next) => {
        actionReader = next.opener.closest('[role="dialog"]');
        action = next;
      },
    });
  }
  let helpOpen = $state(false);
  const advancePaused = $derived(
    paused ||
      (participant?.onboardingRequired ?? false) ||
      helpOpen ||
      action !== undefined,
  );
  const instruction = $derived(
    method === "pairwise"
      ? m.participant_comparison_pairwise_advance()
      : dirty
        ? m.participant_comparison_edit_hint()
        : reviewingBws
          ? m.participant_comparison_saved_hint()
          : m.participant_comparison_bws_advance(),
  );

  let deck = $state.raw<{
    advanceSaved: () => void;
    focusCard: () => void;
  }>();

  async function applyRevision({ answer, plan }: Revision) {
    if (advancePaused) return;
    const { position, tasks, rounds } = comparison;
    const discarded = new Set(plan.discardedPositions);
    const retained = rounds.flatMap((round, index) => {
      if (index === position) return answer ? [answer] : [];
      return discarded.has(index) ? [] : [round];
    });
    const session = createParticipantComparisonSession({
      method,
      items,
      rounds: retained,
    });
    const step = session.initialStep;
    const offers = tasks.filter(
      (_, index) =>
        index < rounds.length &&
        !discarded.has(index) &&
        (index !== position || answer !== null),
    );
    if (step.nextTask) offers.push(step.nextTask);
    if (step.nextTask?.id !== tasks[rounds.length]?.id) comparison.draft = {};
    comparison.review = {};
    comparison.session = session;
    comparison.rounds = retained;
    comparison.tasks = offers;
    comparison.step = step;
    moveComparison(plan.position);
    if (!answer) return;
    const savedTask = currentTask;
    await tick();
    if (currentTask === savedTask) deck?.advanceSaved();
  }

  function revise(choice: BwsSelection) {
    if (!committed || pending || advancePaused) return;
    const answer = isCompleteSelection(choice)
      ? { set: committed.set, best: choice.best, worst: choice.worst }
      : null;
    const plan = planComparisonEdit({
      items: items.map(({ id }) => id),
      history: comparison.rounds.map((answer, position) => ({
        answer,
        position,
      })),
      position: comparison.position,
      answer,
    });
    const revision = { answer, plan };
    if (!answer || method === "pairwise" || plan.discardedPositions.length)
      comparison.review.pending = revision;
    else void applyRevision(revision);
  }

  function updateChoice({
    task,
    choice,
    advance,
  }: {
    task: OfferedTask;
    choice: BwsSelection;
    advance: Advance;
  }) {
    if (advancePaused || pending || currentTask !== task) return;
    const { best, worst } = choice;
    if (best === selection.best && worst === selection.worst) return;
    advance(false);
    if (committed && !comparison.fresh) {
      if (method === "pairwise") revise(choice);
      else
        comparison.review.draft =
          best === committed.best && worst === committed.worst
            ? undefined
            : choice;
      return;
    }
    if (committed) {
      comparison.rounds.pop();
      comparison.tasks.length = comparison.position + 1;
      comparison.session = createParticipantComparisonSession({
        method,
        items,
        rounds: comparison.rounds,
      });
      comparison.step = comparison.session.initialStep;
    }
    if (!isCompleteSelection(choice)) {
      comparison.draft = choice;
      return;
    }
    const round = {
      set: task.candidates.map(({ id }) => id),
      best: choice.best,
      worst: choice.worst,
    };
    const step = comparison.session.advance(round);
    comparison.rounds.push(round);
    comparison.draft = {};
    if (step.nextTask) comparison.tasks.push(step.nextTask);
    comparison.step = step;
    advance(true);
  }

  function moveComparison(position: number) {
    comparison.position = position;
    comparison.fresh = position === comparison.rounds.length;
  }
</script>

{#snippet comparisonHelp()}
  <PrioritizationHelp
    topic="participation"
    {method}
    {allowExternalLinks}
    bind:open={helpOpen}
  />
{/snippet}

{#snippet readerHeader(id: string)}
  {@const item = publishedById.get(id)}
  {#if item}
    {@const menu = actionsFor(id)}
    {#snippet actions()}<ParticipantOpinionMenu items={menu} />{/snippet}
    <div class="pe-3 pt-1">
      <StatementCardHeader
        identity={item.identity}
        actions={menu.length ? actions : undefined}
      />
    </div>
  {/if}
{/snippet}

{#key comparison}
  {#if participant?.filter === "my_statements"}
    {#if participant.submissions.length}
      <ul
        aria-label={m.polis_filter_my_opinions()}
        class="
          grid min-w-0 gap-4
          md:gap-6
          compact-ballot:gap-2
        "
      >
        {#each [...participant.submissions].reverse() as item (item.id)}
          <li class="min-w-0">
            <StatementCard identity={item.identity} edited={item.edited}>
              {#if item.pendingReview}<p class="text-sm text-ink-light"
                  >{m.submission_pending()}</p
                >{/if}
              {#snippet actions()}<ParticipantOpinionMenu
                  items={actionsFor(item.id)}
                />{/snippet}
              <PrioritizationItemContent content={item.html} lines={10} />
            </StatementCard>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-sm text-ink-light">{m.polis_filter_empty_my_opinions()}</p>
    {/if}
  {:else if comparison.tasks.length}
    <OneAtATime
      bind:this={deck}
      statements={comparison.tasks}
      bind:requestedPosition={() => comparison.position, moveComparison}
      comparison={{
        method,
        prompt,
        instruction,
        help: participant ? comparisonHelp : undefined,
        backwardDisabled: dirty || !!pending,
        forwardDisabled: dirty || !!pending || !committed,
        progressPercent: comparison.step.progressPercent,
        completion,
      }}
      paused={advancePaused}
    >
      {#snippet card(task: OfferedTask, advance: (ready?: boolean) => void)}
        <ComparisonChoices
          {method}
          candidates={task.candidates}
          {selection}
          linkedGathering={!!participant?.linkedResponses}
          detailsHeader={participant ? readerHeader : undefined}
          disabled={paused || !!pending}
          onchange={(choice: BwsSelection, trigger?: HTMLInputElement) => {
            const change = { task, choice, advance };
            const apply = () => {
              updateChoice(change);
            };
            if (!participant || participant.allowParticipation(trigger, apply))
              apply();
          }}
        />
        {#if reviewingBws}
          <div class="mt-2 flex flex-wrap justify-end gap-2">
            {#if dirty}
              <Button
                variant="neutral"
                size="control"
                onclick={() => {
                  deck?.focusCard();
                  comparison.review.draft = undefined;
                }}>{m.project_create_cancel()}</Button
              >
              <Button
                variant="solid"
                size="control"
                disabled={advancePaused || !isCompleteSelection(selection)}
                onclick={() => {
                  revise(selection);
                  if (!pending) deck?.focusCard();
                }}>{m.conversation_settings_save()}</Button
              >
            {:else}
              <Button
                variant="quiet"
                size="control"
                disabled={advancePaused}
                onclick={() => {
                  advance(false);
                  revise({});
                }}>{m.participant_comparison_withdraw()}</Button
              >
            {/if}
          </div>
        {/if}
      {/snippet}
    </OneAtATime>
    <VoteConfirmation
      open={!!pending}
      title={pending?.answer
        ? m.participant_comparison_change_title()
        : m.participant_comparison_withdraw_title()}
      description={pending?.plan.discardedPositions.length
        ? m.participant_comparison_conflicts({
            count: formatExactAmount(pending.plan.discardedPositions.length),
          })
        : pending?.answer
          ? undefined
          : m.participant_comparison_withdraw_help()}
      failed={advancePaused}
      oncancel={() => (comparison.review.pending = undefined)}
      onconfirm={() => {
        if (pending) void applyRevision(pending);
      }}
    />
  {:else if emptyBallot}
    {@render emptyBallot()}
  {:else}
    <p
      class="
        rounded-xl border border-sky-lighter bg-sky-white p-5 text-ink-light
      "
    >
      {m.participant_comparison_not_enough_items()}
    </p>
  {/if}
{/key}

{#if action}
  {@const request = action}
  {#key request}
    <ParticipantOpinionActionDialog
      action={request}
      onclose={() => {
        if (action === request) action = undefined;
      }}
      returnFocus={() => {
        const target = request.opener.isConnected
          ? request.opener
          : actionReader?.isConnected
            ? actionReader
            : participant?.focusFallback();
        target?.focus({ preventScroll: true });
      }}
    />
  {/key}
{/if}
