<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    postApiV1ConversationManagementModerationReports as read,
    postApiV1ConversationManagementModerationReportsDismiss as dismiss,
    postApiV1ConversationManagementModerationReportsOutcome as outcome,
  } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ConversationManagementModerationFeedResponse as Page } from "#lib/api/generated/types.gen.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import { confirmWrite } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { localStatuses, reasons } from "./abuse-report.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  let {
    conversationSlugId,
    review,
    onError,
    refresh,
  }: {
    conversationSlugId: string;
    review: Page["reviews"][number];
    onError: (error: unknown) => void;
    refresh: () => Promise<void>;
  } = $props();
  const session = getProjectManagementSession();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  let expanded = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  let uncertain = $state<string>();
  const target = $derived({
    conversationSlugId,
    contributionSlugId: review.contributionSlugId,
  });
  const query = createQuery(() => {
    const { userId, client } = session;
    const body = target;
    return {
      queryKey: [
        "moderation-feed",
        userId,
        conversationSlugId,
        "reports",
        review.contributionSlugId,
        review.openCount,
      ],
      enabled: expanded && !!client && !!userId,
      meta: {
        privateResultsUserId: userId,
        moderatedConversationSlugId: conversationSlugId,
      },
      gcTime: 0,
      ...safeReadRetry,
      queryFn: async ({ signal }) => {
        if (!userId || !client || session.userId !== userId)
          throw new SessionChangedError();
        try {
          const { data } = await read({
            client,
            body,
            signal,
            throwOnError: true,
          });
          throwIfAborted(signal);
          if (session.userId !== userId) throw new SessionChangedError();
          return data.reports;
        } catch (error) {
          if (!signal.aborted && session.userId === userId && body === target)
            onError(error);
          throw error;
        }
      },
    };
  });
  const groups = $derived.by(() => {
    const rows =
      query.isError && !isTransientReadFailure(query.error)
        ? []
        : (query.data ?? []);
    return [...new Set(rows.map((row) => row.reason))].map((reason) => ({
      reason,
      rows: rows.filter((row) => row.reason === reason),
    }));
  });
  const open = $derived(
    groups.flatMap((group) =>
      group.rows
        .filter((row) => row.status === "open")
        .map((row) => row.reviewSlugId),
    ),
  );
  async function resolve() {
    const { client, userId } = session;
    if (!client || !userId || busy || (!uncertain && !open.length)) return;
    const { signal } = controller;
    const ref = { ...target, decisionSlugId: uncertain ?? crypto.randomUUID() };
    failed = false;
    busy = true;
    try {
      const confirmed = await confirmWrite({
        signal,
        onReadError: (error) => {
          if (session.userId === userId) onError(error);
        },
        write: uncertain
          ? undefined
          : async () =>
              await dismiss({
                client,
                signal,
                body: { ...ref, reviewSlugIds: open },
                throwOnError: true,
              }),
        read: async () =>
          session.userId === userId &&
          (await outcome({ client, signal, body: ref, throwOnError: true }))
            .data.confirmed,
      });
      if (session.userId !== userId) return;
      if (!confirmed) {
        uncertain = ref.decisionSlugId;
        return;
      }
      expanded = false;
      uncertain = undefined;
      await refresh();
    } catch (error) {
      if (!signal.aborted && session.userId === userId) {
        onError(error);
        failed = true;
        if (expanded) await query.refetch();
      }
    } finally {
      busy = false;
    }
  }
</script>

<div class="mt-2 grid min-w-0 gap-2 text-sm">
  <Button
    class="justify-self-start"
    variant="quiet"
    aria-expanded={expanded}
    onclick={() => {
      expanded = !expanded;
    }}
  >
    {m.abuse_reviews()} · {review.openCount}
  </Button>
  {#if expanded}
    {@const showRetry = showReadRetry(query)}
    {#if showRetry}<Button
        class="justify-self-start"
        variant="neutral"
        loading={query.isFetching}
        onclick={() => void query.refetch()}>{m.auth_retry()}</Button
      >
    {/if}
    {#if query.isPending && !showRetry}
      <div
        role="progressbar"
        aria-label={m.abuse_reviews()}
        class="grid gap-2 border-s-2 border-sky-lighter ps-3"
      >
        <Skeleton class="w-2/3" />
        <Skeleton class="w-1/2" />
      </div>
    {:else}
      {#each groups as group (group.reason)}
        <section class="grid gap-1 border-s-2 border-sky-lighter ps-3">
          <strong>{reasons[group.reason]()} · {group.rows.length}</strong>
          {#each group.rows as row (row.reviewSlugId)}
            <p class="text-ink-light"
              >{localStatuses[row.status]()}
              {row.sourceVersion !== review.sourceVersion
                ? m.abuse_previous()
                : ""}</p
            >
            {#if row.explanation}<p
                dir="auto"
                class="wrap-anywhere whitespace-pre-wrap">{row.explanation}</p
              >{/if}
          {/each}
        </section>
      {/each}
      {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
      {#if open.length || uncertain}
        <p>{m.abuse_dismiss_note()}</p>
        <Button
          class="justify-self-start"
          variant="neutral"
          loading={busy}
          disabled={query.isFetching || query.isError}
          onclick={() => void resolve()}
        >
          {uncertain ? m.project_create_check_again() : m.abuse_dismiss()}
        </Button>
      {/if}
    {/if}
  {/if}
</div>
