<script lang="ts">
  import { flushSync, onDestroy, type Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { QvAllocationRow } from "$logic/agora/qv-allocation.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import { dismissToast, showSuccessToast } from "$ui/shared/toast.js";

  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import QvAllocationEditor from "./qv-allocation-editor.svelte";
  import type { QvAllocationEditorProps } from "./view-types.js";

  let {
    rows,
    live,
    allowOpposition,
    showCreditBalance,
    linkedResponses,
    open,
    allowParticipation,
    submitted,
    onsave,
    onwithdraw,
  }: {
    rows: readonly QvAllocationRow[];
    live?: NonNullable<QvAllocationEditorProps["live"]> & {
      canWithdraw: boolean;
      confirmed: readonly QvAllocationRow[];
      withdrawalBlocked: boolean;
      blocked: boolean;
    };
    allowOpposition: boolean;
    showCreditBalance?: boolean;
    linkedResponses: boolean;
    open: boolean;
    allowParticipation: (trigger: HTMLElement, resume?: () => void) => boolean;
    submitted: boolean;
    onsave: (rows: readonly QvAllocationRow[], trigger: HTMLElement) => void;
    onwithdraw: (trigger: HTMLElement) => void;
  } = $props();

  const uid = $props.id();
  const toastId = `${uid}-ballot`;
  onDestroy(() => {
    dismissToast(toastId);
  });
  let editor: { resetDraft: () => void };
  let decision = $state<"discard" | "withdraw">();
  let decisionTrigger: HTMLElement | undefined;

  export function submitButton() {
    return (
      document
        .getElementById(uid)
        ?.querySelector<HTMLButtonElement>("[data-participation-submit]") ??
      null
    );
  }
  export function focusBallot(target: "allocation" | "withdraw") {
    const region = document.getElementById(uid);
    if (!region) return;
    const control = region.querySelector<HTMLButtonElement>(
      target === "allocation"
        ? '[role="group"] button:enabled'
        : "[data-participation-withdraw]",
    );
    if (control) control.focus();
    else region.focus({ preventScroll: true });
  }
  function restoreDecisionFocus(event: Event) {
    event.preventDefault();
    if (decisionTrigger?.isConnected) decisionTrigger.focus();
    else focusBallot("allocation");
    decisionTrigger = undefined;
  }
  function confirmDiscard(trigger: HTMLElement) {
    decisionTrigger = trigger;
    decision = "discard";
  }
  function discard() {
    editor.resetDraft();
    decision = undefined;
  }
  function confirmWithdrawal(trigger: HTMLElement) {
    decisionTrigger = trigger;
    decision = "withdraw";
  }
  function submit({
    trigger,
    rows: draft,
  }: {
    trigger: HTMLElement;
    rows: readonly QvAllocationRow[];
  }) {
    const savePreview = () => {
      if (!open || live) return;
      const message = submitted
        ? m.participant_qv_updated()
        : m.participant_qv_submitted();
      flushSync(() => {
        onsave(draft, trigger);
        editor.resetDraft();
      });
      showSuccessToast({ id: toastId, message });
      focusBallot("withdraw");
    };
    if (!open || live?.blocked) return;
    if (live) {
      if (allowParticipation(trigger)) onsave(draft, trigger);
    } else if (allowParticipation(trigger, savePreview)) savePreview();
  }
  function withdraw() {
    if (
      !submitted ||
      decision !== "withdraw" ||
      !decisionTrigger ||
      live?.withdrawalBlocked
    )
      return;
    onwithdraw(decisionTrigger);
    if (live) {
      decision = undefined;
      return;
    }
    editor.resetDraft();
    decision = undefined;
    showSuccessToast({
      id: toastId,
      message: m.participant_qv_withdrawn(),
    });
  }
  let readingId = $state<string>();
  let readingContent = $state.raw<Snippet>();
  let readingTrigger: HTMLElement | undefined;
  const readerBodyId = `${uid}-response`;
  function readResponse(id: string, content: Snippet) {
    // ExpandableText focuses the actual trigger, including for pointer users.
    const active = document.activeElement;
    readingTrigger = active instanceof HTMLElement ? active : undefined;
    readingContent = content;
    readingId = id;
  }
  const reading = $derived(
    linkedResponses && readingId !== undefined
      ? rows.find((item) => item.id === readingId)
      : undefined,
  );
  const mode = $derived.by((): QvAllocationEditorProps["mode"] => {
    if (!open)
      return {
        kind: "closed",
        onwithdraw:
          submitted && (!live || live.canWithdraw)
            ? confirmWithdrawal
            : undefined,
      };
    if (submitted)
      return {
        kind: "saved",
        onsubmit: submit,
        oncancel: confirmDiscard,
        onwithdraw: confirmWithdrawal,
      };
    return { kind: "editing", onsubmit: submit };
  });
</script>

<div id={uid} tabindex="-1" class="min-w-0 text-ink-dark">
  <QvAllocationEditor
    {live}
    bind:this={editor}
    {rows}
    {allowOpposition}
    {showCreditBalance}
    {mode}
    {readingId}
    onread={linkedResponses ? readResponse : undefined}
  />
</div>
<EditorDecisionDialog
  mode={decision === "discard" ? decision : undefined}
  discardDescription={m.participant_qv_discard_description()}
  dir={getTextDirection()}
  oncancel={() => (decision = undefined)}
  onresolve={discard}
  onclosefocus={restoreDecisionFocus}
/>
<Dialog
  variant="participant-action"
  headingRole="confirmation"
  bind:open={
    () => decision === "withdraw",
    (next) => {
      if (!next) decision = undefined;
    }
  }
  title={m.participant_qv_withdraw_title()}
  description={open
    ? m.participant_qv_withdraw_help()
    : m.participant_qv_withdraw_closed_help()}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
  contentProps={{
    onOpenAutoFocus(event: Event) {
      event.preventDefault();
      document.getElementById(`${uid}-keep`)?.focus();
    },
    onCloseAutoFocus: restoreDecisionFocus,
  }}
>
  {#if live && decision === "withdraw"}
    <ul class="grid gap-2">
      {#each live.confirmed.filter((row) => row.votes !== 0) as row (row.id)}
        <li class="grid gap-1">
          <PrioritizationItemContent content={row.content} lines={5} />
          <strong>{m.qv_analysis_votes({ count: row.votes })}</strong>
        </li>
      {/each}
    </ul>
  {/if}
  {#snippet footer()}
    <ConfirmationActions
      cancelId={`${uid}-keep`}
      cancelLabel={m.project_create_cancel()}
      confirmLabel={m.participant_qv_withdraw()}
      oncancel={() => (decision = undefined)}
      onconfirm={withdraw}
    />
  {/snippet}
</Dialog>
{#if linkedResponses}
  <Dialog
    variant="reader"
    headingRole="compact"
    bind:open={
      () =>
        reading !== undefined ||
        (!!readingId && !!live?.slotIds.includes(readingId)),
      (next) => {
        if (!next) readingId = undefined;
      }
    }
    title={m.gathering_analysis_read()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{
      onOpenAutoFocus: (event: Event) => {
        const body = document.getElementById(readerBodyId);
        if (body) {
          event.preventDefault();
          body.focus({ preventScroll: true });
        }
      },
      // If the response disappears, a later refresh must not reopen it.
      onCloseAutoFocus: (event: Event) => {
        readingId = undefined;
        readingContent = undefined;
        const target = readingTrigger?.isConnected
          ? readingTrigger
          : document.getElementById(uid);
        if (target) {
          event.preventDefault();
          target.focus({ preventScroll: true });
        }
        readingTrigger = undefined;
      },
    }}
  >
    {#if reading}
      <div id={readerBodyId} tabindex="-1" class="p-1 wrap-anywhere">
        {@render readingContent?.()}
      </div>
    {:else if readingId}
      <p role="status" class="p-1 text-statement text-ink-light italic">
        {m.participant_statement_unavailable()}
      </p>
    {/if}
  </Dialog>
{/if}
