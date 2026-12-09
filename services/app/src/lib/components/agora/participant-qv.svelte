<script lang="ts">
  import { flushSync, onDestroy } from "svelte";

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
    allowOpposition,
    linkedResponses,
    open,
    allowParticipation,
    submitted,
    onsave,
    onwithdraw,
  }: {
    rows: readonly QvAllocationRow[];
    allowOpposition: boolean;
    linkedResponses: boolean;
    open: boolean;
    allowParticipation: (trigger: HTMLElement) => boolean;
    submitted: boolean;
    onsave: (rows: readonly QvAllocationRow[]) => void;
    onwithdraw: () => void;
  } = $props();

  const uid = $props.id();
  const toastId = `${uid}-ballot`;
  onDestroy(() => {
    dismissToast(toastId);
  });
  let editor: { resetDraft: () => void };
  let decision = $state<"discard" | "withdraw">();
  let decisionTrigger: HTMLElement | undefined;

  function focusBallot(target: "allocation" | "withdraw") {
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
    if (!open || !allowParticipation(trigger)) return;
    const message = submitted
      ? m.participant_qv_updated()
      : m.participant_qv_submitted();
    flushSync(() => {
      onsave(draft);
      editor.resetDraft();
    });
    showSuccessToast({ id: toastId, message });
    focusBallot("withdraw");
  }
  function withdraw() {
    if (!submitted || decision !== "withdraw") return;
    onwithdraw();
    editor.resetDraft();
    decision = undefined;
    showSuccessToast({
      id: toastId,
      message: m.participant_qv_withdrawn(),
    });
  }
  let readingId = $state<string>();
  const reading = $derived(
    linkedResponses && readingId !== undefined
      ? rows.find((item) => item.id === readingId)
      : undefined,
  );
  const mode = $derived.by((): QvAllocationEditorProps["mode"] => {
    if (!open)
      return {
        kind: "closed",
        onwithdraw: submitted ? confirmWithdrawal : undefined,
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

<div id={uid} tabindex="-1">
  <QvAllocationEditor
    bind:this={editor}
    {rows}
    {allowOpposition}
    {mode}
    onread={linkedResponses ? (id: string) => (readingId = id) : undefined}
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
  description={m.participant_qv_withdraw_help()}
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
    variant="participant-action"
    bind:open={
      () => reading !== undefined,
      (next) => {
        if (!next) readingId = undefined;
      }
    }
    title={m.gathering_analysis_read()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{
      // If the response disappears, a later refresh must not reopen it.
      onCloseAutoFocus: () => {
        readingId = undefined;
      },
    }}
  >
    {#if reading}<PrioritizationItemContent
        voting
        content={reading.content}
      />{/if}
  </Dialog>
{/if}
