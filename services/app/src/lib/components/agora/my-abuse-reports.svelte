<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";

  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1AbuseReportMine } from "#lib/api/generated/sdk.gen.js";
  import { readPrivatePage } from "#lib/api/private-page.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  import {
    localStatuses,
    reasons,
    reportLabels,
    siteStatuses,
  } from "./abuse-report.js";
  let { userId, client }: { userId: string; client: Client } = $props();
  let expanded = $state(false);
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
    enabled: expanded,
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
</script>

<div class="grid gap-3">
  <Button
    class="justify-self-start"
    variant="neutral"
    aria-expanded={expanded}
    onclick={() => {
      expanded = !expanded;
    }}>{m.abuse_history()}</Button
  >
  {#if expanded}
    {#if history.isPending}<p role="status">{m.project_create_loading()}</p>
    {:else if !reports.length && !history.isError}<p>{m.abuse_no_reports()}</p
      >{/if}
    {#each reports as report (report.reportSlugId)}
      <article class="grid gap-1 border-t border-sky-lighter pt-3 text-sm">
        <strong
          >{reportLabels[report.kind]()} · {reasons[report.reason]()}</strong
        >
        <time datetime={report.createdAt}
          >{date.format(new Date(report.createdAt))}</time
        >
        <p>Agora: {siteStatuses[report.siteStatus]()}</p>
        {#if report.facilitatorStatus}<p
            >{m.abuse_facilitators()}: {localStatuses[
              report.facilitatorStatus
            ]()}</p
          >{/if}
        <bdi class="text-xs wrap-anywhere text-ink-light"
          >{report.reportSlugId}</bdi
        >
      </article>
    {/each}
    {#if history.isError}
      <Button
        variant="neutral"
        onclick={() =>
          void (history.isFetchNextPageError
            ? history.fetchNextPage()
            : history.refetch())}>{m.auth_retry()}</Button
      >
    {:else if history.hasNextPage}
      <Button
        variant="quiet"
        loading={history.isFetching}
        onclick={() => void history.fetchNextPage()}>{m.abuse_more()}</Button
      >
    {/if}
  {/if}
</div>
