<script lang="ts">
  import ExpandableText from "$ui/shared/expandable-text.svelte";

  import RichTextDisplay from "./rich-text-display.svelte";

  let {
    text,
    html,
    contentId,
    voting = false,
  }: {
    contentId?: string;
    voting?: boolean;
  } & (
    { text: string; html?: never } | { text?: never; html: string }
  ) = $props();
</script>

<ExpandableText
  {contentId}
  class={voting
    ? `
      mb-4 text-statement text-ink-base
      compact-ballot:mb-2
      compact-ballot:@3xs/statement-card:[--preview-lines:5]
    `
    : `
      mb-4 text-statement text-ink-base
      last:mb-0
    `}
  contentClass={voting
    ? "text-statement-vote compact-ballot:text-base/snug"
    : undefined}
  toggleClass={voting
    ? "compact-ballot:mt-0 compact-ballot:min-h-11"
    : undefined}
>
  {#if html !== undefined}
    <RichTextDisplay {html} presentation="inherit" />
  {:else}
    {text}
  {/if}
</ExpandableText>
