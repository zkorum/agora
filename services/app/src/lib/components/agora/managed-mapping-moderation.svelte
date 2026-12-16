<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { changeMappingModeration } from "#lib/api/mapping-moderation.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";

  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import FacilitatorReports from "./facilitator-reports.svelte";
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
    mx-auto grid w-full max-w-[1008px] min-w-0 gap-3 p-3
    md:gap-6 md:p-6
  "
>
  {#if feed.denied || (result && !rows)}
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if session.userId}
    {#if rows}<WorkspacePageHeading
        title={rows.title}
        onrefresh={feed.showNew}
      />{/if}
    <ModerationFeedControls {feed} {conversationSlugId} />
    {#if filter !== "pending" && opinions.length}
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
