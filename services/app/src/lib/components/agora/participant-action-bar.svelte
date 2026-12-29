<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import {
    isEmbedRoute,
    participantConversationHref,
  } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ConversationAction from "$ui/agora/conversation-action.svelte";
  import CountExclusions from "$ui/agora/count-exclusions.svelte";
  import { observeParticipantStickyRow } from "$ui/agora/workspace-action-placement.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Metrics from "$ui/shared/metrics.svelte";
  import { observePinnedHeight } from "$ui/shared/observe-pinned-height.js";

  import {
    type ParticipantCountItem,
    participantCountItems,
    type ParticipantCounts,
    participantCountScope,
  } from "./participant-count-details.js";
  import ParticipantShareControl from "./participant-share-control.svelte";

  let {
    list,
    counts,
    conversationSlugId,
    sharePublicSlug,
    pinnedHeight = $bindable(0),
  }: {
    list: Snippet;
    counts?: ParticipantCounts;
    conversationSlugId?: string;
    sharePublicSlug?: string;
    pinnedHeight?: number;
  } = $props();
  const id = $props.id();
  const externalActivity = $derived(
    isEmbedRoute(page.route.id) && page.params.conversationSlugId
      ? participantConversationHref({
          conversationSlugId: page.params.conversationSlugId,
          publicSlug: sharePublicSlug,
        })
      : undefined,
  );
  const items = $derived(counts ? participantCountItems(counts) : []);
  const scope = $derived(participantCountScope({ counts, conversationSlugId }));
  let action = $state<ParticipantCountItem["metric"]>();
  const selected = $derived(items.find((item) => item.metric === action));

  const observePinning = observePinnedHeight(
    (height) => (pinnedHeight = height),
  );
</script>

<div
  {id}
  data-participant-action-bar
  data-participant-sticky
  {@attach pinnedHeight > 0 && observeParticipantStickyRow}
  {@attach observePinning}
  class={[
    `
      @container/action-bar mb-6 flex min-w-0 flex-wrap items-center
      justify-between gap-x-2 border-b border-sky-light bg-sky-off-white
    `,
    pinnedHeight > 0 && "sticky top-0 z-20",
  ]}
>
  {#if externalActivity}
    <Button
      variant="neutral"
      size="control"
      href={`${externalActivity}?tab=analysis`}
      target="_blank"
      rel="noopener noreferrer">{m.draft_preview_analysis()} ↗</Button
    >
  {:else}
    {@render list()}
  {/if}
  <div class="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2">
    {#each items as item (item.metric)}
      <ConversationAction
        label={item.value === undefined
          ? `${item.label}: ${m.polis_analysis_no_observations()}`
          : `${item.label}: ${formatExactAmount(item.value)}`}
        onclick={() => (action = item.metric)}
      >
        <Icon
          name={item.metric === "participants"
            ? "participants"
            : item.metric === "responses"
              ? "message"
              : "vote"}
          size={16}
        />
        {#if item.value === undefined}
          <bdi>—</bdi>
        {:else}
          <AnimatedAmount amount={item.value} {scope} />
        {/if}
      </ConversationAction>
    {/each}
    {#if conversationSlugId && !externalActivity}
      <div
        class="
          flex
          [&>button]:min-w-11
        "
      >
        <ParticipantShareControl
          {conversationSlugId}
          publicSlug={sharePublicSlug}
        />
      </div>
    {/if}
  </div>
</div>

<!-- Let the focus scope close even when the entire report is withdrawn. -->
{#if counts ?? action}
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
          ?.querySelector<HTMLElement>(
            '[role="tab"][aria-selected="true"], [aria-current="page"], a[target="_blank"]',
          );
        if (!tab) return;
        event.preventDefault();
        tab.focus({ preventScroll: true });
      },
    }}
  >
    {#if selected}
      {@const detail = selected.detail()}
      {#key scope}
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
      {/key}
    {/if}
  </Dialog>
{/if}
