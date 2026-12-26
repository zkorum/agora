<script lang="ts">
  import type { PrivacyPolicyNode } from "./index.i18n.js";

  let { nodes }: { nodes: readonly PrivacyPolicyNode[] } = $props();
</script>

{#snippet renderNodes(items: readonly PrivacyPolicyNode[])}
  {#each items as node (node)}
    {#if typeof node === "string"}
      {node}
    {:else if node.tag === "a"}
      <a
        href={node.href}
        target={node.external ? "_blank" : undefined}
        rel={node.external ? "noopener noreferrer" : undefined}
        >{@render renderNodes(node.children)}</a
      >
    {:else if node.tag === "table"}
      <div class="overflow-x-auto rounded-xl border border-sky-lighter">
        <table>{@render renderNodes(node.children)}</table>
      </div>
    {:else}
      <svelte:element
        this={node.tag}
        id={node.id}
        tabindex={node.id ? -1 : undefined}
        class={node.id && "scroll-mt-28"}
        >{@render renderNodes(node.children)}</svelte:element
      >
    {/if}
  {/each}
{/snippet}

{@render renderNodes(nodes)}
