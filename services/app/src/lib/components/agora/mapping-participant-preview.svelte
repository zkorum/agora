<script lang="ts">
  import type { StatementIdentity } from "$logic/agora/statement-identity.js";
  import OpinionCard from "$ui/agora/opinion-card.svelte";
  import StatementDeck from "$ui/agora/statement-deck.svelte";
  import type { OpinionVoteChoice } from "$ui/agora/view-types.js";

  import type { ParticipationSettings } from "./conversation-settings.js";

  interface Statement {
    id: string;
    title: string;
    identity: StatementIdentity;
  }
  let {
    statements,
    display,
    paused = false,
  }: {
    statements: readonly Statement[];
    display: Extract<ParticipationSettings, { kind: "polis" }>["display"];
    paused?: boolean;
  } = $props();
  let votes = $state<Partial<Record<string, OpinionVoteChoice>>>({});
</script>

{#snippet card(statement: Statement, afterVote?: () => void)}
  <OpinionCard
    text={statement.title}
    identity={statement.identity}
    selected={votes[statement.id]}
    onvote={(vote: OpinionVoteChoice) => {
      votes[statement.id] = vote;
      afterVote?.();
    }}
  />
{/snippet}

{#if display === "deck"}
  <StatementDeck {statements} {card} {paused} />
{:else}
  <div
    class="
      grid min-w-0 gap-4
      @md:gap-6
    "
  >
    {#each statements as statement (statement.id)}
      {@render card(statement)}
    {/each}
  </div>
{/if}
