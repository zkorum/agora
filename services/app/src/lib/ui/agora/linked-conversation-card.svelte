<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";
  import Icon from "$ui/shared/icon.svelte";

  import ConversationBadge from "./conversation-badge.svelte";

  let {
    kind,
    title,
    href,
    followUp = false,
  }: {
    kind: ConversationViewKind;
    followUp?: boolean;
    title?: string;
    href?: string;
  } = $props();

  const cardClass = `
    flex w-fit max-w-full min-w-0 items-center gap-2.5 rounded-xl border
    border-sky-lighter bg-sky-off-white px-3 py-2 text-ink-dark
  `;
</script>

{#snippet content()}
  <ConversationBadge {kind} variant="icon" />
  <span class="max-w-sm min-w-0">
    <span class="block text-xs wrap-anywhere text-ink-light">
      {followUp
        ? m.linked_conversation_follow_up()
        : m.linked_conversation_project_label()}
    </span>
    {#if title}
      <bdi class="block truncate text-sm font-medium" {title}>{title}</bdi>
    {/if}
  </span>
{/snippet}

{#if href}
  <Button
    variant="unstyled"
    {href}
    class={[
      cardClass,
      `
        cursor-pointer no-underline
        hover:border-primary-lighter hover:bg-primary-lightest
        hover:text-primary-dark
        focus-visible:outline-2 focus-visible:outline-offset-2
        focus-visible:outline-primary-base
        motion-safe:transition-colors
      `,
    ]}
  >
    {@render content()}
    <Icon name="chevronForward" size={16} />
  </Button>
{:else}
  <div class={cardClass}>
    {@render content()}
  </div>
{/if}
