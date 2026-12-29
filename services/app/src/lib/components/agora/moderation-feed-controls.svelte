<script lang="ts">
  import { SvelteURL } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import ContributionSubmissions from "./contribution-submissions.svelte";
  import type { ModerationFeed } from "./moderation-feed.svelte.js";
  import type { ModerationMethod } from "./participant-moderation.js";
  import ParticipantModeration from "./participant-moderation.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SubmissionFilters from "./submission-filters.svelte";
  let {
    feed,
    conversationSlugId,
    method,
    isQv = false,
  }: {
    feed: ModerationFeed;
    conversationSlugId: string;
    method: ModerationMethod;
    isQv?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  function clearLinkedFilter() {
    if (!feed.linkedFilter) return;
    const url = new SvelteURL((page.shallow?.url ?? page.url).href);
    url.searchParams.delete("filter");
    if (url.hash.startsWith("#contribution-")) url.hash = "";
    void goto(url, {
      state: page.state,
      shallow: true,
      replace: true,
      reset: false,
    });
  }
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
  <ParticipantModeration {feed} {conversationSlugId} {method} />
  <SubmissionFilters
    gathering={method === "gathering"}
    {isQv}
    value={feed.filter}
    counts={feed.counts}
    onchange={(filter: ModerationFeed["filter"]) => {
      feed.filterBy(filter);
      clearLinkedFilter();
    }}
    bind:search={
      () => feed.search,
      (search: string) => {
        feed.search = search;
        clearLinkedFilter();
      }
    }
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
