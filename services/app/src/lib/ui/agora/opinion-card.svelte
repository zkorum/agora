<script lang="ts">
  import ExpandableText from "$ui/shared/expandable-text.svelte";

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
    disabled = false,
    voteBreakdown,
    visibilityNotice,
    actions,
  }: OpinionCardProps = $props();
  const voting = $derived(onvote !== undefined && !visibilityNotice);
</script>

<StatementCard {identity} {edited} {actions} compactBallot={voting}>
  <ExpandableText
    class={voting
      ? `
        mb-4 text-statement text-ink-base
        compact-ballot:mb-2
        compact-ballot:@3xs/statement-card:[--preview-lines:5]
      `
      : "mb-4 text-statement text-ink-base"}
    contentClass={voting
      ? "text-statement-vote compact-ballot:text-base/snug"
      : undefined}
    toggleClass={voting
      ? "compact-ballot:mt-0 compact-ballot:min-h-11"
      : undefined}
    {text}
  />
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
