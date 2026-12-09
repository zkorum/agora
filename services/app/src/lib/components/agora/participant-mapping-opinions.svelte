<script lang="ts">
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import type { SampleMappingParticipation } from "#lib/api/agora/projects.js";
  import type { OpinionReportTarget } from "#lib/api/opinion-report.js";
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import type { PolisVotes } from "$logic/agora/polis-analysis.js";
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import OpinionCard from "$ui/agora/opinion-card.svelte";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import StatementDeck from "$ui/agora/statement-deck.svelte";
  import type { OpinionVoteChoice } from "$ui/agora/view-types.js";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import {
    type EditLocalStatement,
    type ParticipantOpinionAction,
    participantStatementActions,
  } from "./participant-opinion-action.js";
  import ParticipantOpinionActionDialog from "./participant-opinion-action-dialog.svelte";
  import {
    participantOpinionDeckOrder,
    type ParticipantOpinionFilter,
    recentlyVotedOpinions,
  } from "./participant-opinion-filter.js";
  import type { LocalStatementSubmission } from "./view-types.js";

  interface Item {
    id: string;
    content: string;
    identity: StatementIdentity;
    edited?: boolean;
    votes?: PolisVotes;
  }

  let {
    published,
    localSubmissions,
    editSubmission,
    deleteOpinion,
    activityOpen,
    reportTarget,
    shareHref,
    focusFallback,
    sampleParticipation,
    history = [],
    filter,
    display,
    paused,
    onboardingRequired,
    allowParticipation,
    onVoteSaved,
  }: {
    published: readonly Item[];
    localSubmissions: readonly LocalStatementSubmission[];
    editSubmission: EditLocalStatement;
    deleteOpinion: (id: string) => boolean;
    activityOpen: boolean;
    reportTarget?: (id: string) => OpinionReportTarget | undefined;
    shareHref?: (item: Item) => string | undefined;
    focusFallback: () => HTMLElement | null | undefined;
    sampleParticipation?: SampleMappingParticipation;
    history?: readonly { id: string; text: string }[];
    filter: ParticipantOpinionFilter;
    display: "feed" | "deck";
    paused: boolean;
    onboardingRequired: boolean;
    allowParticipation: (opener?: HTMLElement, resume?: () => void) => boolean;
    onVoteSaved?: () => void;
  } = $props();

  const submitted = $derived(
    localSubmissions.map(({ id, plainText, html, edited, identity }) => ({
      id,
      content: plainText,
      html,
      edited,
      identity,
    })),
  );
  const submittedById = $derived(
    new Map(localSubmissions.map((item) => [item.id, item])),
  );
  const reported = new SvelteSet<string>();
  let action = $state.raw<ParticipantOpinionAction>();

  function ownsPublishedOpinion(item: Item) {
    return (
      item.identity.kind === "submitted" &&
      sampleParticipation?.authoredOpinionIds.has(item.id) === true
    );
  }
  function actionsFor(item: Item) {
    const local = submittedById.get(item.id);
    const ownsPublished = ownsPublishedOpinion(item);
    const report =
      !local && !ownsPublished && !reported.has(item.id)
        ? reportTarget?.(item.id)
        : undefined;
    const href = browser && !local ? shareHref?.(item) : undefined;
    const link = href
      ? new URL(
          `${href}#statement-${encodeURIComponent(item.id)}`,
          location.origin,
        )
      : undefined;
    const items = participantStatementActions({
      id: item.id,
      text: item.content,
      local,
      ownsPublished,
      activityOpen,
      allowParticipation,
      mode: "opinion",
      editSubmission,
      remove: deleteOpinion,
      report,
      onreported: () => reported.add(item.id),
      open: (next) => (action = next),
    });
    if (link) items.unshift({ kind: "copy", link: link.href });
    return items;
  }
  // The participant preview arrives after hydration, too late for native
  // fragment scrolling on an initial visit. Subsequent links use the same ID.
  function revealLinkedCard(node: HTMLElement) {
    if (!location.hash.startsWith("#statement-")) return;
    try {
      if (decodeURIComponent(location.hash.slice(1)) !== node.id) return;
    } catch {
      return; // A malformed incoming fragment isn't a statement link.
    }
    node.focus({ preventScroll: true });
    // At first mount, the height of the sticky filter bar isn't measured yet.
    node.scrollIntoView({ block: "center" });
  }
  // The participant session and activity route own the lifetime of these votes.
  const localVotes = new SvelteMap<string, OpinionVoteChoice>();
  function sampleVote(item: Item) {
    return item.votes ? sampleParticipation?.votes.get(item.id) : undefined;
  }
  const positions = $state({ discover: 0, new: 0 });
  const deckFilter = $derived(participantOpinionDeckOrder({ display, filter }));
  const voteChoices = $derived([
    { choice: "disagree", label: m.authoring_disagree() },
    { choice: "pass", label: m.authoring_unsure() },
    { choice: "agree", label: m.authoring_agree() },
  ] as const);

  function publishedVoteCount({ votes }: Item) {
    return votes ? votes.agree + votes.disagree + votes.pass : 0;
  }
  // Give less-heard statements a turn. Local votes must not reorder the card
  // under the pointer or invalidate an already offered deck.
  const discovery = $derived(
    [...published].sort(
      (a, b) => publishedVoteCount(a) - publishedVoteCount(b),
    ),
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
        return display === "deck"
          ? discovery
          : [...recentSubmissions, ...discovery];
      case "new":
        return display === "deck"
          ? published
          : [...recentSubmissions, ...published];
      case "my_statements":
        return [
          ...recentSubmissions,
          ...published.filter(ownsPublishedOpinion),
        ];
      case "my_votes":
        return recentlyVotedOpinions({
          sampleVotes: sampleParticipation?.votes,
          localVotes,
          opinionsById,
        });
      case "moderated":
        return [];
    }
  });

  function voteBreakdown(item: Item) {
    const snapshot = item.votes;
    if (!snapshot) return undefined;
    // Sample votes are already counted in the published snapshot.
    const previous = sampleVote(item);
    const selected = localVotes.get(item.id) ?? previous;
    if (!selected) return undefined;
    const total =
      snapshot.agree +
      snapshot.disagree +
      snapshot.pass +
      Number(previous === undefined);
    const breakdown = voteChoices.map(({ choice, label }) => {
      const count =
        snapshot[choice] -
        Number(previous === choice) +
        Number(selected === choice);
      return {
        choice,
        label,
        count,
        percentage: Math.floor((100 * count) / total),
      };
    });
    // Distribute the remaining points without changing the displayed order.
    const extra =
      100 - breakdown.reduce((sum, vote) => sum + vote.percentage, 0);
    const remainder = ({ count }: { count: number }) => (count * 100) % total;
    for (const vote of [...breakdown]
      .sort((a, b) => remainder(b) - remainder(a))
      .slice(0, extra))
      vote.percentage++;
    return breakdown;
  }
