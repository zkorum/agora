<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  let {
    translated,
    sourceLanguageLabel,
    status,
    action,
    unavailable = false,
    trigger = $bindable(null),
    ontoggle,
    children,
    ...attachments
  }: {
    translated: boolean;
    sourceLanguageLabel?: string;
    status?: string | { retryAt: number; locale: Locale };
    action?: "cancel" | "check";
    unavailable?: boolean;
    trigger?: HTMLButtonElement | null;
    ontoggle: () => void;
    children?: Snippet;
  } = $props();

  const label = $derived.by(() => {
    if (action === "cancel") return m.project_create_cancel();
    if (action === "check") return m.project_create_check_again();
    if (!translated) return m.participant_translation_show_translation();
    return sourceLanguageLabel
      ? m.participant_translation_show_original_language({
          language: sourceLanguageLabel,
        })
      : m.participant_translation_show_original();
  });

  function activate(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (unavailable) return;
    trigger?.focus({ preventScroll: true });
    ontoggle();
  }
</script>

<div
  {...attachments}
  class="
    flex max-w-full min-w-0 flex-wrap items-center gap-x-2 text-sm wrap-anywhere
    whitespace-normal text-ink-light
  "
>
  <span
    role="status"
    class="
      inline-flex min-w-0 items-center gap-1
      empty:sr-only
    "
  >
    {#if typeof status === "object"}
      {m.participant_translation_limited({
        time: new Intl.DateTimeFormat(status.locale, {
          dateStyle: "short",
          timeStyle: "medium",
        }).format(status.retryAt),
      })}
    {:else if status}
      {status}
    {:else if translated}
      <span
        class="icon-[lucide--sparkles] size-3.5 shrink-0 opacity-70"
        aria-hidden="true"
      ></span>
      {m.participant_translation_translated()}
    {/if}
  </span>
  <Button
    bind:ref={trigger}
    type="button"
    variant="unstyled"
    class="
      relative min-h-8 max-w-full min-w-0 cursor-pointer rounded-sm text-start
      font-medium wrap-anywhere whitespace-normal text-primary-base
      hover:underline
      focus-visible:outline-2 focus-visible:outline-primary-base
      aria-disabled:cursor-default aria-disabled:text-ink-light
      aria-disabled:opacity-75
      aria-disabled:hover:no-underline
    "
    aria-disabled={unavailable}
    onclick={activate}
  >
    {label}
  </Button>
  {@render children?.()}
</div>
