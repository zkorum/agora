<script lang="ts">
  import { onMount } from "svelte";

  import type { Client } from "#lib/api/generated/client/index.js";
  import type { PostApiV1ProjectDocumentAccessResponse } from "#lib/api/generated/types.gen.js";
  import {
    accessProjectDocument,
    canPreviewProjectDocument,
    type ProjectDocument,
    type ProjectDocumentVersion,
  } from "#lib/api/participant-project-documents.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import { getDialogHistory } from "$ui/shared/dialog-views.js";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  let {
    item,
    version,
    projectSlug,
    locale,
    client,
    signal: visit,
    onerror,
  }: {
    item: ProjectDocument;
    version: ProjectDocumentVersion;
    projectSlug: string;
    locale: Locale;
    client: Client | undefined;
    signal: AbortSignal;
    onerror: (failure: { error: unknown; signed: boolean }) => void;
  } = $props();

  const formats = {
    "text/html": "HTML",
    "application/pdf": "PDF",
    "text/plain": "TXT",
    "text/markdown": "Markdown",
    "text/csv": "CSV",
    "application/json": "JSON",
  };
  const size = $derived.by(() => {
    const bytes = version.byteSize;
    const scale = bytes >= 1_000_000 ? 1_000_000 : bytes >= 1000 ? 1000 : 1;
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: scale === 1 ? "byte" : scale === 1000 ? "kilobyte" : "megabyte",
      maximumFractionDigits: 1,
    }).format(bytes / scale);
  });
  const owner = $derived(version.audience === "owner");
  const label = $derived(
    item.versions.owner
      ? owner
        ? m.project_document_facilitator()
        : m.project_document_participant()
      : undefined,
  );
  const title = $derived(label ? `${item.name} · ${label}` : item.name);
  const canPreview = $derived(canPreviewProjectDocument(version));
  const history = getDialogHistory();
  const historyOwner = $props.id();
  type Mode = "inline" | "download";
  let opener = $state.raw<HTMLButtonElement | null>(null);
  let refresh = $state.raw<HTMLButtonElement | null>(null);
  let downloadButton: HTMLElement | undefined;
  let preview = $state<boolean>();
  let access = $state.raw<PostApiV1ProjectDocumentAccessResponse>();
  let downloadGrant = $state.raw<PostApiV1ProjectDocumentAccessResponse>();
  let pending = $state<Mode>();
  let failed = $state<Mode>();
  let frameLoading = $state(false);
  let request: AbortController | undefined;

  function trackPreview() {
    if (!preview) return;
    return history?.track({
      owner: historyOwner,
      dismiss: () => {
        setPreview(false);
      },
      reopen: () => {
        if (!visit.aborted && opener?.isConnected && canPreview)
          setPreview(true);
      },
    });
  }
  $effect(trackPreview);

  onMount(() => {
    function dismiss() {
      request?.abort();
      preview = undefined;
      access = undefined;
      downloadGrant = undefined;
    }
    visit.addEventListener("abort", dismiss);
    return () => {
      visit.removeEventListener("abort", dismiss);
      request?.abort();
      history?.forget(historyOwner);
    };
  });

  async function load({
    mode,
    retryButton,
  }: {
    mode: Mode;
    retryButton?: Element | null;
  }) {
    if (visit.aborted || pending) return;
    downloadGrant = undefined;
    request = new AbortController();
    const { signal } = request;
    pending = mode;
    if (failed !== mode) failed = undefined;
    try {
      const result = await accessProjectDocument({
        client,
        projectSlug,
        documentId: item.documentId,
        version,
        mode,
        locale,
        signal,
      });
      if (signal.aborted) return;
      if (mode === "download") downloadGrant = result;
      else {
        access = result;
        frameLoading = true;
      }
      // Move focus before the dialog's focus trap sees Retry disappear.
      if (
        retryButton instanceof HTMLButtonElement &&
        retryButton.isConnected &&
        document.activeElement === retryButton
      ) {
        (mode === "download" ? downloadButton : refresh)?.focus({
          preventScroll: true,
        });
      }
      failed = preview && !access ? "inline" : undefined;
    } catch (error) {
      if (signal.aborted) return;
      failed = mode;
      onerror({ error, signed: owner });
    } finally {
      if (!signal.aborted) pending = undefined;
    }
  }

  function setPreview(open: boolean) {
    request?.abort();
    pending = undefined;
    access = undefined;
    downloadGrant = undefined;
    failed = undefined;
    frameLoading = false;
    downloadButton = undefined;
    preview = open;
    if (open) void load({ mode: "inline" });
  }
</script>

