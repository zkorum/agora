<script lang="ts">
  import OpinionCardBody from "./opinion-card-body.svelte";
  import OpinionVoteBar from "./opinion-vote-bar.svelte";
  import OpinionVoteControls from "./opinion-vote-controls.svelte";
  import StatementCard from "./statement-card.svelte";
  import type { OpinionCardProps } from "./view-types.js";

  let {
    text,
    identity,
    edited,
    selected,
    onvote,
    activation = "select",
    disabled = false,
    voteBreakdown,
    visibilityNotice,
    actions,
  }: OpinionCardProps & { activation?: "select" | "toggle" } = $props();
  const voting = $derived(onvote !== undefined && !visibilityNotice);
</script>

<StatementCard {identity} {edited} {actions} compactBallot={voting}>
  <OpinionCardBody {text} {voting} />
  {#if visibilityNotice}<p
      class="rounded-lg bg-sky-lightest p-3 text-sm text-ink-light"
    >
      {visibilityNotice === "pending"
        ? "Awaiting review · not visible to participants"
        : "Hidden from participants"}
    </p>
  {:else}
    {#if onvote !== undefined || voteBreakdown === undefined}<OpinionVoteControls
        label={text}
        {activation}
        {selected}
        {onvote}
        {disabled}
      />{/if}
    {#if voteBreakdown}<OpinionVoteBar
        {voteBreakdown}
        aligned={onvote !== undefined}
      />{/if}
  {/if}
</StatementCard>
