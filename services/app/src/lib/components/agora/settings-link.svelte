<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { browser } from "$app/env";
  import Button from "$ui/shared/button.svelte";
  import { copyTextWithFeedback } from "$ui/shared/toast.js";

  let {
    label,
    href,
    slug,
    hint,
  }: {
    label: string;
    href: string | undefined;
    slug?: string;
    hint?: string;
  } = $props();
  const url = $derived(
    browser && href ? new URL(href, location.origin).href : undefined,
  );
</script>

<div
  class="
    grid min-w-0 gap-1.5 text-sm wrap-anywhere
    max-sm:mx-1
  "
>
  <div class="flex flex-wrap items-center justify-between gap-x-3">
    <span class="font-medium">{label}</span>
    {#if url}
      <Button
        variant="quiet"
        size="control"
        class="scroll-my-2 px-2 whitespace-normal"
        aria-label={`${m.project_workspace_copy_link()} · ${label}`}
        onclick={() => {
          if (url)
            void copyTextWithFeedback({
              text: url,
              successMessage: m.participant_share_copied(),
              failureMessage: m.participant_share_copy_fallback(),
            });
        }}
      >
        <span class="icon-[lucide--copy] size-4" aria-hidden="true"></span>
        {m.project_workspace_copy_link()}
      </Button>
    {/if}
  </div>
  {#if url && href}
    <Button
      {href}
      target="_blank"
      rel="noopener noreferrer"
      variant="unstyled"
      class="
        inline-flex min-w-0 scroll-my-2 items-center gap-1 justify-self-start
        text-primary-dark underline underline-offset-2
      "
    >
      <bdi dir="ltr" class="wrap-anywhere">{url}</bdi>
      <span
        class="icon-[lucide--external-link] size-4 shrink-0"
        aria-hidden="true"
      ></span>
    </Button>
  {/if}
  {#if slug}
    <code
      dir="ltr"
      class="
        w-fit max-w-full rounded-sm border border-sky-lighter bg-sky-lightest
        px-2 py-1 wrap-anywhere select-all
      ">{slug}</code
    >
  {/if}
  {#if hint}<p class="text-ink-light">{hint}</p>{/if}
</div>
