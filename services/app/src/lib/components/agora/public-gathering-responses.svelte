<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import type { ActivityReportScope } from "#lib/api/activity-report-scope.js";
  import {
    publicGatheringRefreshInterval,
    publicGatheringResponsesOptions,
  } from "#lib/api/gathering-participant-read.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import GatheringAnalysisView from "./gathering-analysis-view.svelte";
  import { provideReportTranslations } from "./report-translations.svelte.js";

  let {
    scope,
    responseFormat,
    headingId,
  }: {
    scope: ActivityReportScope;
    responseFormat: Readonly<GatheringResponseFormat>;
    headingId: string;
  } = $props();

  provideReportTranslations(() => scope.locale);
  let requiredCount = 0;
  const options = $derived(
    publicGatheringResponsesOptions({
      ...scope,
      getRequiredCount: () => requiredCount,
    }),
  );
  // An inactive response window can be invalidated by moderation or withdrawal.
  // Don't show it on return, or let a failed refresh fall back to it.
  useQueryClient().removeQueries({
    queryKey: untrack(() => options.queryKey),
    exact: true,
    type: "inactive",
    predicate: (cached) => cached.isStaleByTime(publicGatheringRefreshInterval),
  });
  const query = createInfiniteQuery(() => options);
  const showRetry = $derived(showReadRetry(query));
  async function request(count: number) {
    requiredCount = count;
    if (query.data?.hasMore && count > query.data.responses.length) {
      // Join a refresh rather than cancel it to append to an older head.
      await query.fetchNextPage({ cancelRefetch: false });
    }
  }
</script>

{#if showRetry}
  <ReadRetry
    message={m.participant_conversation_load_error()}
    loading={query.isFetching}
    retry={() => void query.refetch()}
  />
{/if}
{#if query.data && (!query.isError || isTransientReadFailure(query.error))}
  <GatheringAnalysisView
    conversationSlugId={scope.conversationSlugId}
    {responseFormat}
    responses={query.data.responses}
    paging={{
      count: query.data.count,
      hasMore: query.data.hasMore,
      refreshing: query.isRefetching,
      failed: query.isError && !query.isFetching,
      request,
    }}
    {headingId}
    emptyDescription={m.gathering_moderation_no_participant_responses()}
  />
{:else if !showRetry}
  <AnalysisReportSection {headingId} title={m.gathering_analysis_all()}>
    <ActivitySkeleton view="analysis" />
  </AnalysisReportSection>
{/if}
