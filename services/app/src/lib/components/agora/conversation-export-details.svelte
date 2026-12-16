<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import type {
    ConversationExports,
    ExportDownload,
  } from "#lib/api/conversation-exports.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  import {
    exportDates,
    exportFailureMessages,
    exportStatuses,
  } from "./conversation-export-presentation.js";

  let {
    source,
    audience = "participant",
    exportSlugId,
    activityTitle,
    analysis,
  }: {
    source: ConversationExports;
    audience?: "management" | "participant";
    exportSlugId: string;
    activityTitle?: string;
    analysis?: Snippet;
  } = $props();
  const dates = exportDates();
  const uid = $props.id();
  const accountScope = $derived(source.accountScope);
  const queryKey = $derived(
    accountScope
      ? [
          "conversation-export",
          accountScope.userId,
          accountScope.conversationSlugId,
          audience,
          "status",
          exportSlugId,
        ]
      : ["conversation-export", uid, exportSlugId],
  );
  const detail = createQuery(() => ({
    ...safeReadRetry,
    queryKey,
    meta: {
      privateResultsUserId: accountScope?.userId,
      managedConversationSlugId:
        audience === "management"
          ? accountScope?.conversationSlugId
          : undefined,
    },
    async queryFn({ signal }) {
      try {
        return await source.status(exportSlugId, signal);
      } catch (error) {
        // Replace a previously authorized bundle, rather than leaving it in
        // query.data where a subsequent network failure could reveal it again.
        if (hasHttpStatus(error, [401, 403, 404, 410]))
          return { status: "unavailable" } as const;
        throw error;
      }
    },
    // Never reopen a private receipt or signed bundle from a previous visit.
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: (query) =>
      !query.state.error && query.state.data?.status === "processing"
        ? 3000
        : false,
  }));
  const bytes = new Intl.NumberFormat(getLocale(), {
    style: "unit",
    unit: "byte",
    unitDisplay: "short",
  });
  // Query retains stale data on refetch errors. A failed session or access
  // check must not leave the previous private download in the DOM.
  const report = $derived(
    detail.data?.status !== "unavailable" &&
      (!detail.isError || isTransientReadFailure(detail.error))
      ? detail.data
      : undefined,
  );
  const completed = $derived(
    report?.status === "completed" ? report : undefined,
  );
  const bundle = $derived(completed?.bundle);
  const reportExpires = $derived(
    completed ? Date.parse(completed.expiresAt) : 0,
  );
  let now = $derived(Math.max(Date.now(), detail.dataUpdatedAt));
  const linkExpires = $derived(bundle ? Date.parse(bundle.urlExpiresAt) : 0);
  const nextExpiry = $derived(
    reportExpires > now
      ? linkExpires > now
        ? Math.min(linkExpires, reportExpires)
        : reportExpires
      : undefined,
  );
  function updateClock() {
    now = Date.now();
  }
  function observeExpiry() {
    if (nextExpiry === undefined) return;
    const timer = window.setTimeout(
      updateClock,
      Math.min(2_147_483_647, nextExpiry - now),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }
  let downloadButton = $state<HTMLElement | null>(null);
  let downloading = $state(false);
  let downloadUnavailable = $state(false);
  let refreshRevision = $state(0);
  let refreshing = $state(false);
  async function refresh() {
    if (refreshing || downloading || detail.isFetching) return;
    refreshing = true;
    downloadUnavailable = false;
    try {
      await detail.refetch();
      // Recheck the separate report admission on manual refresh, not on
      // every processing poll.
      refreshRevision++;
    } finally {
      refreshing = false;
    }
  }
  async function download() {
    if (downloading || detail.isFetching) return;
    const opener = downloadButton;
    if (!opener) return;
    downloading = true;
    downloadUnavailable = false;
    try {
      const { data } = await detail.refetch({ throwOnError: true });
      if (!opener.isConnected || data?.status !== "completed") return;
      const file = data.bundle;
      if (
        !file ||
        Date.parse(data.expiresAt) <= Date.now() ||
        Date.parse(file.urlExpiresAt) <= Date.now() ||
        !source.acceptsDownload(file)
      ) {
        downloadUnavailable = true;
        return;
      }
      const link = document.createElement("a");
      link.href = file.downloadUrl;
      link.download = file.fileName;
      link.rel = "noreferrer";
      link.click();
    } catch {
      // The detail query exposes Retry and drops the previous bundle on denial.
    } finally {
      downloading = false;
    }
  }
</script>

{#snippet fileDownload(file: ExportDownload)}
  <div
    class="
      flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg
      border border-sky-lighter bg-sky-white p-3
    "
  >
    <div class="grid min-w-0 gap-1">
      <span class="font-semibold wrap-anywhere" dir="auto">{file.fileName}</span
      >
      <div class="flex flex-wrap gap-x-3 text-sm text-ink-light">
        <span>{bytes.format(file.fileSize)}</span>
      </div>
    </div>
    {#if accountScope}
      <Button
        bind:ref={downloadButton}
        variant="outline"
        size="control"
        loading={downloading}
        disabled={!downloading && detail.isFetching}
        class="max-w-full text-start wrap-anywhere whitespace-normal"
        onclick={download}
      >
        <span class="icon-[lucide--download] size-4 shrink-0" aria-hidden="true"
        ></span>
        {m.conversation_export_download({ name: file.fileName })}
      </Button>
      {#if downloadUnavailable}<p role="status"
          >{m.conversation_export_no_bundle()}</p
        >{/if}
    {:else if !source.acceptsDownload(file)}
      <p class="text-ink-light">{m.conversation_export_unavailable()}</p>
    {:else if Date.parse(file.urlExpiresAt) > now}
      <Button
        variant="outline"
        size="control"
        href={file.downloadUrl}
        download={file.fileName}
        rel="noreferrer"
        aria-label={m.conversation_export_download({ name: file.fileName })}
        class="max-w-full text-start wrap-anywhere whitespace-normal"
        onclick={(event: MouseEvent) => {
          const current = Date.now();
          if (
            current >= Math.min(reportExpires, Date.parse(file.urlExpiresAt))
          ) {
            event.preventDefault();
            now = current;
          }
        }}
      >
        <span class="icon-[lucide--download] size-4 shrink-0" aria-hidden="true"
        ></span>
        {m.conversation_export_download({ name: file.fileName })}
      </Button>
    {:else}
      <p class="text-ink-light">{m.conversation_export_link_expired()}</p>
    {/if}
  </div>
{/snippet}

<div class="grid min-w-0 gap-4 p-1" {@attach observeExpiry}>
  {#if report && activityTitle}
    <p class="font-semibold wrap-anywhere" dir="auto">{activityTitle}</p>
  {/if}
  <div class="flex flex-wrap items-center justify-between gap-2">
    {#if report}
      <time class="text-base font-semibold" datetime={report.createdAt}
        >{dates.format(Date.parse(report.createdAt))}</time
      >
    {/if}
    <Button
      variant="neutral"
      size="control"
      loading={refreshing}
      disabled={!refreshing && (detail.isFetching || downloading)}
      onclick={refresh}
    >
      {#if !refreshing}<span
          class="icon-[lucide--refresh-cw] size-4"
          aria-hidden="true"
        ></span>{/if}
      {m.conversation_export_refresh()}
    </Button>
  </div>
  {#if showReadRetry(detail)}
    <p role="alert">{m.conversation_export_read_error()}</p>
  {:else if detail.data?.status === "unavailable"}
    <p role="alert">{m.conversation_export_unavailable()}</p>
  {/if}
  {#if report}
    {@const status =
      report.status === "completed" && reportExpires <= now
        ? "expired"
        : report.status}
    <p role="status" class="font-medium">{exportStatuses[status]()}</p>
    {#if status === "expired"}
      <p class="text-ink-light">{m.conversation_export_expired_help()}</p>
    {:else if report.status === "failed" && report.failureReason}
      <p class="text-ink-light"
        >{exportFailureMessages[report.failureReason]()}</p
      >
    {:else if report.status === "cancelled"}
      {#if report.cancellationReason === "duplicate_in_batch"}
        <p class="text-ink-light">{m.conversation_export_duplicate()}</p>
      {:else if report.cancellationReason === "cooldown_active"}
        <p class="text-ink-light">{m.conversation_export_too_soon()}</p>
      {/if}
    {:else if report.status === "completed"}
      <p class="text-ink-light"
        >{m.conversation_export_expires({
          date: dates.format(Date.parse(report.expiresAt)),
        })}</p
      >
      {#if bundle}
        {@render fileDownload(bundle)}
      {:else}
        <p class="text-ink-light">{m.conversation_export_no_bundle()}</p>
      {/if}
    {/if}
    {#if analysis}
      {#key refreshRevision}{@render analysis()}{/key}
    {/if}
  {:else if detail.isPending && !showReadRetry(detail)}
    <p role="status">{m.conversation_export_loading()}</p>
  {/if}
</div>
