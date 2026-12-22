<script lang="ts">
  import {
    createInfiniteQuery,
    type InfiniteData,
  } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1ConversationParticipantFeedback } from "#lib/api/generated/sdk.gen.js";
  import type {
    FeedbackPage,
    MappingOpinion,
    OpinionSlot,
  } from "#lib/api/mapping-vote.js";
  import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import {
    type GatheringResponseFormat,
    getGatheringResponseFields,
  } from "$logic/agora/gathering-format.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import ContributionSubmissions from "./contribution-submissions.svelte";
  import { focusedMenuTrigger } from "./focused-menu-trigger.js";
  import { opinionList } from "./opinion-list.js";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getStatementRemoval } from "./statement-removal.js";

  let {
    view,
    client,
    viewerId,
    conversationSlugId,
    locale,
    active = true,
    closed = false,
    entry,
    allowStatements = false,
    fields,
    statement,
    targetOpinion,
    unavailableSlug,
  }: {
    view: "mine" | "history";
    client: Client | undefined;
    viewerId: string | undefined;
    conversationSlugId: string;
    locale: Locale;
    active?: boolean;
    closed?: boolean;
    entry?: ParticipationEntry;
    allowStatements?: boolean;
    fields?: Readonly<GatheringResponseFormat>;
    statement?: Snippet<[OpinionSlot]>;
    targetOpinion?: MappingOpinion;
    unavailableSlug?: string;
  } = $props();

  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const reviewRemoval = getStatementRemoval();
  const query = createInfiniteQuery(() => {
    const reader = client;
    const slug = conversationSlugId;
    const audience = view;
    const language = locale;
    return {
      meta: statement
        ? { participantMethodReportSlugId: conversationSlugId }
        : undefined,
      queryKey: [
        "contribution-submissions",
        viewerId,
        slug,
        audience,
        language,
      ],
      enabled: active && !!reader && (audience === "history" || !!viewerId),
      gcTime: 0,
      // Private decisions have no public event. Keep checking after Load more,
      // but let Retry take over after a failed read.
      refetchInterval: ({ state }) =>
        state.status === "success" ? 15_000 : false,
      ...safeReadRetry,
      initialPageParam: firstCursor(),
      getNextPageParam: (page: FeedbackPage) => page.next,
      queryFn: async ({
        signal,
        pageParam,
        client: cache,
        queryKey,
      }): Promise<FeedbackPage> => {
        if (!reader) throw new Error("Missing reader");
        try {
          const { data } = await postApiV1ConversationParticipantFeedback({
            client: reader,
            headers: apiLanguageHeaders(language),
            body: {
              conversationSlugId: slug,
              view: audience,
              before: pageParam,
            },
            signal,
            cache: "no-store",
            throwOnError: true,
          });
          throwIfAborted(signal);
          return data;
        } catch (error) {
          if (!signal.aborted) {
            session.reportSessionError(error);
            // A disconnected retry must not resurrect denied pages or cursors.
            if ([401, 403, 404, 410].some((code) => hasHttpStatus(error, code)))
              cache.setQueryData<InfiniteData<FeedbackPage>>(queryKey, {
                pages: [],
                pageParams: [],
              });
          }
          throw error;
        }
      },
    };
  });
  function firstCursor(): FeedbackPage["next"] {
    return undefined;
  }
  function key(card: FeedbackPage["items"][number]) {
    switch (card.kind) {
      case "submission":
        return card.receipt.submissionSlugId;
      case "opinion":
        return !("notice" in card.opinion) &&
          card.opinion.opinionSlugId === unavailableSlug
          ? undefined
          : card.opinion.opinionSlugId;
      case "prioritizationItem":
        return card.itemSlugId;
      case "gatheringResponse":
        return card.responseSlugId;
    }
  }
  const unavailable = $derived(
    query.isError && !isTransientReadFailure(query.error),
  );
  const cards = $derived(
    opinionList<FeedbackPage["items"][number]>({
      pages: unavailable ? [] : (query.data?.pages ?? []),
      key,
      target:
        !unavailable && !query.isPending && targetOpinion
          ? { kind: "opinion", opinion: targetOpinion }
          : undefined,
    }),
  );
  const listId = $props.id();
  function preserveItemFocus() {
    const rows = cards;
    const list = document.getElementById(listId);
    if (!active || !list) return;
    const trigger =
      focusedMenuTrigger(list) ??
      list.querySelector('[aria-haspopup="menu"]:focus');
    const slug = trigger?.closest<HTMLElement>("[data-prioritization-item]")
      ?.dataset.prioritizationItem;
    if (slug && !rows.has(slug))
      list
        .closest<HTMLElement>("[data-statement-return]")
        ?.focus({ preventScroll: true });
  }
  $effect.pre(preserveItemFocus);
  const pending = $derived(
    Array.from(cards.values()).flatMap((card) =>
      card.kind === "submission" && card.receipt.status === "pending"
        ? [card.receipt]
        : [],
    ),
  );
  // The confirmation can outlive the row's removal by a realtime refresh.
  // Remember only positions, scoped to this visit to the author's list.
  const removals = $derived({
    viewerId,
    conversationSlugId,
    view,
    active,
    locale,
    positions: new SvelteMap<string, number>(),
  });
  const displayed = $derived.by(() => {
    const ids = [...cards.keys()];
    if (unavailable || !removals.positions.size) return ids;
    const result = ids.filter((slug) => !removals.positions.has(slug));
    for (const [slug, index] of [...removals.positions].sort(
      ([, a], [, b]) => a - b,
    ))
      result.splice(index, 0, slug);
    return result;
  });
  export function opinion(slug: string) {
    const card = cards.get(slug);
    return card?.kind === "opinion" && !("notice" in card.opinion)
      ? card.opinion
      : undefined;
  }
  async function refresh() {
    await query.refetch();
  }
