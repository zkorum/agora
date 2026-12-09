<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import {
    readStatementDraft,
    removeStatementDraft,
    saveStatementDraft,
    type StatementDraftOwner,
  } from "$state/agora/participant-statement-draft.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import {
    type NormalizedUserRichText,
    normalizeRichTextInput,
  } from "../../../../../shared/src/richText.js";
  import {
    countPlainTextCharacters,
    getRichTextCharacterLimit,
  } from "../../../../../shared/src/shared.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import OpinionWritingTips from "./opinion-writing-tips.svelte";

  let {
    method,
    draftScope,
    focusTarget,
    onsubmit,
  }: {
    method: "polis" | "comparisons";
    draftScope:
      | "preview"
      | "unavailable"
      | "cleanup-failed"
      | { owner: StatementDraftOwner; conversationId: string };
    focusTarget: () => HTMLElement | undefined;
    onsubmit: (content: NormalizedUserRichText) => boolean;
  } = $props();

  const formId = $props.id();
  let editor = $state.raw<{ focus: () => boolean }>();
  let open = $state(false);
  let saved = $state<string>();
  let draft = $state("");
  let failure = $state<"submit" | "storage" | "session" | "cleanup">();
  const cleanupPending = $derived(failure === "cleanup");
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
    | { mode: "statement-draft"; afterClose?: () => void }
    | { mode: "discard"; afterClose?: never };
  let decision = $state.raw<CloseDecision>();
  const mode = $derived(method === "polis" ? "opinion" : "ranking_item");
  const result = $derived(normalizeRichTextInput({ html: draft, mode }));
  // Whitespace and TipTap's empty paragraph are not a draft. Keep the actual
  // editor value untouched so normalization never moves the caret.
  const body = $derived(
    !result.success && result.reason === "plain_text_empty" ? "" : draft,
  );
  const dirty = $derived(open && !cleanupPending && body !== (saved ?? ""));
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
    if (typeof draftScope !== "object") return;
    try {
      saved = readStatementDraft(draftScope);
      draft = saved;
      failure = undefined;
    } catch {
      // Unknown is not the same as a successfully read, empty draft.
      saved = undefined;
      failure = "storage";
    }
  }

  function persist(next: string) {
    try {
      if (next === "") {
        if (typeof draftScope === "object" && saved)
          removeStatementDraft({ ...draftScope, savedBody: saved });
      } else if (draftScope !== "preview") {
        // An unavailable session or failed read tells us nothing about the
        // slot. Recovery must not replace a draft we never showed the writer.
        if (
          typeof draftScope !== "object" ||
          (saved === undefined && readStatementDraft(draftScope) !== "")
        ) {
          failure = draftScope === "unavailable" ? "session" : "storage";
          return false;
        }
        saveStatementDraft({ ...draftScope, body: next });
      }
      saved = next;
      failure = undefined;
      return true;
    } catch {
      if (!cleanupPending) failure = "storage";
      return false;
    }
  }

  function close(afterClose?: () => void) {
    open = false;
    draft = "";
    // Keep only the removal receipt if a submitted draft is still on disk.
    // Reopening then retries cleanup instead of offering that draft again.
    if (!cleanupPending) {
      // In preview this component owns the draft; there is no storage slot.
      if (draftScope !== "preview") saved = undefined;
      failure = undefined;
    }
    decision = undefined;
    afterClose?.();
  }

  function requestDecision(request: CloseDecision) {
    if (!open || decision) return;
    if (dirty) decision = request;
    else close(request.afterClose);
  }

  export function requestClose(afterClose?: () => void) {
    requestDecision({ mode: "statement-draft", afterClose });
  }

  function resolveDecision(action: "save" | "discard") {
    if (decision?.mode === "discard") {
      // Cancel abandons this edit, not the previously saved draft.
      if (action === "discard") close();
    } else if (decision && persist(action === "save" ? body : ""))
      close(decision.afterClose);
  }

  const register = getEditorRegistration();
  function registerEditor() {
    return register?.({
      needsDecision: () => dirty,
      requestClose,
    });
  }

  function focusEditor(event: Event) {
    if (!open || editor?.focus()) {
      event.preventDefault();
      return;
    }
    const form = document.getElementById(formId);
    form?.focus({ preventScroll: true });
    if (form && document.activeElement === form) event.preventDefault();
  }

  async function restoreTriggerFocus(event: Event) {
    // A route or account change can unmount the entire editor. Its new
    // screen, rather than a disappearing trigger, owns focus then.
    if (open) return;
    const trigger = focusTarget();
    if (!trigger) return;
    trigger.focus({ preventScroll: true });
    if (document.activeElement === trigger) {
      event.preventDefault();
      return;
    }
    // Saving/discarding closes two focus scopes at once. If the decision
    // trapped the first attempt, recover only otherwise-lost focus.
    await tick();
    if (trigger.isConnected && document.activeElement === document.body)
      trigger.focus({ preventScroll: true });
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (!open || cleanupPending || !result.success || decision) return;
    try {
      if (!onsubmit(result.content)) {
        failure = "submit";
        return;
      }
    } catch {
      failure = "submit";
      return;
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
    () => open,
    (next) => {
      if (!next) requestClose();
    }
  }
  dir={getTextDirection()}
  title={m.participant_statement_add()}
  closeLabel={m.workspace_dialog_close()}
  variant="composer"
  contentProps={{
    onOpenAutoFocus: focusEditor,
    onCloseAutoFocus: (event: Event) => void restoreTriggerFocus(event),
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
          dir={getTextDirection()}
          onclosefocus={focusEditor}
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
        value={draft}
        onValueChange={(value: string) => {
          draft = value;
          if (failure === "submit") failure = undefined;
        }}
        disabled={false}
        placeholder={method === "polis"
          ? m.opinion_placeholder()
          : m.participant_statement_placeholder()}
        {countLabel}
        footerAction={method === "polis" ? writingTips : undefined}
        invalidMessage={!result.success && result.reason !== "plain_text_empty"
          ? m.participant_statement_too_large()
          : undefined}
      />
      {#if failure === "submit"}<p role="alert" class="text-red-darkest"
          >{m.participant_statement_failed()}</p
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
    errorMessage={decision?.mode === "statement-draft" && failure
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
      onclick={() => {
        requestDecision({ mode: "discard" });
      }}
      >{cleanupPending
        ? m.workspace_dialog_close()
        : m.project_create_cancel()}</Button
    >
    {#if !cleanupPending}
      <Button
        variant="solid"
        size="control"
        type="submit"
        form={formId}
        disabled={!result.success}
      >
        {m.participant_statement_submit()}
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
