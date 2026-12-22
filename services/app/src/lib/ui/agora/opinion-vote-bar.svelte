<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";

  import type { OpinionVoteBreakdown } from "./view-types.js";

  const colors = {
    agree: "bg-primary-base",
    disagree: "bg-yellow-base",
    pass: "bg-sky-base",
  };
  let {
    voteBreakdown,
    opinionSlugId,
    compact = false,
    aligned = false,
  }: {
    voteBreakdown: readonly OpinionVoteBreakdown[];
    opinionSlugId?: string;
    compact?: boolean;
    aligned?: boolean;
  } = $props();
</script>

<div
  class={[
    "mt-4.5 mb-3 flex w-full overflow-hidden rounded-full",
    compact ? "h-3 gap-1.5" : "h-2 bg-sky-lighter",
  ]}
  role="img"
  aria-label={voteBreakdown
    .map((vote) => `${vote.label}: ${vote.percentage}%`)
    .join(", ")}
>
  {#each voteBreakdown as vote (vote.choice)}<span
      class={[
        "basis-(--vote-share)",
        colors[vote.choice],
        compact && "rounded-full",
      ]}
      style:--vote-share={`${vote.percentage}%`}
    ></span>{/each}
</div>
<ul
  aria-label={m.opinion_feed_votes()}
  class={[
    "m-0 list-none p-0",
    aligned ? "grid max-w-104 grid-cols-3 gap-1" : "flex flex-wrap gap-5",
  ]}
>
  {#each voteBreakdown as vote (vote.choice)}<li
      class={["flex gap-1 text-xs text-ink-light", !compact && "flex-col"]}
    >
      <span class="flex items-center gap-1.5"
        ><i class={["size-1.5 rounded-full", colors[vote.choice]]}
        ></i>{vote.label}</span
      ><span
        ><AnimatedAmount
          amount={vote.count}
          exact={aligned}
          scope={opinionSlugId}
        /> ({formatExactAmount(vote.percentage)}%)</span
      >
    </li>{/each}
</ul>
