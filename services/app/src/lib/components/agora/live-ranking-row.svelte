<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ComparisonBallot } from "#lib/api/comparison-ballot.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import PrioritizationRankingRow from "$ui/agora/prioritization-ranking-row.svelte";

  import ContributionTranslation from "./contribution-translation.svelte";

  let {
    scope,
    itemSlugId,
    displayContent,
    sourceVersion,
    id,
    rank,
    compact,
    children,
  }: {
    scope: {
      audience: "participant" | "management";
      conversationSlugId: string;
      locale: Locale;
    };
    itemSlugId: string;
    displayContent:
      ComparisonBallot["items"][number]["displayContent"] | null | undefined;
    sourceVersion?: string;
    id: string;
    rank: number | undefined;
    compact: boolean;
    children?: Snippet;
  } = $props();
</script>

{#if scope.audience === "participant" && displayContent?.status === "available" && (sourceVersion === undefined || sourceVersion === displayContent.sourceVersion)}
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
    {#snippet text(content: string, control: Snippet)}
      <PrioritizationRankingRow {id} {rank} {content} {compact}>
        {@render control()}
        {@render children?.()}
      </PrioritizationRankingRow>
    {/snippet}
  </ContributionTranslation>
{:else}
  <PrioritizationRankingRow
    {id}
    {rank}
    content={displayContent?.status === "available"
      ? displayContent.content.content
      : undefined}
    {compact}
    {children}
  />
{/if}
