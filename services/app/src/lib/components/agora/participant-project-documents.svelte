<script lang="ts">
  import { onDestroy } from "svelte";

  import type { Client } from "#lib/api/generated/client/index.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { onNavigate } from "$app/navigation";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import ProjectDocumentList from "./project-document-list.svelte";

  let {
    documentCount,
    userId,
    ...scope
  }: {
    documentCount: number;
    projectAddress: string;
    expectedIdentity: string;
    locale: Locale;
    userId: string | undefined;
    publicClient: Client | undefined;
  } = $props();

  let open = $state(false);
  let visit = $state.raw<{
    userId: string | undefined;
    controller: AbortController;
  }>();
  let unavailable = $state(false);
  let opener = $state.raw<HTMLButtonElement | null>(null);

  function setOpen(next: boolean) {
    visit?.controller.abort();
    if (next) {
      // Retry keeps the opening reader, even if discovery has since finished.
      visit = {
        userId: open && visit ? visit.userId : userId,
        controller: new AbortController(),
      };
      unavailable = false;
    }
    open = next;
  }

  function leave() {
    setOpen(false);
    visit = undefined;
  }
  function retireSignedVisit() {
    if (visit?.userId !== undefined && visit.userId !== userId) leave();
  }
  $effect.pre(retireSignedVisit);
  onNavigate(({ shallow }) => {
    if (!shallow) leave();
  });
  onDestroy(() => visit?.controller.abort());

  function focusRetry(node: HTMLElement) {
    const frame = requestAnimationFrame(() => {
      if (open) node.querySelector("button")?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
</script>

<svelte:window onpagehide={leave} />

<Button
  variant="neutral"
  size="control"
  class="
    min-h-11 w-fit max-w-full rounded-xl text-start whitespace-normal
    text-ink-light
  "
  aria-haspopup="dialog"
  aria-expanded={open}
  bind:ref={opener}
  onclick={() => {
    setOpen(true);
  }}
>
  <span class="icon-[lucide--files] size-5 shrink-0" aria-hidden="true"></span>
  {m.project_documents()}
  <bdi class="rounded-sm bg-sky-lighter px-1 text-xs"
    >{formatExactAmount(documentCount)}</bdi
  >
</Button>

{#if visit}
  <Dialog
    variant="participant-action"
    bind:open={() => open, setOpen}
    title={m.project_documents_title()}
    dir={getTextDirection()}
    rootProps={{
      onOpenChangeComplete(next) {
        if (!next && !open) visit = undefined;
      },
    }}
    contentProps={{
      class:
        documentCount > 8
          ? "[&>[data-dialog-scroll-body]]:h-[min(32rem,var(--dialog-height))]"
          : undefined,
      onCloseAutoFocus(event: Event) {
        if (!opener?.isConnected) return;
        event.preventDefault();
        opener.focus({ preventScroll: true });
      },
    }}
  >
    {#if unavailable}
      <div {@attach focusRetry}>
        <ReadRetry
          message={m.project_document_unavailable()}
          loading={false}
          retry={() => {
            setOpen(true);
          }}
        />
      </div>
    {:else}
      {#key visit}
        <ProjectDocumentList
          {...scope}
          userId={visit.userId}
          {documentCount}
          {open}
          signal={visit.controller.signal}
          onunavailable={() => {
            visit?.controller.abort();
            unavailable = true;
          }}
        />
      {/key}
    {/if}
  </Dialog>
{/if}
