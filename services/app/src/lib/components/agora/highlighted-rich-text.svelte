<script lang="ts">
  import type { Snippet } from "svelte";

  import { searchHighlights } from "$logic/shared/search-highlights.js";

  let {
    source,
    search,
    children,
  }: {
    source: string;
    search: string;
    children: Snippet;
  } = $props();

  function highlight(root: HTMLElement) {
    const nodes: { node: Text; start: number }[] = [];
    let text = "";
    function collect(node: Node) {
      if (node instanceof Text) {
        nodes.push({ node, start: text.length });
        text += node.data;
      } else if (node instanceof Element) {
        node.childNodes.forEach(collect);
        if (node.matches("p, li, div, h1, h2, h3, h4, h5, h6, br")) text += " ";
      }
    }
    collect(root);
    // Work backwards so splitting a text node cannot shift earlier matches.
    // A phrase may span links or other formatting; never move those elements.
    const ranges = searchHighlights({ text, search });
    for (const { node, start } of nodes.reverse()) {
      const end = start + node.length;
      let range = ranges.at(-1);
      while (range && range.start >= end) {
        ranges.pop();
        range = ranges.at(-1);
      }
      while (range && range.end > start) {
        const match = document.createRange();
        match.setStart(node, Math.max(0, range.start - start));
        match.setEnd(node, Math.min(node.length, range.end - start));
        const mark = document.createElement("mark");
        mark.className = "bg-yellow-lighter text-ink-darkest";
        match.surroundContents(mark);
        if (range.start < start) break;
        ranges.pop();
        range = ranges.at(-1);
      }
    }
  }
</script>

<!-- Only decorate a disposable subtree of the existing sanitized renderer. -->
{#if search}
  {#key [source, search]}
    <div class="min-w-0" {@attach highlight}>{@render children()}</div>
  {/key}
{:else}
  {@render children()}
{/if}
