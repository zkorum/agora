<script lang="ts">
  import { SvelteMap } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import {
    type MergedStatementDraft,
    readStatementDraft,
    removeStatementDraft,
    saveStatementDraft,
    type StatementDraftOwner,
  } from "$state/agora/participant-statement-draft.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import {
    type NormalizedUserRichText,
    normalizeRichTextInput,
  } from "../../../../../shared/src/richText.js";
  import {
    countPlainTextCharacters,
    getRichTextCharacterLimit,
  } from "../../../../../shared/src/shared.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import { rememberWritingPosition } from "./opinion-writing-screen.js";
  import OpinionWritingTips from "./opinion-writing-tips.svelte";
  import type { StatementAdmission } from "./view-types.js";

  interface Recovery {
    check: () => Promise<boolean>;
  }

  let {
    method,
    draftScope,
    ondraftchange,
    focusTarget,
    onsubmit,
    original,
    closed = false,
    canSubmit = true,
    approvalRequired = false,
    notice,
  }: {
    method: "polis" | "comparisons";
    draftScope:
      | "preview"
      | "unavailable"
      | "cleanup-failed"
      | { owner: StatementDraftOwner; conversationId: string };
    ondraftchange?: () => void;
    focusTarget: () => HTMLElement | undefined;
    // An interrupted admission did not attempt a write. Only false is a failure.
    onsubmit: (
      content: NormalizedUserRichText,
      admission: StatementAdmission,
    ) => boolean | Promise<boolean | Recovery | undefined>;
    original?: string;
    closed?: boolean;
    canSubmit?: boolean;
    approvalRequired?: boolean;
    notice?: string;
  } = $props();

  const formId = $props.id();
  let editor = $state.raw<{ focus: () => boolean }>();
  let dismissTips = $state<() => void>();
  let open = $state(false);
  let busy = $state(false);
  let suspended = $state(false);
  const slot = $derived(
    typeof draftScope === "object"
      ? `${draftScope.owner.kind === "user" ? draftScope.owner.userId : "visitor"}:${draftScope.conversationId}`
      : draftScope,
  );
  // Signing in can change the storage owner while keeping the editor open.
  // The visitor's previous save is not a save in the new account.
  let stored = $state.raw<{ slot: string; body: string }>();
  export function acceptMergedDraft(merged: MergedStatementDraft) {
    // Only the exact draft copied by this merge can follow the editor.
    if (
      open &&
      stored?.slot === `${merged.guestUserId}:${merged.conversationId}` &&
      stored.body === merged.body
    )
      stored = {
        slot: `${merged.userId}:${merged.conversationId}`,
        body: merged.body,
      };
  }
  const saved = $derived(stored?.slot === slot ? stored.body : undefined);
  let draft = $state("");
  // A saved draft can be reopened after editing another statement. Only the
  // exact submitted text in the same editor slot can resume its outcome check.
  const recoveries = new SvelteMap<string, Recovery & { body: string }>();
  const recovery = $derived(recoveries.get(slot));
  const oncheck = $derived(
    recovery?.body === draft ? recovery.check : undefined,
  );
  let failure = $state<"submit" | "storage" | "session" | "cleanup">();
  const cleanupPending = $derived(failure === "cleanup");
  const resumedDraft = $derived(
    original === undefined &&
      typeof draftScope === "object" &&
      saved !== undefined &&
      !cleanupPending,
  );
  const storageError = $derived(
    failure === "session" && draftScope === "unavailable"
      ? m.auth_session_error()
      : cleanupPending ||
          failure === "storage" ||
          draftScope === "cleanup-failed"
        ? m.participant_statement_draft_storage_error()
        : undefined,
  );
  type CloseDecision =
    | {
        mode: "statement-draft" | "discard-statement-draft";
        afterClose?: () => void;
      }
    | { mode: "discard"; afterClose?: never };
  let decision = $state.raw<CloseDecision>();
  const mode = $derived(method === "polis" ? "opinion" : "ranking_item");
  const result = $derived(normalizeRichTextInput({ html: draft, mode }));
  // Whitespace and TipTap's empty paragraph are not a draft. Keep the actual
  // editor value untouched so normalization never moves the caret.
  const body = $derived(
    !result.success && result.reason === "plain_text_empty" ? "" : draft,
  );
  const dirty = $derived(
    open && !cleanupPending && body !== (saved ?? original ?? ""),
  );
  const countLabel = $derived(
    !result.success && result.reason === "html_too_long"
      ? ""
      : formatCharacterCount({
          count: result.success
            ? countPlainTextCharacters(result.content.plainText).characterCount
            : result.count,
          limit: getRichTextCharacterLimit(mode),
        }),
  );

  export function isOpen() {
    return open;
  }

  export function begin() {
    if (open) return;
    open = true;
    if (!cleanupPending || persist("")) restore();
  }

  function restore() {
    if (draftScope === "preview") {
      draft = saved ?? "";
      failure = undefined;
      return;
    }
    if (typeof draftScope !== "object") {
      draft = original ?? "";
      return;
    }
    try {
      const restored = readStatementDraft(draftScope);
      stored = restored ? { slot, body: restored } : undefined;
      draft = saved ?? original ?? "";
      failure = undefined;
    } catch {
      // Unknown is not the same as a successfully read, empty draft.
      stored = undefined;
      draft = original ?? "";
      failure = "storage";
    }
  }

  function persist(next: string) {
    const storageChanged =
      typeof draftScope === "object" && next !== (saved ?? "");
    try {
      if (next === "") {
        if (typeof draftScope === "object" && saved)
          removeStatementDraft({ ...draftScope, savedBody: saved });
      } else if (draftScope !== "preview") {
        // An unavailable session or failed read tells us nothing about the
        // slot. Recovery must not replace a draft we never showed the writer.
        if (
          typeof draftScope !== "object" ||
          readStatementDraft(draftScope) !== (saved ?? "")
        ) {
          failure = draftScope === "unavailable" ? "session" : "storage";
          return false;
        }
        saveStatementDraft({ ...draftScope, body: next });
      }
    } catch {
      if (!cleanupPending) failure = "storage";
      return false;
    }
    stored = next ? { slot, body: next } : undefined;
    failure = undefined;
    if (storageChanged) ondraftchange?.();
    return true;
  }

  function close(afterClose?: () => void) {
    if (recovery && recovery.body !== saved) recoveries.delete(slot);
    open = false;
    draft = "";
    // Keep only the removal receipt if a submitted draft is still on disk.
    // Reopening then retries cleanup instead of offering that draft again.
    if (!cleanupPending) {
      // In preview this component owns the draft; there is no storage slot.
      if (draftScope !== "preview") stored = undefined;
      failure = undefined;
    }
    decision = undefined;
    afterClose?.();
  }

  function requestDecision(request: CloseDecision) {
    if (!open || decision || busy) return;
    if (dirty || request.mode === "discard-statement-draft") decision = request;
    else close(request.afterClose);
  }

  export function requestClose(afterClose?: () => void) {
    if (dismissTips) dismissTips();
    else
      requestDecision({
        mode:
          resumedDraft && !body ? "discard-statement-draft" : "statement-draft",
        afterClose,
      });
  }

  function saveDraft(afterClose?: () => void) {
    if (!persist(body)) return;
    if (body && typeof draftScope === "object")
      showSuccessToast({
        id: "participant-statement-draft",
        message:
          draftScope.owner.kind === "visitor"
            ? m.participant_statement_draft_saved_tab()
            : m.participant_statement_draft_saved_browser(),
      });
    close(afterClose);
  }

  function resolveDecision(action: "save" | "discard") {
    if (!decision) return;
    if (decision.mode === "discard") {
      // Cancel abandons this edit, not the previously saved draft.
      if (action === "discard") close();
    } else if (action === "save") saveDraft(decision.afterClose);
    else if (persist("")) close(decision.afterClose);
  }

  const register = getEditorRegistration();
  function registerEditor() {
    return register?.({
      needsDecision: () => dirty,
      requestClose,
    });
  }

  function focusEditor(event?: Event) {
    if (!open || editor?.focus()) {
      event?.preventDefault();
      return;
    }
    const form = document.getElementById(formId);
    form?.focus({ preventScroll: true });
    if (form && document.activeElement === form) event?.preventDefault();
  }

  function restoreTriggerFocus(event: Event) {
    if (suspended) {
      event.preventDefault();
      return;
    }
    // A route or account change can unmount the entire editor. Its new
    // screen, rather than a disappearing trigger, owns focus then.
    if (open) return;
    const trigger = focusTarget();
    if (!trigger) return;
    trigger.focus({ preventScroll: true });
    if (document.activeElement === trigger) event.preventDefault();
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!open || busy || cleanupPending || decision || dismissTips) return;
    const opener = event.currentTarget;
    if (
      !(opener instanceof HTMLFormElement) ||
      (!oncheck && (!canSubmit || closed || !result.success))
    )
      return;
    const sent = draft;
    const restorePosition = rememberWritingPosition(opener);
    if (failure === "submit") failure = undefined;
    busy = true;
    try {
      const completed = oncheck
        ? await oncheck()
        : result.success &&
          (await onsubmit(result.content, {
            opener,
            onpresent: () => {
              suspended = true;
            },
            onadmitted: () => {
              suspended = false;
            },
          }));
      if (completed === undefined) return;
      if (typeof completed === "object") {
        recoveries.set(slot, { body: sent, check: completed.check });
        return;
      }
      if (!completed) {
        failure = "submit";
        return;
      }
      if (sent !== draft) return;
      recoveries.delete(slot);
    } catch {
      failure = "submit";
      return;
    } finally {
      busy = false;
      if (suspended) {
        suspended = false;
        await restorePosition(focusEditor);
      }
    }
    // A successful submission is final. Retrying a failed storage removal
    // must not submit the same statement a second time.
    draft = "";
    failure = "cleanup";
    if (persist("")) close();
  }
