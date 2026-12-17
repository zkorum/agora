<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import {
    publicGatheringRefreshInterval,
    publicGatheringResponsesOptions,
  } from "#lib/api/gathering-participant-read.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import Button from "$ui/shared/button.svelte";

  import GatheringAnalysisView from "./gathering-analysis-view.svelte";

  let {
    client,
    conversationSlugId,
    locale,
    responseFormat,
    headingId,
  }: {
    client: Client | undefined;
    conversationSlugId: string;
    locale: Locale;
    responseFormat: Readonly<GatheringResponseFormat>;
    headingId: string;
  } = $props();

  let requiredCount = 0;
  const options = $derived(
    publicGatheringResponsesOptions({
      client,
      conversationSlugId,
      locale,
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
  async function request(count: number) {
    requiredCount = count;
    if (query.data?.hasMore && count > query.data.responses.length) {
      // Join a refresh rather than cancel it to append to an older head.
      await query.fetchNextPage({ cancelRefetch: false });
    }
  }
</script>

{#if query.isError}
  <Button
    variant="neutral"
    disabled={query.isFetching}
    onclick={() => void query.refetch()}>{m.auth_retry()}</Button
  >
{/if}
{#if query.data && (!query.isError || isTransientReadFailure(query.error))}
  <GatheringAnalysisView
    {conversationSlugId}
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
{:else if !query.isError}
  <AnalysisReportSection {headingId} title={m.gathering_analysis_all()}>
    <ActivitySkeleton view="analysis" />
  </AnalysisReportSection>
{/if}
