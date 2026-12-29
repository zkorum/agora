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
  class={aligned
    ? `
      col-span-full w-full
      supports-[grid-template-columns:subgrid]:grid
      supports-[grid-template-columns:subgrid]:grid-cols-subgrid
      motion-safe:animate-[fade-in_160ms_ease-out]
    `
    : "contents"}
>
  <div
    class={[
      "flex w-full overflow-hidden rounded-full",
      aligned ? "col-span-full mt-3 mb-2" : "mt-4.5 mb-3",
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
          aligned && "motion-safe:transition-all motion-safe:duration-200",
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
      aligned
        ? `
          col-span-full grid grid-cols-3
          supports-[grid-template-columns:subgrid]:grid-cols-subgrid
        `
        : "flex flex-wrap gap-5",
    ]}
  >
    {#each voteBreakdown as vote (vote.choice)}<li
        class={[
          "flex gap-1 text-xs text-ink-light",
          aligned
            ? `
              min-w-0 justify-center text-center tabular-nums
              @min-[26rem]/votes:text-sm
            `
            : !compact && "flex-col",
        ]}
      >
        <span class={aligned ? "sr-only" : "flex items-center gap-1.5"}
          ><i class={["size-1.5 rounded-full", colors[vote.choice]]}
          ></i>{vote.label}</span
        ><span
          ><span class={aligned ? "font-medium text-ink-base" : undefined}
            ><AnimatedAmount
              amount={vote.count}
              exact={aligned}
              scope={opinionSlugId}
            /></span
          >
          ({formatExactAmount(vote.percentage)}%)</span
        >
      </li>{/each}
  </ul>
</div>
