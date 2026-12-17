<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  let {
    children,
    reason,
    editLabel = m.authoring_edit_statement(),
    removeLabel = m.authoring_delete_statement(),
    editDisabled = false,
    removeDisabled = false,
    confirmRemoval = false,
    busy = false,
    onedit,
    onremove,
    onundo,
  }: {
    children: Snippet;
    reason?: string;
    editLabel?: string;
    removeLabel?: string;
    editDisabled?: boolean;
    removeDisabled?: boolean;
    confirmRemoval?: boolean;
    busy?: boolean;
    onedit?: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
    onremove?: (event: MouseEvent) => void;
    onundo?: () => void;
  } = $props();
  const contentId = $props.id();
</script>

<div
  class="
    flex min-w-0 items-center gap-1 rounded-xl border border-sky-lighter
    bg-sky-white px-3 py-2
  "
>
  <div
    class="relative isolate min-w-0 flex-1 rounded-lg px-1 py-3 wrap-anywhere"
  >
    <div id={contentId} class="[&_a]:relative [&_a]:z-1">
      {@render children()}
      {#if reason}
        <p class="mt-1 text-sm text-ink-light">{reason}</p>
      {/if}
    </div>
    {#if onedit}
      <!-- Keep the rich document and its links outside the edit button. -->
      <Button
        variant="unstyled"
        class="
          absolute inset-0 cursor-pointer rounded-lg
          focus-visible:outline-2 focus-visible:outline-primary-base
          enabled:hover:bg-primary-base/5
          disabled:pointer-events-none
        "
        aria-haspopup="dialog"
        aria-describedby={contentId}
        disabled={busy || editDisabled}
        onclick={onedit}><span class="sr-only">{editLabel}</span></Button
      >
    {/if}
  </div>
  {#if onundo}
    <Button
      variant="quiet"
      size="icon"
      aria-label={m.published_activity_review_undo()}
      title={m.published_activity_review_undo()}
      aria-describedby={contentId}
      disabled={busy}
      onclick={onundo}
    >
      <span
        class="
          icon-[lucide--undo-2] size-4
          rtl:-scale-x-100
        "
        aria-hidden="true"
      ></span>
    </Button>
  {/if}
  {#if onremove}
    <Button
      variant="quiet"
      size="icon"
      aria-label={removeLabel}
      title={removeLabel}
      aria-describedby={contentId}
      aria-haspopup={confirmRemoval ? "dialog" : undefined}
      disabled={busy || removeDisabled}
      onclick={onremove}
    >
      <span
        class="icon-[lucide--trash-2] size-4 text-ink-light"
        aria-hidden="true"
      ></span>
    </Button>
  {/if}
</div>
