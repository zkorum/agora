<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  let {
    mode,
    errorMessage,
    pending = false,
    saveDisabled = false,
    saveDescription,
    discardDescription,
    dir,
    oncancel,
    onresolve,
    onclosefocus,
    saveConfirmation,
  }: {
    mode:
      | "discard"
      | "published-discard"
      | "published-leave"
      | "save-changes"
      | "statement-draft"
      | "discard-statement-draft"
      | undefined;
    errorMessage?: string;
    pending?: boolean;
    saveDisabled?: boolean;
    saveDescription?: string;
    discardDescription?: string;
    dir?: "ltr" | "rtl";
    oncancel: () => void;
    onclosefocus?: (event: Event) => void;
    saveConfirmation?: Snippet;
    onresolve: (action: "save" | "discard") => void | Promise<void>;
  } = $props();
  const leave = $derived(mode === "published-leave" || mode === "save-changes");
  const statement = $derived(mode === "statement-draft");
  const discardDraft = $derived(mode === "discard-statement-draft");
  const showSave = $derived(leave || statement);
  const description = $derived.by(() => {
    if (discardDraft) return undefined;
    if (statement) return m.participant_statement_draft_description();
    if (mode === "save-changes") return saveDescription;
    if (leave) return m.conversation_edit_leave_description();
    if (mode === "published-discard")
      return m.conversation_edit_discard_description();
    return discardDescription ?? m.editor_discard_description();
  });
  const keepId = $props.id();
</script>

{#snippet decisionContent()}
  {#if errorMessage}<p role="alert">{errorMessage}</p>{/if}
  {@render saveConfirmation?.()}
{/snippet}

<Dialog
  internal="decision"
  headingRole="confirmation"
  bind:open={
    () => mode !== undefined,
    (next) => {
      if (!next && !pending) oncancel();
    }
  }
  {dir}
  closeDisabled={pending}
  contentProps={{
    class: "overflow-y-auto",
    onCloseAutoFocus: onclosefocus,
    onOpenAutoFocus(event: Event) {
      const keep = document.getElementById(keepId);
      if (keep) {
        event.preventDefault();
        keep.focus({ preventScroll: true });
      }
    },
  }}
  title={discardDraft
    ? m.participant_statement_draft_discard()
    : statement
      ? m.participant_statement_draft_title()
      : leave
        ? m.conversation_edit_leave_title()
        : m.editor_discard_title()}
  {description}
  closeLabel={m.workspace_dialog_close()}
  children={errorMessage || saveConfirmation ? decisionContent : undefined}
>
  {#snippet footer()}
    <div
      class="
        flex w-full flex-wrap justify-end gap-2
        max-sm:flex-col
        [&_button]:min-w-0 [&_button]:wrap-anywhere [&_button]:whitespace-normal
      "
    >
      <Button
        id={keepId}
        variant={showSave ? "neutral" : "solid"}
        size="control"
        disabled={pending}
        onclick={oncancel}
        >{discardDraft
          ? m.project_create_cancel()
          : m.editor_keep_editing()}</Button
      >
      <Button
        variant="danger"
        size="control"
        loading={pending && !showSave}
        disabled={pending && showSave}
        onclick={() => onresolve("discard")}
      >
        {statement || discardDraft
          ? m.participant_statement_draft_discard()
          : m.editor_discard_changes()}
      </Button>
      {#if showSave}
        <Button
          variant="solid"
          size="control"
          loading={pending}
          disabled={!pending && saveDisabled}
          onclick={() => onresolve("save")}
          >{statement
            ? m.participant_statement_draft_save()
            : m.conversation_settings_save()}</Button
        >
      {/if}
    </div>
  {/snippet}
</Dialog>