</script>

<Dialog
  bind:open={
    () => open && !suspended,
    (next) => {
      if (!next) requestClose();
    }
  }
  dir={getTextDirection()}
  title={resumedDraft
    ? m.participant_statement_draft_resume()
    : original === undefined
      ? m.participant_statement_add()
      : m.authoring_edit_statement()}
  closeLabel={m.workspace_dialog_close()}
  variant="composer"
  contentProps={{
    // Close the overlay and focus scope, but keep TipTap's DOM and undo history.
    forceMount: open,
    class: suspended ? "invisible" : undefined,
    onOpenAutoFocus: focusEditor,
    onCloseAutoFocus: restoreTriggerFocus,
  }}
>
  <form
    {@attach registerEditor}
    id={formId}
    tabindex="-1"
    class={[
      "grid gap-2",
      method === "polis" && "max-md:compact-composer-writing-height",
    ]}
    onsubmit={submit}
  >
    {#if !cleanupPending}
      {#snippet writingTips()}
        <OpinionWritingTips
          bind:dismiss={dismissTips}
          disabled={busy}
          onreturn={focusEditor}
        />
      {/snippet}
      <RichTextEditor
        composer
        bind:this={editor}
        onready={() => {
          // On cold opens the dialog can receive focus before TipTap has loaded.
          if (open && document.activeElement?.id === formId) editor?.focus();
        }}
        label={m.authoring_statement()}
        hideLabel={original === undefined && !resumedDraft}
        value={draft}
        onValueChange={(value: string) => {
          draft = value;
          if (failure === "submit") failure = undefined;
        }}
        disabled={busy || !!oncheck || (!canSubmit && !resumedDraft)}
        placeholder={method === "polis"
          ? m.opinion_placeholder()
          : m.participant_statement_placeholder()}
        {countLabel}
        footerAction={method === "polis" ? writingTips : undefined}
        invalidMessage={!result.success && result.reason !== "plain_text_empty"
          ? m.participant_statement_too_large()
          : undefined}
      />
      {#if closed}<p role="status">{m.moderation_submissions_closed()}</p>{/if}
      {#if oncheck}<p role="status">{m.settings_change_unconfirmed()}</p>
      {:else if notice}<p role="status">{notice}</p>
      {:else if failure === "submit" && !closed}<p
          role="alert"
          class="text-red-darkest">{m.participant_statement_failed()}</p
        >{/if}
      {#if approvalRequired && canSubmit && !closed && !oncheck}<p role="status"
          >{m.submission_hint()}</p
        >{/if}
    {/if}
    {#if !decision && storageError}
      <p role="alert" class="text-red-darkest">{storageError}</p>
      {#if typeof draftScope === "object" && saved === undefined && !dirty}
        <Button size="sm" variant="neutral" onclick={restore}
          >{m.auth_retry()}</Button
        >
      {/if}
    {/if}
  </form>

  <EditorDecisionDialog
    mode={decision?.mode}
    dir={getTextDirection()}
    errorMessage={decision?.mode !== "discard" && failure
      ? storageError
      : undefined}
    oncancel={() => {
      decision = undefined;
    }}
    onresolve={resolveDecision}
    onclosefocus={focusEditor}
  />
  {#snippet footer()}
    <Button
      variant="neutral"
      size="control"
      disabled={busy}
      onclick={() => {
        requestDecision({ mode: "discard" });
      }}
      >{cleanupPending
        ? m.participant_activity_close_survey()
        : m.project_create_cancel()}</Button
    >
    {#if !cleanupPending}
      {#if resumedDraft && !oncheck}
        <Button
          variant="danger"
          size="control"
          disabled={busy}
          onclick={() => {
            requestDecision({ mode: "discard-statement-draft" });
          }}>{m.participant_statement_draft_discard()}</Button
        >
      {/if}
      {#if (closed || !canSubmit) && dirty && (!resumedDraft || body)}
        <Button
          variant="neutral"
          size="control"
          disabled={busy}
          onclick={() => {
            saveDraft();
          }}>{m.participant_statement_draft_save()}</Button
        >
      {/if}
      <Button
        variant="solid"
        size="control"
        type="submit"
        form={formId}
        loading={busy && !suspended}
        disabled={!oncheck &&
          (!result.success || closed || !canSubmit || original === body)}
      >
        {oncheck
          ? m.project_create_check_again()
          : approvalRequired
            ? m.submission_send()
            : original === undefined
              ? m.participant_statement_submit()
              : m.conversation_settings_save()}
      </Button>
    {:else}
      <Button
        variant="solid"
        size="control"
        onclick={() => {
          if (persist("")) close();
        }}>{m.auth_retry()}</Button
      >
    {/if}
  {/snippet}
</Dialog>
