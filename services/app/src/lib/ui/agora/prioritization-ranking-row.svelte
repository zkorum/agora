<script lang="ts">
  import type { Snippet } from "svelte";

  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";

  let {
    id,
    rank,
    content,
    compact,
    children,
  }: {
    id: string;
    rank: number;
    content: string;
    compact: boolean;
    children: Snippet;
  } = $props();
</script>

<li {id} value={rank} tabindex="-1" class="flex min-w-0 items-start gap-3 py-3">
  <bdi
    class="
      w-[calc(var(--rank-width)+0.5rem)] min-w-7 shrink-0 rounded-md
      bg-sky-lightest p-1 text-center text-sm font-semibold tabular-nums
    "
  >
    {formatExactAmount(rank)}
  </bdi>
  <div class="min-w-0 flex-1">
    <PrioritizationItemContent {content} lines={compact ? 2 : undefined} />
    {@render children()}
  </div>
</li>