</script>

{#snippet opinion(item: Item, advance?: () => void)}
  {@const menu = actionsFor(item)}
  {#snippet actions()}<ParticipantOpinionMenu items={menu} />{/snippet}
  <OpinionCard
    text={item.content}
    identity={item.identity}
    edited={item.edited}
    selected={localVotes.get(item.id) ?? sampleVote(item)}
    voteBreakdown={voteBreakdown(item)}
    disabled={paused}
    onvote={(vote: OpinionVoteChoice) => {
      if (paused || !allowParticipation()) return;
      // Map insertion order records vote recency, including changes to an
      // earlier answer. No clocks or timestamp ties are involved.
      localVotes.delete(item.id);
      localVotes.set(item.id, vote);
      onVoteSaved?.();
      advance?.();
    }}
    actions={menu.length ? actions : undefined}
  />
{/snippet}

{#if filter === "moderated"}
  <div class="grid min-w-0 gap-3">
    {#each history as opinion (opinion.id)}
      <article class="rounded-xl border border-sky-lighter bg-sky-white p-4">
        <p class="mb-1 text-xs font-medium text-ink-light"
          >{m.moderation_moderated()}</p
        >
        <ExpandableText
          class="text-statement text-ink-base"
          text={opinion.text}
        />
      </article>
    {:else}
      <p class="text-sm text-ink-light">{m.polis_filter_empty_moderated()}</p>
    {/each}
  </div>
{:else if !items.length}
  <p class="text-sm text-ink-light">
    {filter === "my_votes"
      ? m.polis_filter_empty_my_votes()
      : filter === "my_statements"
        ? m.polis_filter_empty_my_opinions()
        : m.participant_voting_no_statements()}
  </p>
{:else if deckFilter}
  {#key deckFilter}
    {@const ordering = deckFilter}
    <StatementDeck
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
      <div
        id={shareHref ? `statement-${item.id}` : undefined}
        tabindex="-1"
        {@attach shareHref && revealLinkedCard}
      >
        {@render opinion(item)}
      </div>
    {/each}
  </div>
{/if}

{#if deckFilter && localSubmissions.length}
  <div class="mt-5">
    <Panel
      title={m.participant_activity_your_statements()}
      appearance="activity"
    >
      <ul class="grid gap-3">
        {#each submitted as item (item.id)}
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
