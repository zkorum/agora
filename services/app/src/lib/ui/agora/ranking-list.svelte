<script lang="ts" generics="Row">
  import type { Snippet } from "svelte";

  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";

  let {
    rows,
    rowId,
    rank,
    rankWidth,
    totalWidth,
    children,
  }: {
    rows: readonly Row[];
    rowId: (row: Row) => string;
    rank: (row: Row) => number | undefined;
    rankWidth: number;
    totalWidth?: number;
    children: Snippet<[Row, number | undefined]>;
  } = $props();
</script>

<ol
  class="@container/ranking divide-y divide-sky-lighter"
  style:--rank-width={`${rankWidth}ch`}
  style:--total-width={totalWidth === undefined ? undefined : `${totalWidth}ch`}
>
  {#each rows as row (rowId(row))}
    {@const position = rank(row)}
    <li
      animate:reorderResult
      in:revealResult
      id={rowId(row)}
      value={Number.isInteger(position) ? position : undefined}
      tabindex="-1"
      class="
        flex min-w-0 items-start gap-3 py-3
        @max-[14rem]/ranking:flex-col
      "
    >
      {@render children(row, position)}
    </li>
  {/each}
</ol>
