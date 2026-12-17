<script lang="ts">
  import { searchHighlights } from "$logic/shared/search-highlights.js";

  let { text, search = "" }: { text: string; search?: string } = $props();
  const ranges = $derived(searchHighlights({ text, search }));
</script>

{#each ranges as range, i (range.start)}{text.slice(
    ranges[i - 1]?.end ?? 0,
    range.start,
  )}<mark class="bg-yellow-lighter text-ink-darkest"
    >{text.slice(range.start, range.end)}</mark
  >{/each}{text.slice(ranges.at(-1)?.end ?? 0)}
