<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ComparisonBallot } from "#lib/api/comparison-ballot.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import PrioritizationRankingRow from "$ui/agora/prioritization-ranking-row.svelte";

  import ContributionTranslation from "./contribution-translation.svelte";
  import { rankingContent } from "./ranking-content.js";

  let {
    scope,
    itemSlugId,
    displayContent,
    redactionReason,
    sourceVersion,
    id,
    rank,
    compact,
    children,
  }: {
    scope: {
      conversationSlugId: string;
      locale: Locale;
    };
    itemSlugId: string;
    displayContent:
      ComparisonBallot["items"][number]["displayContent"] | null | undefined;
    redactionReason?: "hidden_by_moderation";
    sourceVersion?: string;
    id: string;
    rank: number | undefined;
    compact: boolean;
    children?: Snippet;
  } = $props();
  const content = $derived(rankingContent(displayContent));
</script>

{#if content && displayContent?.status === "available" && (sourceVersion === undefined || sourceVersion === displayContent.sourceVersion)}
  <ContributionTranslation
    locale={scope.locale}
    subject={{
      kind: "ranking_item",
      conversationSlugId: scope.conversationSlugId,
      itemSlugId,
      sourceVersion: displayContent.sourceVersion,
    }}
    {displayContent}
  >
    {#snippet text(translated: string, control: Snippet)}
      <PrioritizationRankingRow {id} {rank} content={translated} {compact}>
        {@render control()}
        {@render children?.()}
      </PrioritizationRankingRow>
    {/snippet}
  </ContributionTranslation>
{:else}
  <PrioritizationRankingRow
    {id}
    {rank}
    {content}
    {redactionReason}
    {compact}
    {children}
  />
{/if}
