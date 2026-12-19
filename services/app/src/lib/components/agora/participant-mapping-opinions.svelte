<script lang="ts">
  import { SvelteMap } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import OneAtATime from "$ui/agora/one-at-a-time.svelte";
  import OpinionCard from "$ui/agora/opinion-card.svelte";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import type { OpinionVoteChoice } from "$ui/agora/view-types.js";
  import Panel from "$ui/shared/panel.svelte";

  import {
    type EditLocalStatement,
    type ParticipantOpinionAction,
    participantStatementActions,
  } from "./participant-opinion-action.js";
  import ParticipantOpinionActionDialog from "./participant-opinion-action-dialog.svelte";
  import {
    oneAtATimeOrder,
    type ParticipantOpinionFilter,
  } from "./participant-opinion-filter.js";
  import type { LocalStatementSubmission } from "./view-types.js";

  interface Item {
    id: string;
    pendingReview?: boolean;
    content: string;
    identity: StatementIdentity;
    edited?: boolean;
  }

  let {
    published,
    localSubmissions,
    editSubmission,
    deleteOpinion,
    activityOpen,
    focusFallback,
    filter,
    votingPresentation,
    paused,
    onboardingRequired,
    allowParticipation,
  }: {
    published: readonly Item[];
    localSubmissions: readonly LocalStatementSubmission[];
    editSubmission: EditLocalStatement;
    deleteOpinion: (id: string) => boolean;
    activityOpen: boolean;
    focusFallback: () => HTMLElement | null | undefined;
    filter: ParticipantOpinionFilter;
    votingPresentation: "list" | "one_at_a_time";
    paused: boolean;
    onboardingRequired: boolean;
    allowParticipation: (opener?: HTMLElement, resume?: () => void) => boolean;
  } = $props();

  const submitted = $derived(
    localSubmissions.map(
      ({ id, plainText, html, edited, identity, pendingReview }) => ({
        id,
        pendingReview,
        content: plainText,
        html,
        edited,
        identity,
      }),
    ),
  );
  const submittedById = $derived(
    new Map(localSubmissions.map((item) => [item.id, item])),
  );
  let action = $state.raw<ParticipantOpinionAction>();

  function actionsFor(item: Item) {
    const local = submittedById.get(item.id);
    return participantStatementActions({
      id: item.id,
      text: item.content,
      local,
      activityOpen,
      allowParticipation,
      mode: "opinion",
      editSubmission,
      remove: deleteOpinion,
      open: (next) => (action = next),
    });
  }
  const localVotes = new SvelteMap<string, OpinionVoteChoice>();
  const positions = $state({ discover: 0, new: 0 });
  const oneAtATimeFilter = $derived(
    oneAtATimeOrder({ votingPresentation, filter }),
  );
  // Submissions are appended after publication. Seeds have no individual
  // timestamps, so keep the published order rather than inventing dates.
  const recentSubmissions = $derived([...submitted].reverse());
  const opinionsById = $derived(
    new Map<string, Item>(
      [...published, ...submitted].map((item) => [item.id, item]),
    ),
  );
  const items = $derived.by(() => {
    switch (filter) {
      case "discover":
      case "new":
        return votingPresentation === "one_at_a_time"
          ? published
          : [
              ...recentSubmissions.filter(
                ({ pendingReview }) => !pendingReview,
              ),
              ...published,
            ];
      case "my_statements":
        return recentSubmissions;
      case "my_votes":
        return Array.from(localVotes.keys())
          .reverse()
          .flatMap((id) => opinionsById.get(id) ?? []);
      case "moderated":
        return [];
    }
  });
</script>

{#snippet opinion(item: Item, advance?: () => void)}
  {@const menu = actionsFor(item)}
  {#snippet actions()}<ParticipantOpinionMenu items={menu} />{/snippet}
  {#if item.pendingReview}
    <Panel appearance="activity">
      <StatementCardHeader
        identity={item.identity}
        edited={item.edited}
        {actions}
      />
      <p class="text-sm text-ink-light">{m.submission_pending()}</p>
      <p>{item.content}</p>
    </Panel>
  {:else}
    <OpinionCard
      text={item.content}
      identity={item.identity}
      edited={item.edited}
      selected={localVotes.get(item.id)}
      disabled={paused}
      onvote={(vote: OpinionVoteChoice) => {
        const { id } = item;
        const apply = () => {
          if (paused || onboardingRequired || item.id !== id) return;
          // Reinsert changed votes to keep the most recent vote last.
          localVotes.delete(id);
          localVotes.set(id, vote);
          advance?.();
        };
        if (!paused && allowParticipation(undefined, apply)) apply();
      }}
      actions={menu.length ? actions : undefined}
    />
  {/if}
{/snippet}

{#if filter === "moderated"}
  <p class="text-sm text-ink-light">{m.polis_filter_empty_moderated()}</p>
{:else if !items.length}
  <p class="text-sm text-ink-light">
    {filter === "my_votes"
      ? m.polis_filter_empty_my_votes()
      : filter === "my_statements"
        ? m.polis_filter_empty_my_opinions()
        : m.participant_voting_no_statements()}
  </p>
{:else if oneAtATimeFilter}
  {#key oneAtATimeFilter}
    {@const ordering = oneAtATimeFilter}
    <OneAtATime
      statements={items}
      statementLabel={(item: Item) => item.content}
      card={opinion}
      bind:requestedPosition={positions[ordering]}
      paused={paused || onboardingRequired || action !== undefined}
    />
  {/key}
{:else}
  <div
    class="
      grid min-w-0 gap-4
      md:gap-6
      compact-ballot:gap-2
    "
  >
    {#each items as item (item.id)}
      {@render opinion(item)}
    {/each}
  </div>
{/if}

{#if oneAtATimeFilter && submitted.some(({ pendingReview }) => !pendingReview)}
  <div class="mt-5">
    <Panel
      title={m.participant_activity_your_statements()}
      appearance="activity"
    >
      <ul class="grid gap-3">
        {#each submitted.filter(({ pendingReview }) => !pendingReview) as item (item.id)}
          <li class="min-w-0">
            <StatementCardHeader identity={item.identity} edited={item.edited}>
              {#snippet actions()}<ParticipantOpinionMenu
                  items={actionsFor(item)}
                />{/snippet}
            </StatementCardHeader>
            <div class="min-w-0"
              ><PrioritizationItemContent content={item.html} /></div
            >
          </li>
        {/each}
      </ul>
    </Panel>
  </div>
{/if}

{#if action}
  {@const request = action}
  {#key request}
    <ParticipantOpinionActionDialog
      action={request}
      onclose={() => {
        if (action === request) action = undefined;
      }}
      returnFocus={() => {
        (request.opener.isConnected ? request.opener : focusFallback())?.focus({
          preventScroll: true,
        });
      }}
    />
  {/key}
{/if}
