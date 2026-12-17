<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import ConversationBadge from "./conversation-badge.svelte";
  import type { LinkedConversationCreditView } from "./view-types.js";

  let {
    credit,
    targetTitle,
    dir,
    compact = false,
  }: {
    credit: LinkedConversationCreditView;
    targetTitle: string;
    dir: "ltr" | "rtl";
    compact?: boolean;
  } = $props();
  const source = $derived(credit.source);
  function displayTitle(title: string) {
    return title.trim() || m.project_workspace_activity_untitled();
  }
  const label = $derived(
    source
      ? displayTitle(source.title)
      : m.linked_conversation_project_unavailable(),
  );
  const description = $derived(source?.description?.trim());
  let open = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
</script>

{#if source}
  <Button
    variant={compact ? "unstyled" : "neutral"}
    size="control"
    class={compact
      ? `
        inline-flex min-h-7 max-w-full min-w-0 cursor-pointer items-center
        gap-1.5 justify-self-start rounded-sm text-start text-sm text-ink-light
        [--conversation-icon-padding:3px]
        hover:text-primary-dark hover:underline
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-primary-base
      `
      : "max-w-full min-w-0 justify-self-start text-start"}
    aria-label={m.linked_conversation_credit_from({ title: label })}
    aria-haspopup="dialog"
    aria-expanded={open}
    bind:ref={trigger}
    onclick={() => (open = true)}
  >
    {#if compact}
      <span
        class="icon-[lucide--link-2] size-3.5 shrink-0 text-ink-light"
        aria-hidden="true"
      ></span>
    {/if}
    <ConversationBadge kind={source.conversationType} variant="icon" />
    <bdi class="min-w-0 wrap-anywhere whitespace-normal">{label}</bdi>
  </Button>
{:else}
  <span class="inline-flex min-w-0 items-center gap-2 text-sm text-ink-light">
    <span class="icon-[lucide--unlink-2] size-4 shrink-0" aria-hidden="true"
    ></span>
    {label}
  </span>
{/if}

{#if open}
  <Dialog
    title={m.linked_conversation_preview_title({
      title: displayTitle(targetTitle),
    })}
    {dir}
    closeLabel={m.workspace_dialog_close()}
    bind:open
    contentProps={{
      class: "sm:max-w-md",
      onCloseAutoFocus(event: Event) {
        if (trigger?.isConnected) {
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }
      },
    }}
  >
    {#snippet headerSummary()}
      <div
        class="
          flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink-light
        "
      >
        {#if source}
          <ConversationBadge kind={source.conversationType} />
          <span aria-hidden="true">·</span>
        {/if}
        <span>{m.linked_conversation_project_label()}</span>
      </div>
    {/snippet}
    <div class="mt-3 grid min-w-0 justify-items-start gap-2">
      <h3
        dir="auto"
        class="min-w-0 text-xl font-semibold wrap-anywhere text-ink-dark"
        >{label}</h3
      >
      {#if description && description !== label}
        <p
          dir="auto"
          class="min-w-0 wrap-anywhere whitespace-pre-line text-ink-base"
          >{description}</p
        >
      {/if}
    </div>
    {#snippet footer()}
      <div
        class="
          flex w-full flex-wrap justify-end gap-2
          *:min-w-0 *:wrap-anywhere *:whitespace-normal
          max-sm:flex-col
        "
      >
        {#if source?.href}
          <Button href={source.href} variant="neutral" size="control">
            {m.linked_conversation_project_view()}
          </Button>
        {/if}
        <Button variant="solid" size="control" onclick={() => (open = false)}>
          {m.help_dialog_done()}
        </Button>
      </div>
    {/snippet}
  </Dialog>
{/if}
