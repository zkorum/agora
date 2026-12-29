<script lang="ts">
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";

  import type { TermsOfServiceContent, TermsText } from "./index.i18n.js";

  let { content }: { content: TermsOfServiceContent } = $props();
</script>

{#snippet inline(parts: readonly TermsText[])}
  {#each parts as part (part)}
    {#if part.kind === "strong"}
      <strong>{part.text}</strong>
    {:else if part.kind === "link" && part.external}
      <ExternalTextLink href={part.href}>{part.text}</ExternalTextLink>
    {:else if part.kind === "link"}
      <a href={part.href.startsWith("/") ? localizeHref(part.href) : part.href}
        >{part.text}</a
      >
    {:else}
      {part.text}
    {/if}
  {/each}
{/snippet}

<p>{@render inline(content.introduction)}</p>

{#each content.sections as section (section.heading)}
  <section>
    <h2>{section.heading}</h2>
    {#each section.blocks as block (block)}
      {#if block.type === "paragraph"}
        <p>{@render inline(block.content)}</p>
      {:else if block.type === "subheading"}
        <h3>{@render inline(block.content)}</h3>
      {:else if block.type === "list"}
        <svelte:element
          this={block.ordered ? "ol" : "ul"}
          type={block.marker === "lower-alpha" ? "a" : undefined}
        >
          {#each block.items as item (item)}
            <li>{@render inline(item.content)}</li>
          {/each}
        </svelte:element>
      {:else}
        <address
          >{#each block.lines as line, i (line)}{line}{#if i < block.lines.length - 1}<br
              />{/if}{/each}</address
        >
      {/if}
    {/each}
  </section>
{/each}
