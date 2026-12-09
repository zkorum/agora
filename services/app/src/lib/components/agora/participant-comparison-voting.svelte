<script lang="ts">
  import type { Snippet } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import type { OpinionReportTarget } from "#lib/api/opinion-report.js";
  import * as m from "#lib/paraglide/messages.js";
  import { createParticipantComparisonSession } from "$logic/agora/participant-comparison-tasks.js";
  import type { PrioritizationAnalysisItem } from "$logic/agora/prioritization-analysis.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import BwsChoice from "$ui/agora/bws-choice.svelte";
  import ChoiceGroup from "$ui/agora/choice-group.svelte";
  import GatheringResponseReader from "$ui/agora/gathering-response-reader.svelte";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import StatementCard from "$ui/agora/statement-card.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import StatementDeck from "$ui/agora/statement-deck.svelte";
  import type {
    BwsSelection,
    ParticipationCompletion,
  } from "$ui/agora/view-types.js";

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
          reportTarget?: (
            id: string,
          ) => Extract<OpinionReportTarget, { kind: "demo" }> | undefined;
          focusFallback: () => HTMLElement | null | undefined;
          linkedResponses: boolean;
          onboardingRequired: boolean;
          allowParticipation: (
            trigger?: HTMLElement,
            resume?: () => void,
          ) => boolean;
          onRoundSaved?: () => void;
        };
    completion: ParticipationCompletion;
    emptyBallot?: Snippet;
    allowExternalLinks?: boolean;
  } = $props();
  const participant = $derived(
    participation.kind === "participant" ? participation : undefined,
  );
  const linkedResponses = $derived(participant?.linkedResponses);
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
    const reader: { id?: string; opener?: HTMLElement } = {};
    const ballot = $state({
      session,
      tasks,
      rounds,
      draft,
      step: session.initialStep,
      position: 0,
      reader,
    });
    return ballot;
  });
  export function getPersonalRanking() {
    return comparison.step.ranking;
  }
  const choiceLabel = $derived(
    linkedResponses
      ? m.participant_comparison_choose_response()
      : m.participant_comparison_choose(),
  );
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
  const selection = $derived(committed ?? comparison.draft);
  const submittedById = $derived(
    new Map(participant?.submissions.map((item) => [item.id, item])),
  );
  const publishedById = $derived(new Map(items.map((item) => [item.id, item])));
  const reported = new SvelteSet<string>();
  let action = $state.raw<ParticipantOpinionAction>();
  let actionReader: HTMLElement | null = null;
  function actionsFor(id: string) {
    if (!participant) return [];
    const local = submittedById.get(id);
    const report =
      !local && !reported.has(id) ? participant.reportTarget?.(id) : undefined;
    if (!local && !report) return [];
    const published = report && publishedById.get(id);
    const text =
      local?.plainText ??
      (published && prioritizationItemText(published.content));
    if (text === undefined) return [];
    return participantStatementActions({
      id,
      local,
      ownsPublished: false,
      text,
      mode: "ranking_item",
      activityOpen: participant.activityOpen,
      allowParticipation: participant.allowParticipation,
      editSubmission: participant.editSubmission,
      remove: participant.deleteStatement,
      report,
      onreported: () => reported.add(id),
      open: (next) => {
        actionReader = next.opener.closest('[role="dialog"]');
        action = next;
      },
    });
  }
  let helpOpen = $state(false);
  const deckPaused = $derived(
    paused ||
      (participant?.onboardingRequired ?? false) ||
      helpOpen ||
      action !== undefined ||
      comparison.reader.id !== undefined,
  );
  const instruction = $derived(
    method === "pairwise"
      ? m.participant_comparison_pairwise_advance()
      : m.participant_comparison_bws_advance(),
  );

  const forwardDisabled = $derived(
    !committed && (deckPaused || !isComplete(selection)),
  );

  function isComplete(choice: BwsSelection): choice is Required<BwsSelection> {
    const { best, worst } = choice;
    return best !== undefined && worst !== undefined && best !== worst;
  }

  function updateChoice({
    task,
    choice,
    advance,
  }: {
    task: OfferedTask;
    choice: BwsSelection;
    advance: (ready: boolean) => void;
  }) {
    if (deckPaused || currentTask !== task) return;
    const { best, worst } = choice;
    if (best === selection.best && worst === selection.worst) return;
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
    comparison.draft = { best, worst };
    advance(isComplete(choice));
  }

  function moveComparison(position: number) {
    if (position === comparison.position + 1 && currentTask && !committed) {
      // Commit only at the frontier. Reviewing existing offers or cancelling
      // a countdown must not apply the same comparison twice.
      if (deckPaused || !isComplete(selection)) return;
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
      participant?.onRoundSaved?.();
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
    <StatementDeck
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
      paused={deckPaused}
    >
      {#snippet card(task: OfferedTask, advance: (ready?: boolean) => void)}
        {@const options = task.candidates.map(({ id, content }) => ({
          value: id,
          content,
          label: choiceLabel,
        }))}
        {#if method === "pairwise"}
          <ChoiceGroup
            label={prompt}
            items={options}
            selected={selection.best}
            detailsHeader={participant && !linkedResponses
              ? readerHeader
              : undefined}
            onread={linkedResponses
              ? ({ value, opener }: { value: string; opener: HTMLElement }) => {
                  comparison.reader.opener = opener;
                  comparison.reader.id = value;
                }
              : undefined}
            disabled={paused}
            onselect={(value: string | undefined) => {
              if (participant && !participant.allowParticipation()) return;
              if (value === undefined) {
                updateChoice({ task, choice: {}, advance });
                return;
              }
              const other = task.candidates.find((item) => item.id !== value);
              if (other)
                updateChoice({
                  task,
                  choice: { best: value, worst: other.id },
                  advance,
                });
            }}
          />
        {:else}
          <BwsChoice
            items={options}
            {selection}
            detailsHeader={participant ? readerHeader : undefined}
            beforeChange={participant?.allowParticipation}
            disabled={paused}
            onchange={(choice: BwsSelection) => {
              updateChoice({ task, choice, advance });
            }}
          />
        {/if}
      {/snippet}
    </StatementDeck>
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

  {#if linkedResponses && method === "pairwise" && participant?.filter === "voting"}
    <GatheringResponseReader
      rows={currentTask?.candidates ?? []}
      bind:readingId={comparison.reader.id}
      focusTarget={() => comparison.reader.opener}
    >
      {#snippet children(item: PrioritizationAnalysisItem)}
        {@render readerHeader(item.id)}
        <PrioritizationItemContent voting content={item.content} />
      {/snippet}
    </GatheringResponseReader>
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
        // A report removes its menu. Keep the participant inside the open
        // reader; deleting the whole statement instead returns to its tab.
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
