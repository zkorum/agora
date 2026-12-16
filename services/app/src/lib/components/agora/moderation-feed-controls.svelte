<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import ContributionSubmissions from "./contribution-submissions.svelte";
  import type { ModerationFeed } from "./moderation-feed.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SubmissionFilters from "./submission-filters.svelte";
  let {
    feed,
    conversationSlugId,
    gatheringMode = false,
    isQv = false,
  }: {
    feed: ModerationFeed;
    conversationSlugId: string;
    gatheringMode?: boolean;
    isQv?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const gathering = $derived(
    feed.result?.kind === "gathering" ? feed.result : undefined,
  );
  const empty = $derived(
    feed.result &&
      !feed.receipts.length &&
      !(
        feed.result.kind === "gathering"
          ? feed.result.responses
          : feed.result.items
      ).length,
  );
</script>

{#key `${conversationSlugId}:${session.userId}`}
  <SubmissionFilters
    gathering={gatheringMode}
    {isQv}
    value={feed.filter}
    counts={feed.counts}
    onchange={feed.filterBy}
    bind:search={feed.search}
  />
  {#if !feed.query.isFetchNextPageError}
    <ActivityReadFeedback query={feed.query} />
  {/if}
  {#if feed.updatesRetry}
    <ReadRetry
      message={m.submission_updates_failed()}
      label={m.project_create_retry()}
      {...feed.updatesRetry}
    />
  {:else if (feed.newCount ?? 0) > 0 || feed.changed}
    <Button
      variant="neutral"
      loading={feed.refreshing}
      onclick={(event: MouseEvent) => {
        if (event.currentTarget instanceof HTMLElement)
          event.currentTarget.closest("main")?.scrollTo({ top: 0 });
        void feed.showNew();
      }}
      >↑ {feed.newCount
        ? m.submission_new_results({
            count: formatExactAmount(feed.newCount),
          })
        : m.submission_refresh_changes()}</Button
    >
  {/if}
  {#if !isQv}<ContributionSubmissions
      facilitator
      search={feed.search}
      {conversationSlugId}
      viewerId={session.userId}
      receipts={feed.receipts}
      refresh={feed.refresh}
      closed={feed.closed}
      fields={gathering?.responseFormat ?? []}
    />{/if}
  {#if empty}<p role="status">{m.submission_no_results()}</p>{/if}
{/key}