</script>

<div
  id={listId}
  class={[
    "grid min-w-0",
    view === "mine" && !fields
      ? `
        gap-4
        md:gap-6
        compact-ballot:gap-2
      `
      : "gap-3",
  ]}
>
  <!-- Pending rows lead every personal page. Keep one editor mounted even
       when a decision removes its row while the author is typing. -->
  {#if view === "mine" && viewerId && !unavailable}
    {#key `${viewerId}:${conversationSlugId}`}
      <ContributionSubmissions
        {conversationSlugId}
        {viewerId}
        {entry}
        {closed}
        {allowStatements}
        {access}
        receipts={pending}
        {refresh}
      />
    {/key}
  {/if}
  {#each displayed as slug, index (slug)}
    {@const card = removals.positions.has(slug) ? undefined : cards.get(slug)}
    {#if !card}
      <article class="rounded-xl border border-sky-lighter bg-sky-white p-4">
        <p role="status" class="text-statement text-ink-light italic"
          >{m.statement_deleted()}</p
        >
      </article>
    {:else if card.kind === "opinion" && statement}
      {@render statement(card.opinion)}
    {:else if card.kind !== "opinion" && (card.kind !== "submission" || card.receipt.status === "rejected")}
      <article
        data-prioritization-item={card.kind === "prioritizationItem"
          ? card.itemSlugId
          : undefined}
        class="
          grid min-w-0 gap-2 rounded-xl border border-sky-lighter bg-sky-white
          p-4 wrap-anywhere
        "
      >
        {#if card.kind === "submission"}
          <strong>{m.submission_rejected()}</strong>
          {#if card.receipt.body.kind !== "gatheringResponse"}
            <RichTextDisplay
              html={card.receipt.body.content}
              presentation="statement"
            />
          {:else if fields}
            <GatheringAnswerList
              fields={getGatheringResponseFields({
                responseFormat: fields,
                answers: card.receipt.body.answers,
              })}
            />
          {/if}
          {#if card.receipt.rejectionReason}<p dir="auto"
              >{card.receipt.rejectionReason}</p
            >{/if}
        {:else}
          {#if card.reason !== null}<strong>{m.moderation_moderated()}</strong
            >{/if}
          {#if card.kind === "prioritizationItem"}
            {@const owner = card.canDelete ? viewerId : undefined}
            {@const positions = removals.positions}
            <AbuseMenu
              target={{
                kind: "prioritizationItem",
                conversationSlugId,
                itemSlugId: card.itemSlugId,
                sourceVersion: card.sourceVersion,
              }}
              displayedText={card.content}
              ondelete={owner
                ? (trigger: HTMLElement) => {
                    reviewRemoval({
                      body: {
                        conversationSlugId,
                        expectedViewerId: owner,
                        sourceVersion: card.sourceVersion,
                        target: {
                          kind: "prioritizationItem",
                          itemSlugId: card.itemSlugId,
                        },
                      },
                      content: card.content,
                      trigger,
                      removed: () => positions.set(slug, index),
                    });
                  }
                : undefined}
            />
            <PrioritizationItemContent content={card.content} lines={10} />
          {:else if fields}
            <AbuseMenu
              target={{
                kind: "gatheringResponse",
                conversationSlugId,
                responseSlugId: card.responseSlugId,
                sourceVersion: card.sourceVersion,
              }}
              displayedText={card.answers.map(({ value }) => value).join("\n")}
            />
            <GatheringAnswerList
              fields={getGatheringResponseFields({
                responseFormat: fields,
                answers: card.answers,
              })}
            />
          {/if}
          {#if card.reason}<p dir="auto">{card.reason}</p>{/if}
        {/if}
      </article>
    {/if}
  {/each}
  {#if showReadRetry(query) && (!query.isFetchNextPageError || !cards.size)}
    <p role="status">{m.participant_conversation_load_error()}</p>
    <Button variant="neutral" loading={query.isFetching} onclick={refresh}
      >{m.auth_retry()}</Button
    >
  {:else if query.isPending}
    <ActivitySkeleton view={statement ? "statements" : "responses"} />
  {:else if !displayed.length}
    <p role="status"
      >{view === "mine"
        ? m.polis_filter_empty_my_opinions()
        : fields
          ? m.submission_no_results()
          : m.polis_filter_empty_moderated()}</p
    >
  {:else}
    <InfiniteScroll
      auto={false}
      more={query.hasNextPage}
      busy={query.isFetching}
      loadingMore={query.isFetchingNextPage}
      failed={query.isFetchNextPageError}
      loadMore={() => void query.fetchNextPage({ cancelRefetch: false })}
    />
  {/if}
</div>