{#snippet recovery(mode: Mode)}
  <ReadRetry
    message={m.project_document_failed()}
    loading={pending === mode}
    retry={() => void load({ mode, retryButton: document.activeElement })}
  />
{/snippet}

{#snippet download(compact: boolean)}
  <Button
    variant="neutral"
    size="control"
    class="min-h-11 max-w-full px-3 wrap-anywhere whitespace-normal"
    loading={pending === "download"}
    disabled={pending === "inline"}
    aria-label={`${m.project_document_download()}: ${title}`}
    title={m.project_document_download()}
    onclick={(event: MouseEvent) => {
      if (event.currentTarget instanceof HTMLElement)
        downloadButton = event.currentTarget;
      void load({ mode: "download" });
    }}
  >
    <span class="icon-[lucide--download] size-4 shrink-0" aria-hidden="true"
    ></span>
    <span class={compact ? "max-sm:sr-only" : undefined}
      >{m.project_document_download()}</span
    >
  </Button>
{/snippet}

<div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
  <div class="min-w-0 wrap-anywhere">
    {#if label}
      <p class="flex items-center gap-1 font-medium">
        {#if owner}
          <span class="icon-[lucide--lock] size-4 shrink-0" aria-hidden="true"
          ></span>
        {/if}
        {label}
      </p>
    {/if}
    <p class="text-sm text-ink-light">
      <bdi>{formats[version.contentType]}</bdi> · <bdi>{size}</bdi>
    </p>
  </div>
  <div class="flex min-w-0 flex-wrap gap-2">
    {#if canPreview}
      <Button
        variant="outline"
        size="control"
        class="min-h-11 max-w-full px-3 wrap-anywhere whitespace-normal"
        aria-haspopup="dialog"
        aria-expanded={preview === true}
        aria-label={`${m.project_document_preview()}: ${title}`}
        disabled={pending === "download"}
        bind:ref={opener}
        onclick={() => {
          setPreview(true);
        }}
      >
        <span class="icon-[lucide--eye] size-4 shrink-0" aria-hidden="true"
        ></span>
        {m.project_document_preview()}
      </Button>
    {/if}
    {@render download(false)}
  </div>
  {#if failed === "download" && !preview}
    {@render recovery("download")}
  {/if}
</div>

<!-- Cross-origin links can navigate the app on storage errors. Attachments
     download externally; a document loading in this frame means failure. -->
{#key downloadGrant}
  {#if downloadGrant}
    <iframe
      hidden
      {title}
      sandbox="allow-downloads"
      referrerpolicy="no-referrer"
      src={downloadGrant.url}
      onload={(event) => {
        if (visit.aborted || !downloadGrant || !event.currentTarget.isConnected)
          return;
        downloadGrant = undefined;
        failed = "download";
      }}
    ></iframe>
  {/if}
{/key}

{#snippet toolbar()}
  <div
    class="
      flex min-w-0 flex-1 items-center gap-2
      max-sm:basis-full
    "
  >
    {#if owner}
      <span class="icon-[lucide--lock] size-4 shrink-0" aria-hidden="true"
      ></span>
    {/if}
    <bdi class="min-w-0 truncate font-semibold" lang={item.languageCode} {title}
      >{item.name}</bdi
    >
    {#if label}<span class="max-w-1/2 shrink-0 truncate text-xs text-ink-light"
        >{label}</span
      >{/if}
  </div>
  <Button
    variant="neutral"
    size="icon"
    bind:ref={refresh}
    aria-label={m.refresh()}
    title={m.refresh()}
    aria-busy={pending === "inline"}
    aria-disabled={pending === "inline"}
    disabled={pending === "download"}
    onclick={() => void load({ mode: "inline" })}
  >
    <span class="icon-[lucide--refresh-cw] size-4" aria-hidden="true"></span>
  </Button>
  {@render download(true)}
{/snippet}

{#snippet exit()}
  {m.workspace_dialog_close()}
{/snippet}

{#if preview !== undefined}
  <Dialog
    bind:open={() => preview === true, setPreview}
    variant={{ toolbar, exit }}
    {title}
    dir={getTextDirection()}
    rootProps={{
      onOpenChangeComplete(open) {
        if (!open && !preview) preview = undefined;
      },
    }}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        if (visit.aborted || !opener?.isConnected) return;
        event.preventDefault();
        opener.focus({ preventScroll: true });
      },
    }}
  >
    {#if failed}
      <div class="p-3">
        {@render recovery(failed)}
      </div>
    {/if}
    <div class="relative min-h-0 flex-1">
      {#key access}
        {@const current = access}
        {@const loaded = () => {
          if (current === access) frameLoading = false;
        }}
        {#if current?.contentType === "text/html"}
          <iframe
            {title}
            sandbox={current.htmlScriptsEnabled ? "allow-scripts" : ""}
            referrerpolicy="no-referrer"
            src={current.url}
            onload={loaded}
            class="absolute inset-0 size-full border-0 bg-white"
          ></iframe>
        {:else if current?.contentType === "application/pdf" && canPreview}
          <iframe
            {title}
            referrerpolicy="no-referrer"
            src={current.url}
            onload={loaded}
            class="absolute inset-0 size-full border-0"
          ></iframe>
        {/if}
      {/key}
      {#if pending === "inline" || frameLoading}
        <div
          aria-hidden={!!failed}
          class="
            pointer-events-none absolute inset-x-0 top-3 flex justify-center
          "
        >
          <LoadingStatus label={m.project_document_loading()} delayMs={200} />
        </div>
      {/if}
    </div>
  </Dialog>
{/if}
