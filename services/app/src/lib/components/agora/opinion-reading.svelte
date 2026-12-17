<script lang="ts">
  import type { Snippet } from "svelte";

  import type { MappingOpinion } from "#lib/api/mapping-vote.js";
  import type { Locale } from "#lib/paraglide/runtime.js";

  import ContributionTranslation from "./contribution-translation.svelte";

  let {
    item,
    locale,
    conversationSlugId,
    enabled = true,
    children,
  }: {
    item: MappingOpinion;
    locale: Locale;
    conversationSlugId: string;
    enabled?: boolean;
    children: Snippet<[string, Snippet]>;
  } = $props();
</script>

{#snippet noControl()}{/snippet}

{#if item.displayContent.status === "available"}
  <ContributionTranslation
    {locale}
    enabled={enabled &&
      !(
        item.moderation.status === "moderated" &&
        item.moderation.action === "hide"
      )}
    displayContent={item.displayContent}
    subject={{
      kind: "opinion",
      conversationSlugId,
      opinionSlugId: item.opinionSlugId,
      sourceVersion: item.displayContent.sourceVersion,
    }}
    text={children}
  />
{:else}
  {@render children(item.opinion, noControl)}
{/if}
