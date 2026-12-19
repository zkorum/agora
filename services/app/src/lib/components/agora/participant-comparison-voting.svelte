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
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";

  import type {
    ComparisonAnswer,
    RankingMode,
  } from "../../../../../shared/src/types/zod.js";
  import type { ParticipantComparisonFilter } from "./participant-comparison-filter.js";
  import {
    type EditLocalStatement,
    type ParticipantOpinionAction,
    participantStatementActions,
  } from "./participant-opinion-action.js";
  import ParticipantOpinionActionDialog from "./participant-opinion-action-dialog.svelte";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import type { LocalStatementSubmission } from "./view-types.js";

  interface OfferedTask {
    id: string;
    candidates: readonly PrioritizationAnalysisItem[];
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
    const correction: { choice?: BwsSelection } = {};
    const ballot = $state({
      session,
      tasks,
      rounds,
      draft,
      step: session.initialStep,
      position: 0,
      correction,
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
  const correction = $derived(comparison.correction.choice);
  const selection = $derived(correction ?? committed ?? comparison.draft);
  const discardCount = $derived(
    comparison.rounds.length - comparison.position - 1,
  );
  const cancelId = $props.id();
  let correctionTrigger: HTMLElement | undefined;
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
      : m.participant_comparison_bws_advance(),
  );

  const forwardDisabled = $derived(
    !!correction ||
      (!committed && (advancePaused || !isCompleteSelection(selection))),
  );

  async function resolveCorrection(accept: boolean) {
    if (!correction || (accept && advancePaused)) return;
    const choice = correction;
    comparison.correction.choice = undefined;
    if (accept) {
      revise(choice);
      if (isCompleteSelection(choice)) moveComparison(comparison.position + 1);
    }
    await tick();
    if (correctionTrigger?.isConnected) correctionTrigger.focus();
    else participant?.focusFallback()?.focus();
  }

  async function updateChoice({
    task,
    choice,
    advance,
  }: {
    task: OfferedTask;
    choice: BwsSelection;
    advance: (ready: boolean) => void;
  }) {
    if (advancePaused || correction || currentTask !== task) return;
    const { best, worst } = choice;
    if (best === selection.best && worst === selection.worst) return;
    if (committed && discardCount > 0) {
      // Replaying the session drops later answers. Don't touch the ranking,
      // saved choices or unfinished frontier until the participant confirms.
      advance(false);
      const active = document.activeElement;
      correctionTrigger = active instanceof HTMLElement ? active : undefined;
      comparison.correction.choice = { best, worst };
      await tick();
      document.getElementById(cancelId)?.focus();
      return;
    }
    revise({ best, worst });
    advance(isCompleteSelection(choice));
  }

  function revise(choice: BwsSelection) {
    if (committed) {
      // Only a revision invalidates committed comparisons and later offers.
      const { position } = comparison;
      const rounds = comparison.rounds.slice(0, position);
      comparison.session = createParticipantComparisonSession({
        method,
        items,
        rounds,
      });
      comparison.rounds = rounds;
      comparison.tasks.length = position + 1;
      comparison.step = comparison.session.initialStep;
    }
    comparison.draft = choice;
  }

  function moveComparison(position: number) {
    comparison.correction.choice = undefined;
    if (position === comparison.position + 1 && currentTask && !committed) {
      // Commit only at the frontier. Reviewing existing offers or cancelling
      // a countdown must not apply the same comparison twice.
      if (advancePaused || !isCompleteSelection(selection)) return;
      const round: ComparisonAnswer = {
        set: currentTask.candidates.map(({ id }) => id),
        best: selection.best,
        worst: selection.worst,
      };
      const step = comparison.session.advance(round);
      comparison.rounds.push(round);
      comparison.draft = {};
      if (step.nextTask) comparison.tasks.push(step.nextTask);
      comparison.step = step;
    }
    comparison.position = position;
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
      statements={comparison.tasks}
      bind:requestedPosition={() => comparison.position, moveComparison}
      comparison={{
        method,
        prompt,
        instruction,
        help: participant ? comparisonHelp : undefined,
        forwardDisabled,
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
          disabled={paused || !!correction}
          onchange={(choice: BwsSelection, trigger?: HTMLInputElement) => {
            const change = { task, choice, advance };
            const apply = () => void updateChoice(change);
            if (!participant || participant.allowParticipation(trigger, apply))
              apply();
          }}
        />
      {/snippet}
    </OneAtATime>
    {#if correction}
      <div
        class="
          mt-4 flex min-w-0 flex-wrap items-center gap-2
          compact-ballot:mt-2
        "
      >
        <p role="status" class="basis-full text-sm wrap-anywhere">
          {m.participant_comparison_discard({
            count: formatExactAmount(discardCount),
          })}
        </p>
        <ConfirmationActions
          {cancelId}
          cancelLabel={m.project_create_cancel()}
          confirmLabel={m.participant_comparison_change()}
          confirmDisabled={advancePaused}
          oncancel={() => void resolveCorrection(false)}
          onconfirm={() => void resolveCorrection(true)}
        />
      </div>
    {/if}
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
