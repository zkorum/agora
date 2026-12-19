<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";

  let {
    id,
    rank,
    content,
    redactionReason,
    compact,
    children,
  }: {
    id: string;
    rank: number | undefined;
    content: string | null | undefined;
    redactionReason?: "hidden_by_moderation";
    compact: boolean;
    children?: Snippet;
  } = $props();
</script>

<li
  {id}
  value={Number.isInteger(rank) ? rank : undefined}
  tabindex="-1"
  class="
    flex min-w-0 items-start gap-3 py-3
    @max-[14rem]/ranking:flex-col
  "
>
  <bdi
    class="
      w-[calc(var(--rank-width)+0.5rem)] min-w-7 shrink-0 rounded-md
      bg-sky-lightest p-1 text-center text-sm font-semibold tabular-nums
      empty:invisible
      @max-[14rem]/ranking:empty:hidden
    ">{rank === undefined ? "" : formatExactAmount(rank)}</bdi
  >
  <div
    class="
      min-w-0 flex-1
      @max-[14rem]/ranking:w-full @max-[14rem]/ranking:flex-none
    "
  >
    {#if content === null}
      <span class="text-statement text-ink-light italic">
        {redactionReason === "hidden_by_moderation"
          ? m.statement_moderated()
          : m.statement_deleted()}
      </span>
    {:else if content !== undefined}
      <PrioritizationItemContent {content} lines={compact ? 2 : undefined} />
    {:else}
      <span class="text-sm text-ink-light">
        {m.participant_statement_unavailable()}
      </span>
    {/if}
    {@render children?.()}
  </div>
</li>
