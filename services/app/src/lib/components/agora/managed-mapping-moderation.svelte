<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { changeMappingModeration } from "#lib/api/mapping-moderation.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";

  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import FacilitatorReports from "./facilitator-reports.svelte";
  import ManagementUnavailable from "./management-unavailable.svelte";
  import { createModerationFeed } from "./moderation-feed.svelte.js";
  import ModerationFeedControls from "./moderation-feed-controls.svelte";
  import type { ModerationOpinion, OpinionMove } from "./opinion-moderation.js";
  import OpinionModerationFeed from "./opinion-moderation-feed.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    conversationSlugId,
    publicSlug,
  }: {
    conversationSlugId: string;
    publicSlug?: string;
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
    onSessionError: feed.reportError,
  });
  const result = $derived(feed.result);
  const rows = $derived(result?.kind === "mapping" ? result : undefined);
  const opinions = $derived<ModerationOpinion[]>(
    (rows?.items ?? []).flatMap((opinion) => {
      if (opinion.displayContent.status !== "available") return [];
      const contributionSlugId = opinion.opinionSlugId;
      const published =
        !opinion.isSeed &&
        (opinion.moderation.status === "unmoderated" ||
          opinion.moderation.action === "move");
      return [
        {
          opinionSlugId: contributionSlugId,
          ...(published
            ? feed.contributionActions({ contributionSlugId, publicSlug })
            : {}),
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
  interface ActionTarget {
    opinionSlugId: string;
    opener: HTMLElement;
  }
  let restored: ActionTarget | undefined;
  function restoreFocus(target: ActionTarget) {
    if (!mounted || feed.denied) return;
    const retained = opinions.some(
      (row) => row.opinionSlugId === target.opinionSlugId,
    );
    feed.restoreFocus(retained ? target.opener : undefined);
    restored = document.activeElement === target.opener ? target : undefined;
  }
  async function focusAfterRemoval() {
    await tick();
    if (mounted && !feed.denied && document.activeElement === document.body)
      feed.restoreFocus(undefined);
  }
  function preserveActionFocus() {
    const rows = opinions;
    const target = restored;
    if (
      !target ||
      rows.some((row) => row.opinionSlugId === target.opinionSlugId)
    )
      return;
    restored = undefined;
    if (document.activeElement === target.opener) void focusAfterRemoval();
  }
  $effect.pre(preserveActionFocus);
  function change(
    action:
      | ({ action: "move" } & OpinionMove)
      | { action: "undo"; opinionSlugId: string },
  ) {
    const review = feed.review(action.opinionSlugId);
    if (!rows || query.isError || !review?.canModerate || review.isSeed)
      return false;
    return changeMappingModeration({
      body: { ...action, conversationSlugId },
      scope,
      cache,
      isMounted: () => mounted && !feed.denied,
    });
  }
</script>

<section
  class="
    @container/moderation mx-auto grid w-full max-w-[1008px] min-w-0 gap-3 p-3
    md:gap-6 md:p-6
  "
>
  {#if feed.denied || (result && !rows)}
    <ManagementUnavailable />
  {:else if session.userId}
    {#if rows}<WorkspacePageHeading
        title={rows.title}
        onrefresh={feed.showNew}
      />{/if}
    <ModerationFeedControls {feed} {conversationSlugId} method="mapping" />
    {#if filter !== "pending" && opinions.length}
      <OpinionModerationFeed
        search={feed.search}
        dir={getTextDirection()}
        {opinions}
        filter={filter === "moderated" ? "history" : "review"}
        externalFilter={filter}
        onreturnfocus={restoreFocus}
        pending={query.isPending}
        onmove={rows && !query.isError
          ? (details: OpinionMove) => change({ ...details, action: "move" })
          : undefined}
        onundo={rows && !query.isError
          ? (opinionSlugId: string) => change({ opinionSlugId, action: "undo" })
          : undefined}
        canModerate={(slug: string) => {
          const review = feed.review(slug);
          return !!review?.canModerate && !review.isSeed;
        }}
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
