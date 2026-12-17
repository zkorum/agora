<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import type { QvAllocationChange } from "$logic/agora/qv-allocation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import PrioritizationItemContent from "./prioritization-item-content.svelte";
  import type { QvAllocationView, ReadQvItem } from "./view-types.js";

  let {
    row,
    content,
    translation,
    actions,
    reading,
    onallocationchange,
    onread,
  }: {
    row: QvAllocationView | undefined;
    content: string;
    translation?: Snippet;
    actions?: Snippet;
    reading: boolean;
    onallocationchange: (change: QvAllocationChange) => void;
    onread?: ReadQvItem;
  } = $props();
  // Changing another allocation can disable a control here, but doesn't
  // require formatting this row's vote count and credit cost again.
  const votes = $derived(row?.votes);
  const text = $derived(prioritizationItemText(content));
</script>

{#snippet response()}
  <PrioritizationItemContent voting {content} />
  {@render translation?.()}
{/snippet}

<li
  class="
    grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl
    border border-sky-lighter bg-sky-white px-3 pt-4 pb-3
    @2xl/qv:grid-cols-(--qv-columns) @2xl/qv:gap-x-6 @2xl/qv:rounded-none
    @2xl/qv:border-x-0 @2xl/qv:border-t-0 @2xl/qv:px-0 @2xl/qv:py-5
    compact-ballot:gap-y-1 compact-ballot:rounded-none compact-ballot:border-x-0
    compact-ballot:border-t-0 compact-ballot:px-0 compact-ballot:py-2
    compact-ballot:@max-2xl/qv:gap-x-2
    compact-ballot:@max-[15rem]/qv:grid-cols-1
  "
>
  <div
    class="
      col-span-full flex min-w-0 items-center gap-2
      @max-[15rem]/qv:flex-col @max-[15rem]/qv:items-stretch
      @2xl/qv:col-span-1
    "
  >
    <div class="w-full min-w-0">
      {#if row}
        <PrioritizationItemContent
          ballotPreview="qv"
          {content}
          reader={onread && {
            label: m.gathering_analysis_read(),
            open: () => {
              onread(row.id, response);
            },
          }}
        />
        {#if !reading}{@render translation?.()}{/if}
      {:else}
        <p role="status" class="text-statement text-ink-light italic"
          >{content}</p
        >
      {/if}
    </div>
    {#if actions}
      <div
        class="
          shrink-0 self-start
          @max-[15rem]/qv:self-end
        "
      >
        {@render actions()}
      </div>
    {/if}
  </div>
  <div
    class="
      flex items-center justify-start gap-2
      @max-[15rem]/qv:gap-0
      @2xl/qv:justify-center
      [&_button]:size-11
      motion-safe:[&_button]:ballot-press
    "
    role="group"
    aria-label={`${m.participant_qv_votes()}: ${text}`}
  >
    <Button
      disabled={!row || row.fewerDisabled}
      variant="neutral"
      size="icon"
      aria-label={m.participant_qv_fewer({ item: text })}
      onclick={() => {
        if (row) onallocationchange({ id: row.id, direction: "fewer" });
      }}><Icon name="thumbsDown" size={16} /></Button
    >
    <output
      class={[
        `
          min-w-9 text-center text-base tabular-nums
          @max-[15rem]/qv:min-w-[2ch]
        `,
        votes !== undefined && votes > 0 && "text-green-darkest",
        votes !== undefined && votes < 0 && "text-red-darkest",
      ]}
      aria-label={m.participant_qv_votes()}
      >{votes === undefined ? "—" : formatExactAmount(votes)}</output
    >
    <Button
      disabled={!row || row.moreDisabled}
      variant="neutral"
      size="icon"
      aria-label={m.participant_qv_more({ item: text })}
      onclick={() => {
        if (row) onallocationchange({ id: row.id, direction: "more" });
      }}><Icon name="thumbsUp" size={16} /></Button
    >
  </div>
  {#if row && votes !== undefined}
    <div
      class="
        flex min-w-0 flex-row-reverse items-center gap-2 justify-self-end
        @2xl/qv:flex-col @2xl/qv:justify-self-stretch
        compact-ballot:@max-[15rem]/qv:flex-row
        compact-ballot:@max-[15rem]/qv:justify-self-start
      "
    >
      <div
        class="
          flex size-11 shrink-0 items-end overflow-hidden rounded-[3px]
          bg-sky-lighter
          @2xl/qv:size-16
          compact-ballot:size-6
        "
        aria-hidden="true"
      >
        <span
          class={[
            "block size-(--square-size) rounded-xs",
            votes < 0 && "bg-red-base",
            votes > 0 && "bg-green-base",
          ]}
          style:--square-size={`${row.squarePercent}%`}
        ></span>
      </div>
      <span
        class="
          min-w-0 text-end text-xs wrap-anywhere text-ink-light
          @2xl/qv:text-center
        "
        >{m.authoring_credit_cost({
          count: formatExactAmount(votes ** 2),
        })}</span
      >
    </div>
  {/if}
</li>
