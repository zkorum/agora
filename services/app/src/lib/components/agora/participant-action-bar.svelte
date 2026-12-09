<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { ParticipantDestination } from "$logic/agora/participant-paths.js";
  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import ConversationAction from "$ui/agora/conversation-action.svelte";
  import CountExclusions from "$ui/agora/count-exclusions.svelte";
  import { observePinnedHeight } from "$ui/agora/observe-pinned-height.js";
  import Dialog from "$ui/shared/dialog.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Metrics from "$ui/shared/metrics.svelte";

  import {
    type ParticipantCountItem,
    participantCountItems,
    type ParticipantCounts,
  } from "./participant-count-details.js";
  import ParticipantShareControl from "./participant-share-control.svelte";

  let {
    list,
    destination,
    counts,
    pinnedHeight = $bindable(0),
  }: {
    list: Snippet;
    destination: ParticipantDestination | undefined;
    counts?: ParticipantCounts;
    pinnedHeight?: number;
  } = $props();
  const id = $props.id();
  const items = $derived(counts ? participantCountItems(counts) : []);
  let action = $state<ParticipantCountItem["metric"]>();
  const selected = $derived(items.find((item) => item.metric === action));

  const observePinning = observePinnedHeight(
    (height) => (pinnedHeight = height),
  );
</script>

<div
  {id}
  {@attach observePinning}
  class={[
    `
      @container/action-bar mb-6 flex flex-wrap items-center justify-between
      gap-x-2 border-b border-sky-light bg-sky-off-white
    `,
    pinnedHeight > 0 && "sticky top-0 z-20",
  ]}
>
  {@render list()}
  <div class="ms-auto flex items-center gap-2">
    {#each items as item (item.metric)}
      <ConversationAction
        label={item.value === undefined
          ? `${item.label}: ${m.polis_analysis_no_observations()}`
          : `${item.label}: ${formatExactAmount(item.value)}`}
        onclick={() => (action = item.metric)}
      >
        <Icon
          name={item.metric === "participants" ? "participants" : "vote"}
          size={16}
        />
        <bdi>{item.value === undefined ? "—" : formatAmount(item.value)}</bdi>
      </ConversationAction>
    {/each}
    <ParticipantShareControl {destination} />
  </div>
</div>

{#if counts}
  <Dialog
    bind:open={
      () => selected !== undefined,
      (open: boolean) => {
        if (!open) action = undefined;
      }
    }
    variant="participant-action"
    title={selected?.label ?? ""}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        if (action === undefined || selected) return;
        // The report stopped offering the open metric. Its trigger no longer
        // exists; return to the selected tab instead of the document body.
        action = undefined;
        const tab = document
          .getElementById(id)
          ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
        if (!tab) return;
        event.preventDefault();
        tab.focus({ preventScroll: true });
      },
    }}
  >
    {#if selected}
      {@const detail = selected.detail()}
      <div class="grid gap-4">
        {#if detail.primary}
          <Metrics
            variant="detail"
            primary={detail.primary}
            items={detail.rows}
          />
        {/if}
        <div class="grid gap-2 text-sm">
          <p class="text-ink-base">{detail.help}</p>
          {#if detail.note}<p class="text-ink-light">{detail.note}</p>{/if}
        </div>
        {#if detail.exclusions}
          <CountExclusions
            title={m.participant_counts_not_included()}
            {...detail.exclusions}
          />
        {/if}
      </div>
    {/if}
  </Dialog>
{/if}
