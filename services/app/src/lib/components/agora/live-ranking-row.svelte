<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ActivityReportScope } from "#lib/api/activity-report-scope.js";
  import type { ComparisonBallot } from "#lib/api/comparison-ballot.js";
  import PrioritizationRankingRow from "$ui/agora/prioritization-ranking-row.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import { rankingContent } from "./ranking-content.js";

  let {
    scope,
    itemSlugId,
    displayContent,
    redactionReason,
    sourceVersion,
    rank,
    compact,
    children,
  }: {
    scope: Pick<
      ActivityReportScope,
      "audience" | "conversationSlugId" | "locale"
    >;
    itemSlugId: string;
    displayContent:
      ComparisonBallot["items"][number]["displayContent"] | null | undefined;
    redactionReason?: "hidden_by_moderation";
    sourceVersion?: string;
    rank: number | undefined;
    compact: boolean;
    children?: Snippet;
  } = $props();
  const content = $derived(rankingContent(displayContent));
</script>

{#if content && displayContent?.status === "available" && (sourceVersion === undefined || sourceVersion === displayContent.sourceVersion)}
  {@const version = displayContent.sourceVersion}
  <ContributionTranslation
    locale={scope.locale}
    subject={{
      kind: "ranking_item",
      conversationSlugId: scope.conversationSlugId,
      itemSlugId,
      sourceVersion: version,
    }}
    {displayContent}
  >
    {#snippet text(translated: string, control: Snippet)}
      <PrioritizationRankingRow {rank} content={translated} {compact}>
        {@render control()}
        {@render children?.()}
      </PrioritizationRankingRow>
      {#if scope.audience === "participant" && !redactionReason}
        <AbuseMenu
          target={{
            kind: "prioritizationItem",
            conversationSlugId: scope.conversationSlugId,
            itemSlugId,
            sourceVersion: version,
          }}
          displayedText={translated}
        />
      {/if}
    {/snippet}
  </ContributionTranslation>
{:else}
  <PrioritizationRankingRow
    {rank}
    {content}
    {redactionReason}
    {compact}
    {children}
  />
{/if}
