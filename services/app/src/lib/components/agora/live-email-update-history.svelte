<script lang="ts">
  import {
    createInfiniteQuery,
    createQuery,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import {
    projectEmailHistoryDetailOptions,
    projectEmailHistoryListOptions,
    projectEmailHistoryPreviewOptions,
    type ProjectEmailUpdateScope,
    type ProjectEmailUpdateStatus,
  } from "#lib/api/project-email-update.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { emailUpdateHref } from "./email-update-navigation.js";
  import EmailUpdateRenderedPreview from "./email-update-rendered-preview.svelte";
  import { loadMoreLinks } from "./load-more-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    scope,
    updateSlugId,
    onmissing,
  }: {
    scope: ProjectEmailUpdateScope;
    updateSlugId: string | undefined;
    onmissing: (
      reason:
        "context_not_found" | "conversation_not_found" | "update_not_found",
    ) => void;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const locale = $derived(getDisplayLocale());
  const date = $derived(
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
  function historyStatus(status: ProjectEmailUpdateStatus) {
    switch (status) {
      case "completed":
        return m.email_update_live_completed();
      case "completed_with_failures":
        return m.email_update_live_completed_with_failures();
      case "failed":
        return m.email_update_live_delivery_failed();
      case "stopping":
        return m.email_update_live_stopping();
      case "stopped":
        return m.email_update_live_stopped();
      case "preparing":
      case "queued":
      case "sending":
        return m.email_update_live_accepted();
    }
  }
  const listOptions = $derived(
    projectEmailHistoryListOptions({
      session,
      scope,
      locale,
      enabled: updateSlugId === undefined,
    }),
  );
  const list = createInfiniteQuery(() => listOptions);
  function loadMore() {
    return list.fetchNextPage({ cancelRefetch: false });
  }
  const detail = createQuery(() =>
    projectEmailHistoryDetailOptions({
      session,
      scope,
      locale,
      updateSlugId,
    }),
  );
  const activeRead = $derived(updateSlugId ? detail : list);
  const showRetry = $derived(showReadRetry(activeRead));
  const record = $derived(
    detail.data?.success &&
      (!detail.isError || isTransientReadFailure(detail.error))
      ? detail.data.record
      : undefined,
  );
  let previewOpen = $state(false);
  const preview = createQuery(() =>
    projectEmailHistoryPreviewOptions({
      session,
      scope,
      locale,
      updateSlugId: previewOpen ? record?.updateSlugId : undefined,
    }),
  );
  const failedPage = $derived(
    list.data?.pages.find((result) => !result.success),
  );
  const invalidCursor = $derived(
    failedPage?.success === false && failedPage.reason === "invalid_cursor",
  );
  const previewUnavailable = $derived(
    preview.data?.success === false &&
      preview.data.reason === "preview_unavailable",
  );
  const unavailable = $derived.by(() => {
    if (updateSlugId) {
      if (detail.data?.success === false) return detail.data.reason;
      if (
        previewOpen &&
        preview.data?.success === false &&
        preview.data.reason !== "preview_unavailable"
      )
        return preview.data.reason;
      if (hasHttpStatus(detail.error, 400)) return "update_not_found";
      if (hasHttpStatus(detail.error, 403)) return "context_not_found";
    } else {
      if (failedPage && failedPage.reason !== "invalid_cursor")
        return failedPage.reason;
      if (hasHttpStatus(list.error, 403)) return "context_not_found";
    }
  });
  const rows = $derived(
    !unavailable && (!list.isError || isTransientReadFailure(list.error))
      ? list.data?.pages.flatMap((result) =>
          result.success ? result.items : [],
        )
      : undefined,
  );
</script>

{#snippet readIssue(retry: () => void, loading: boolean)}
  <div role="status" class="grid justify-items-start gap-2">
    <p>{m.email_update_live_history_error()}</p>
    <Button variant="neutral" {loading} onclick={retry}
      >{m.project_create_retry()}</Button
    >
  </div>
{/snippet}

{#if unavailable}
  {@const reason = unavailable}
  <p
    class="sr-only"
    role="status"
    {@attach () => {
      untrack(() => {
        onmissing(reason);
      });
    }}
  >
    {m.email_update_section()}
  </p>
{:else}
  {#if updateSlugId}
    {#if showRetry}{@render readIssue(
        () => void detail.refetch(),
        detail.isFetching,
      )}{/if}
    {#if record}
      <Panel>
        <div class="grid gap-4">
          <div class="grid gap-1">
            <h2 class="text-panel-title font-semibold wrap-anywhere" dir="auto"
              >{record.subject}</h2
            >
            <time class="text-sm text-ink-light" datetime={record.acceptedAt}>
              {date.format(new Date(record.acceptedAt))}
            </time>
          </div>
          <p role="status">{historyStatus(record.status)}</p>
          <p
            >{m.email_update_live_counts({
              participants: formatExactAmount(record.audienceEstimate),
              owners: formatExactAmount(record.ownerCopyCount),
            })}</p
          >
          <div>
            <h3 class="font-semibold"
              >{m.email_update_workspace_activities()}</h3
            >
            <ul class="mt-2 grid list-inside list-disc gap-1 wrap-anywhere">
              {#each record.conversations as item (item.conversationSlugId)}
                <li><bdi>{item.title}</bdi></li>
              {/each}
            </ul>
          </div>
          <Button
            variant="neutral"
            class="justify-self-start"
            aria-expanded={previewOpen}
            onclick={() => {
              previewOpen = !previewOpen;
            }}>{m.email_update_compose_preview()}</Button
          >
          {#if previewOpen}
            {@const retryPreview = showReadRetry(preview) || previewUnavailable}
            {#if retryPreview}{@render readIssue(
                () => void preview.refetch(),
                preview.isFetching,
              )}{/if}
            {#if preview.data?.success && (!preview.isError || isTransientReadFailure(preview.error))}
              {#if preview.data.reconstructed}
                <p class="text-sm text-ink-light"
                  >{m.email_update_live_reconstructed()}</p
                >
              {/if}
              <EmailUpdateRenderedPreview html={preview.data.preview.html} />
            {:else if !retryPreview}
              <div
                role="progressbar"
                aria-label={m.email_update_compose_preview()}
              >
                <Skeleton class="h-48 w-full rounded-xl" />
              </div>
            {/if}
          {/if}
        </div>
      </Panel>
    {/if}
  {:else}
    {#if invalidCursor}{@render readIssue(
        () =>
          void cache.resetQueries({
            queryKey: listOptions.queryKey,
            exact: true,
          }),
        list.isFetching,
      )}{/if}
    {#if showRetry && (!list.isFetchNextPageError || !rows?.length)}{@render readIssue(
        () => void (list.isFetchNextPageError ? loadMore() : list.refetch()),
        list.isFetching,
      )}{/if}
    {#if rows?.length}
      <Panel>
        <ul class="divide-y divide-sky-lighter">
          {#each rows as item (item.updateSlugId)}
            {@const href = emailUpdateHref({
              ...scope,
              view: item.updateSlugId,
            })}
            <li>
              <Button
                {href}
                variant="unstyled"
                class="
                  grid w-full gap-1 rounded-sm py-4 text-start
                  hover:underline
                  focus-visible:outline-2 focus-visible:outline-primary-base
                "
              >
                <bdi class="font-semibold wrap-anywhere text-primary-base"
                  >{item.subject}</bdi
                >
                <time class="text-sm text-ink-light" datetime={item.acceptedAt}>
                  {date.format(new Date(item.acceptedAt))}
                </time>
              </Button>
            </li>
          {/each}
        </ul>
        {#if list.isFetchNextPageError}
          <p role="status">{m.email_update_live_history_error()}</p>
        {/if}
        {#if !invalidCursor && !list.isRefetchError}
          <InfiniteScroll
            more={list.hasNextPage}
            busy={list.isFetching}
            loadingMore={list.isFetchingNextPage}
            failed={list.isFetchNextPageError}
            {loadMore}
            onmanual={(event: MouseEvent) =>
              void loadMoreLinks({ event, load: loadMore })}
          />
        {/if}
      </Panel>
    {:else if rows}
      <Panel><p>{m.email_update_workspace_empty()}</p></Panel>
    {/if}
  {/if}
  {#if activeRead.isPending && !showRetry}
    <div
      role="progressbar"
      aria-label={m.email_update_sent()}
      class="grid divide-y divide-sky-lighter"
    >
      {#each updateSlugId ? ["w-2/3"] : ["w-2/3", "w-1/2", "w-3/4"] as width (width)}
        <div class="grid gap-3 py-4">
          <Skeleton class={width} />
          <Skeleton class="w-1/3" />
        </div>
      {/each}
    </div>
  {/if}
{/if}
