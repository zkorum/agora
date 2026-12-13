<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { changeMappingModeration } from "#lib/api/mapping-moderation.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import FacilitatorReports from "./facilitator-reports.svelte";
  import { manageHref } from "./management-navigation.js";
  import { createModerationFeed } from "./moderation-feed.svelte.js";
  import ModerationFeedControls from "./moderation-feed-controls.svelte";
  import type { ModerationOpinion, OpinionMove } from "./opinion-moderation.js";
  import OpinionModerationFeed from "./opinion-moderation-feed.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    conversationSlugId,
  }: {
    conversationSlugId: string;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const feed = createModerationFeed(() => conversationSlugId);
  const query = feed.query;
  const filter = $derived(feed.filter);
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    onSessionError: session.reportSessionError,
  });
  const result = $derived(feed.result);
  const rows = $derived(result?.kind === "mapping" ? result : undefined);
  const opinions = $derived<ModerationOpinion[]>(
    (rows?.items ?? []).flatMap((opinion) => {
      if (opinion.displayContent.status !== "available") return [];
      return [
        {
          opinionSlugId: opinion.opinionSlugId,
          identity: opinion.isSeed
            ? { kind: "seed" }
            : {
                kind: "submitted",
                participant: opinion.username
                  ? { username: opinion.username }
                  : { label: "anonymous" },
                createdAt: Date.parse(opinion.createdAt),
              },
          text: htmlToCountedText(opinion.displayContent.content.content),
          move:
            opinion.moderation.status === "moderated"
              ? opinion.moderation
              : undefined,
        },
      ];
    }),
  );
  function change(
    action:
      | ({ action: "move" } & OpinionMove)
      | { action: "undo"; opinionSlugId: string },
  ) {
    if (!rows || query.isError) return false;
    return changeMappingModeration({
      body: { ...action, conversationSlugId },
      scope,
      cache,
      isMounted: () => mounted,
    });
  }
</script>

<section
  class="
    mx-auto grid max-w-3xl gap-5 p-4
    md:p-10
  "
>
  {#if query.isError && !query.isFetchNextPageError && !feed.denied}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      class="justify-self-start"
      variant="neutral"
      loading={query.isFetching}
      onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
    >
  {/if}
  {#if feed.denied || (result && !rows)}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if session.userId}
    <Button class="justify-self-start" variant="quiet" href={manageHref()}
      >{m.app_nav_projects()}</Button
    >
    {#if rows}<WorkspacePageHeading title={rows.title} />{/if}
    <ModerationFeedControls {feed} {conversationSlugId} />
    {#if query.isPending}
      <Skeleton class="mt-4 h-24 w-full rounded-xl" />
    {:else if filter !== "pending" && opinions.length}
      <OpinionModerationFeed
        search={feed.search}
        dir={getTextDirection()}
        {opinions}
        filter={filter === "moderated" ? "history" : "review"}
        externalFilter={filter}
        pending={query.isPending}
        onmove={rows && !query.isError
          ? (details: OpinionMove) => change({ ...details, action: "move" })
          : undefined}
        onundo={rows && !query.isError
          ? (opinionSlugId: string) => change({ opinionSlugId, action: "undo" })
          : undefined}
        canModerate={(slug: string) => feed.review(slug)?.canModerate === true}
      >
        {#snippet reports(slug: string)}
          {@const review = feed.review(slug)}
          {#if review?.hasHistory}<FacilitatorReports
              {review}
              {conversationSlugId}
              onError={feed.reportError}
              refresh={feed.refresh}
            />{/if}
        {/snippet}
      </OpinionModerationFeed>
    {/if}
    <InfiniteScroll {...feed.pager} />
  {/if}
</section>
