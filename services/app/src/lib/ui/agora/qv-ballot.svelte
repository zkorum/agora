<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { QvAllocationChange } from "$logic/agora/qv-allocation.js";
  import {
    formatExactAmount,
    formatPercent,
  } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import ParticipationSubmitFooter from "./participation-submit-footer.svelte";
  import QvAllocationRow from "./qv-allocation-row.svelte";
  import type {
    ParticipationFooterAction,
    QvAllocationView,
    QvBallotMode,
    QvItemReading,
    ReadQvItem,
  } from "./view-types.js";

  let {
    rows,
    feedback,
    itemReading,
    slotIds,
    blocked = false,
    withdrawalBlocked = blocked,
    remainingCredits,
    totalCredits,
    showCreditBalance = true,
    onallocationchange,
    mode,
    onread,
    readingId,
  }: {
    rows: readonly QvAllocationView[];
    feedback?: Snippet;
    itemReading?: QvItemReading;
    slotIds?: readonly string[];
    blocked?: boolean;
    withdrawalBlocked?: boolean;
    remainingCredits: number;
    totalCredits: number;
    showCreditBalance?: boolean;
    mode: QvBallotMode;
    onallocationchange: (change: QvAllocationChange) => void;
    onread?: ReadQvItem;
    readingId?: string;
  } = $props();

  // A reduced allowance can leave a refundable draft over budget. Keep its
  // exact balance in the text when shown, but clamp the meter to its range.
  const meterCredits = $derived(
    Math.max(0, Math.min(remainingCredits, totalCredits)),
  );
  const remainingFraction = $derived(
    totalCredits > 0 ? meterCredits / totalCredits : 0,
  );
  const remaining = $derived(
    showCreditBalance
      ? m.participant_qv_remaining({
          remaining: formatExactAmount(remainingCredits),
          total: formatExactAmount(totalCredits),
        })
      : formatPercent(remainingFraction),
  );
  let footerHeight = $state(0);
  // Missing rows are presentation only: they cannot enter the draft, cost
  // credits, or be included in a submission.
  const byId = $derived(new Map(rows.map((row) => [row.id, row])));
  const action = $derived.by((): ParticipationFooterAction => {
    switch (mode.kind) {
      case "submitted":
        return { kind: "complete", completion: mode.completion };
      case "saved":
      case "editing":
        return {
          kind: "button",
          label:
            mode.kind === "saved"
              ? m.participant_qv_edit()
              : m.participant_qv_submit(),
          activate: mode.onsubmit,
        };
      case "closed":
        return {
          kind: "button",
          label: mode.onwithdraw
            ? m.participant_qv_edit()
            : m.participant_qv_submit(),
          activate: undefined,
        };
    }
  });
  const withdraw = $derived(
    mode.kind === "saved" || mode.kind === "closed"
      ? mode.onwithdraw
      : undefined,
  );
  const cancel = $derived(mode.kind === "saved" ? mode.oncancel : undefined);
</script>

