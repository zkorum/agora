<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { LinkedCatalogSource } from "$logic/agora/linked-conversation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import { conversationKinds } from "$ui/shared/conversation-kinds.js";
  import Dialog from "$ui/shared/dialog.svelte";
  import SearchableOptionList from "$ui/shared/searchable-option-list.svelte";

  import {
    managementConversationHref,
    managementDraftHref,
  } from "./management-navigation.js";

  let { followUps }: { followUps: readonly LinkedCatalogSource[] } = $props();
  let open = $state(false);
  let trigger = $state.raw<HTMLButtonElement | null>(null);
  const countId = $props.id();
  const items = $derived(
    followUps.map((row) => ({
      value: row.id,
      label: row.title.trim() || m.project_workspace_activity_untitled(),
      href:
        row.status === "draft"
          ? managementDraftHref(row.slugId)
          : managementConversationHref(row.slugId),
      kind: row.conversationType,
      method: row.prioritizationMethod,
      status: row.status,
      searchText: [
        conversationKinds[row.conversationType].label(),
        row.prioritizationMethod &&
          prioritizationMethodLabel(row.prioritizationMethod),
        row.status === "draft"
          ? m.project_workspace_activity_draft()
          : row.status === "open"
            ? m.conversation_status_open()
            : m.conversation_status_closed(),
      ].join(" "),
    })),
  );
  type Item = (typeof items)[number];
</script>

{#snippet link(item: Item, compact: boolean)}
  <Button
    variant="unstyled"
    href={item.href}
    title={compact ? item.label : undefined}
    class={[
      `
        flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-start
        text-sm text-primary-dark
        hover:underline
        focus-visible:outline-2 focus-visible:-outline-offset-2
        focus-visible:outline-primary-base
      `,
      compact
        ? "min-h-8 max-w-full grow basis-52"
        : `
          min-h-11 w-full px-3 py-2
          hover:bg-sky-lighter
        `,
    ]}
  >
    <ConversationBadge kind={item.kind} method={item.method} variant="icon" />
    <bdi class={compact ? "min-w-0 truncate" : "min-w-0 flex-1 wrap-anywhere"}
      >{item.label}</bdi
    >
    <ConversationBadge status={item.status} />
    <span
      class="
        icon-[lucide--arrow-right] size-4 shrink-0
        rtl:rotate-180
      "
      aria-hidden="true"
    ></span>
  </Button>
{/snippet}

<div class="flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-ink-light">
  {#if items.length === 1}
    <span class="max-w-full wrap-anywhere"
      >{m.linked_conversation_follow_up()}</span
    >
    {@render link(items[0], true)}
  {:else}
    <span id={countId}>
      {m.linked_conversation_follow_ups()} ({formatExactAmount(items.length)})
    </span>
    <Button
      variant="unstyled"
      class="
        min-h-8 cursor-pointer rounded-sm font-semibold text-primary-dark
        hover:underline
        focus-visible:outline-2 focus-visible:outline-primary-base
      "
      bind:ref={trigger}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-describedby={countId}
      onclick={() => (open = true)}>{m.explore_view_all()}</Button
    >
  {/if}
</div>
{#if open && items.length > 1}
  <Dialog
    bind:open
    title={m.linked_conversation_follow_ups()}
    dir={getTextDirection()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        if (trigger?.isConnected) {
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }
      },
    }}
  >
    <div class="mt-3 flex max-h-96 min-h-0 flex-col">
      <SearchableOptionList
        {items}
        mode="inline"
        label={m.participant_project_search()}
        noResultsLabel={m.participant_project_search_empty()}
      >
        {#snippet option(item: Item)}
          {@render link(item, false)}
        {/snippet}
      </SearchableOptionList>
    </div>
  </Dialog>
{/if}
