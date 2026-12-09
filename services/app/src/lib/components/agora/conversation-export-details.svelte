<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import type {
    ConversationExports,
    ExportDownload,
  } from "#lib/api/conversation-exports.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  type Report = Awaited<ReturnType<ConversationExports["status"]>>;

  let {
    source,
    exportSlugId,
    dates,
    statuses,
  }: {
    source: ConversationExports;
    exportSlugId: string;
    dates: Intl.DateTimeFormat;
    statuses: Record<Report["status"], () => string>;
  } = $props();
  const uid = $props.id();
  const detail = createQuery(() => ({
    ...safeReadRetry,
    queryKey: ["conversation-export", uid, exportSlugId],
    queryFn: () => source.status(exportSlugId),
    gcTime: 0,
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
  const report = $derived(detail.isSuccess ? detail.data : undefined);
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
    {#if !source.acceptsDownload(file)}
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
  <div class="flex flex-wrap items-center justify-between gap-2">
    {#if report}
      <time class="text-base font-semibold" datetime={report.createdAt}
        >{dates.format(Date.parse(report.createdAt))}</time
      >
    {/if}
    <Button
      variant="neutral"
      size="control"
      disabled={detail.isFetching}
      onclick={() => void detail.refetch()}
    >
      <span class="icon-[lucide--refresh-cw] size-4" aria-hidden="true"></span>
      {m.conversation_export_refresh()}
    </Button>
  </div>
  {#if detail.isError}<p role="alert">{m.conversation_export_read_error()}</p
    >{/if}
  {#if report}
    {@const status =
      report.status === "completed" && reportExpires <= now
        ? "expired"
        : report.status}
    <p role="status" class="font-medium">{statuses[status]()}</p>
    {#if status === "expired"}
      <p class="text-ink-light">{m.conversation_export_expired_help()}</p>
    {:else if report.status === "completed"}
      <p class="text-ink-light"
        >{m.conversation_export_expires({
          date: dates.format(Date.parse(report.expiresAt)),
        })}</p
      >
      {#if bundle}
        {@render fileDownload(bundle)}
      {:else}
        <p class="text-ink-light">{m.conversation_export_unavailable()}</p>
      {/if}
    {/if}
  {:else if detail.isPending}
    <p role="status">{m.conversation_export_loading()}</p>
  {/if}
</div>