<div class="@container/qv min-w-0">
  <section
    class="
      [--qv-columns:minmax(0,1fr)_9.75rem_6rem]
      @2xl/qv:rounded-xl @2xl/qv:border @2xl/qv:border-sky-lighter
      @2xl/qv:bg-sky-white @2xl/qv:p-6
      @2xl/qv:[--participation-footer-gutter:--spacing(6)]
      compact-ballot:[&_footer]:mt-2
    "
    aria-label={m.draft_preview_qv()}
  >
    <div
      class="
        hidden grid-cols-(--qv-columns) items-center gap-x-6 border-b
        border-sky-lighter pb-3 text-sm text-ink-light
        @2xl/qv:grid
        [&>span:not(:first-child)]:text-center
      "
      aria-hidden="true"
    >
      <span>{m.authoring_statement()}</span><span
        >{m.participant_qv_votes()}</span
      ><span>{m.participant_qv_credits()}</span>
    </div>
    <div
      class="
        @min-[15rem]/qv:[--sticky-bottom:calc(var(--qv-footer-height)+8px)]
        [&_:is(a,button)]:scroll-mt-[calc(var(--analysis-sticky-top,0px)+6px)]
        [&_:is(a,button)]:scroll-mb-1.5
        @min-[15rem]/qv:[&_:is(a,button)]:scroll-mb-[calc(var(--qv-footer-height)+6px)]
      "
      style:--qv-footer-height={`${footerHeight}px`}
    >
      <ul
        class="
          m-0 flex list-none flex-col gap-3 p-0
          @2xl/qv:gap-0
          compact-ballot:gap-0
        "
      >
        {#each slotIds ?? byId.keys() as id (id)}
          {@const row = byId.get(id)}
          {#snippet allocation(
            content: string,
            translation?: Snippet,
            actions?: Snippet,
          )}
            <QvAllocationRow
              {row}
              {content}
              {translation}
              {actions}
              {onread}
              reading={readingId === id}
              {onallocationchange}
            />
          {/snippet}
          {#if !row}
            {@render allocation(m.participant_statement_unavailable())}
          {:else if itemReading}
            {@render itemReading(id, allocation)}
          {:else}
            {@render allocation(row.content)}
          {/if}
        {/each}
      </ul>
    </div>
    <ParticipationSubmitFooter
      bind:pinnedHeight={footerHeight}
      leading={mode.kind === "editing" || withdraw || feedback
        ? budget
        : undefined}
      secondary={withdraw ? ballotActions : undefined}
      {action}
    />
    {#snippet ballotActions()}
      <Button
        data-participation-withdraw
        disabled={withdrawalBlocked}
        variant="danger"
        size="control"
        class="
          max-w-full border-none
          compact-ballot:min-h-11
        "
        aria-haspopup="dialog"
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
          withdraw?.(event.currentTarget)}
        ><span class="min-w-0 wrap-anywhere whitespace-normal"
          >{m.participant_qv_withdraw()}</span
        ></Button
      >
      {#if cancel}
        <Button
          variant="quiet"
          disabled={blocked}
          size="control"
          class="
            max-w-full
            compact-ballot:min-h-11
          "
          aria-haspopup="dialog"
          onclick={(
            event: MouseEvent & { currentTarget: HTMLButtonElement },
          ) => {
            cancel(event.currentTarget);
          }}
          ><span class="min-w-0 wrap-anywhere whitespace-normal"
            >{m.project_create_cancel()}</span
          ></Button
        >
      {/if}
    {/snippet}
    {#snippet budget()}
      {@render feedback?.()}
      <div
        class="
          flex flex-wrap items-center gap-x-2 gap-y-1 text-sm
          @2xl/qv:gap-3
        "
      >
        <span
          class={{ "sr-only": !showCreditBalance }}
          aria-live="polite"
          aria-atomic="true">{remaining}</span
        >
        {#if totalCredits > 0}
          <span
            class="
              h-1.5 w-12 rounded-full bg-sky-lighter
              @2xl/qv:w-20
            "
            role="meter"
            aria-valuemin={0}
            aria-valuemax={showCreditBalance ? totalCredits : 1}
            aria-valuenow={showCreditBalance ? meterCredits : remainingFraction}
            aria-valuetext={remaining}
            aria-label={m.participant_qv_credits()}
            ><span
              class="
                block h-full w-(--remaining) rounded-[inherit] bg-primary-base
              "
              style:--remaining={`${remainingFraction * 100}%`}
            ></span></span
          >
        {/if}
      </div>
      {#if mode.kind === "editing" || cancel}
        <p
          class="
            mt-2 hidden text-xs text-ink-light
            md:@2xl/qv:block
          ">{m.participant_qv_unspent()}</p
        >
      {/if}
    {/snippet}
  </section>
</div>
