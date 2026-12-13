<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";

  import type { ReadingText } from "#lib/api/participant-translation.js";
  import { getProjectBodyExcerpt } from "$logic/agora/project-rich-text.js";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import ParticipantTranslation from "./participant-translation.svelte";

  type Reading = ComponentProps<typeof ParticipantTranslation>;
  let {
    renderText,
    ...reading
  }: Omit<Reading, "children"> & {
    renderText: CollectionTextSnippet;
  } = $props();
</script>

<ParticipantTranslation {...reading}>
  {#snippet children(text: ReadingText, control: Snippet)}
    {@render renderText(
      text.title,
      text.bodyPlainText ??
        (text.bodyHtml && getProjectBodyExcerpt(text.bodyHtml)),
    )}
    {#if reading.translation}
      <div class="relative z-1 w-fit max-w-full">{@render control()}</div>
    {/if}
  {/snippet}
</ParticipantTranslation>
