<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import { tick } from "svelte";

  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1AbuseReportMine } from "#lib/api/generated/sdk.gen.js";
  import { readPrivatePage } from "#lib/api/private-page.js";
  import { safeReadRetry, showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    localStatuses,
    reasons,
    reportSubjects,
    siteStatuses,
  } from "./abuse-report.js";
  let { userId, client }: { userId: string; client: Client } = $props();
  const cache = useQueryClient();
  const date = $derived(
    new Intl.DateTimeFormat(getLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
  const first = (): string | undefined => undefined;
  const history = createInfiniteQuery(() => ({
    queryKey: ["abuse-reports", userId],
    meta: { privateResultsUserId: userId },
    gcTime: 0,
    ...safeReadRetry,
    initialPageParam: first(),
    queryFn: async ({ pageParam, signal, queryKey }) =>
      await readPrivatePage({
        client: cache,
        queryKey,
        signal,
        read: async () =>
          (
            await postApiV1AbuseReportMine({
              client,
              body: { before: pageParam },
              signal,
              throwOnError: true,
            })
          ).data,
      }),
    getNextPageParam: (page) => page.next,
  }));
  const reports = $derived(
    history.data?.pages.flatMap((page) => page.reports) ?? [],
  );
  const showRetry = $derived(showReadRetry(history));
  const listId = $props.id();
  let focusPending = $state(false);

  async function loadReports(event: MouseEvent) {
    if (showRetry && !history.isFetchNextPageError) {
      await history.refetch();
      return;
    }
    const firstNew = reports.length;
    // Keep the final page's button mounted until focus leaves it, so the
    // dialog doesn't send focus back to its first control.
    focusPending = document.activeElement === event.currentTarget;
    try {
      const result = await history.fetchNextPage();
      if (!result.isSuccess) return;
      await tick();
      if (focusPending)
        document
          .getElementById(listId)
          ?.querySelectorAll("article")
          [firstNew]?.focus();
    } finally {
      focusPending = false;
    }
  }
</script>

{#if history.isPending && !showRetry}
  <div role="progressbar" aria-label={m.abuse_history()} class="grid gap-2">
    <Skeleton class="w-2/3" />
    <Skeleton class="w-1/3" />
    <Skeleton class="w-1/2" />
  </div>
{:else if !reports.length && !showRetry}
  <p class="grid justify-items-center gap-3 py-8 text-center text-ink-light">
    <span class="icon-[lucide--flag] size-8" aria-hidden="true"></span>
    {m.abuse_no_reports()}
  </p>
{:else if reports.length}
  <div
    id={listId}
    class="min-w-0 divide-y divide-sky-lighter text-sm wrap-anywhere"
  >
    {#each reports as report (report.reportSlugId)}
      <article
        tabindex="-1"
        class="
          grid gap-2 py-4
          first:pt-0
          last:pb-0
          focus-visible:outline-2 focus-visible:-outline-offset-2
          focus-visible:outline-primary-base
        "
      >
        <header class="grid gap-1">
          <h3 class="text-base font-semibold text-ink-darker">
            {reasons[report.reason]()}
          </h3>
          <p
            class="
              flex flex-wrap justify-between gap-x-3 gap-y-1 text-ink-light
            "
          >
            {reportSubjects[report.kind]()}
            <time datetime={report.createdAt}>
              {date.format(new Date(report.createdAt))}
            </time>
          </p>
        </header>
        <dl class="grid grid-cols-2 gap-x-3 gap-y-1">
          <dt class="text-ink-light">{m.brand_name()}</dt>
          <dd class="text-end font-medium">
            {siteStatuses[report.siteStatus]()}
          </dd>
          {#if report.facilitatorStatus}
            <dt class="text-ink-light">{m.abuse_facilitators()}</dt>
            <dd class="text-end font-medium">
              {localStatuses[report.facilitatorStatus]()}
            </dd>
          {/if}
        </dl>
        <p class="flex items-center gap-1 text-xs text-ink-light">
          <span class="sr-only select-none">{m.abuse_history_id()}</span>
          <span class="icon-[lucide--hash] size-3 shrink-0" aria-hidden="true"
          ></span>
          <bdi dir="ltr" class="font-mono select-text"
            >{report.reportSlugId}</bdi
          >
        </p>
      </article>
    {/each}
  </div>
{/if}
{#if showRetry || history.hasNextPage || focusPending}
  <Button
    class="justify-self-center"
    variant={showRetry ? "neutral" : "quiet"}
    loading={showRetry ? history.isFetching : history.isFetchingNextPage}
    disabled={!showRetry && history.isRefetching}
    onblur={() => (focusPending = false)}
    onclick={loadReports}
  >
    {showRetry ? m.auth_retry() : m.abuse_more()}
  </Button>
{/if}
