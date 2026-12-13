<script lang="ts">
  import { untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import { normalizeRichTextInput } from "../../../../../shared/src/richText.js";
  import {
    countPlainTextCharacters,
    getRichTextCharacterLimit,
  } from "../../../../../shared/src/shared.js";
  import EditorDialog from "./editor-dialog.svelte";
  import type { ParticipantOpinionAction } from "./participant-opinion-action.js";

  let {
    action,
    onclose,
    returnFocus,
  }: {
    action: ParticipantOpinionAction;
    onclose: () => void;
    returnFocus: () => void;
  } = $props();
  let open = $state(true);
  let saving = $state(false);
  let failed = $state(false);
  const initial = untrack(() => (action.kind === "edit" ? action.html : ""));
  let html = $state(initial);
  const mode = $derived(action.kind === "edit" ? action.mode : "opinion");
  const normalized = $derived(normalizeRichTextInput({ html, mode }));
  const countLabel = $derived(
    !normalized.success && normalized.reason === "html_too_long"
      ? ""
      : formatCharacterCount({
          count: normalized.success
            ? countPlainTextCharacters(normalized.content.plainText)
                .characterCount
            : normalized.count,
          limit: getRichTextCharacterLimit(mode),
        }),
  );
  const title = $derived(
    action.kind === "edit"
      ? m.authoring_edit_statement()
      : m.authoring_delete_statement(),
  );
  const dirty = $derived(action.kind === "edit" && html !== initial);
  function confirm() {
    if (!open || saving) return;
    saving = true;
    failed = false;
    try {
      if (action.kind === "edit") {
        if (!normalized.success) return;
        failed = !action.save(normalized.content);
      } else failed = !action.remove();
      if (!failed) open = false;
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }
</script>

<EditorDialog
  bind:open
  {dirty}
  busy={saving}
  dir={getTextDirection()}
  {title}
  variant={action.kind === "edit" ? "composer" : undefined}
  headingRole={action.kind === "delete" ? "confirmation" : undefined}
  description={action.kind === "delete"
    ? m.participant_statement_delete_confirm()
    : undefined}
  closeLabel={m.workspace_dialog_close()}
  rootProps={{
    onOpenChangeComplete: (next: boolean) => {
      if (!next) onclose();
    },
  }}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      returnFocus();
    },
  }}
>
  <div class="grid gap-4">
    {#if action.kind === "edit"}
      <RichTextEditor
        composer
        value={html}
        onValueChange={(next: string) => {
          html = next;
        }}
        label={m.authoring_statement()}
        disabled={saving}
        placeholder={m.participant_statement_placeholder()}
        {countLabel}
        invalidMessage={!normalized.success &&
        normalized.reason !== "plain_text_empty"
          ? m.participant_statement_too_large()
          : undefined}
      />
    {:else}
      <blockquote
        class="rounded-lg bg-sky-lightest p-3 text-statement text-ink-base"
      >
        <ExpandableText text={action.text} lines={4} />
      </blockquote>
    {/if}
    {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
  </div>
  {#snippet footer(requestCancel)}
    <Button variant="neutral" disabled={saving} onclick={requestCancel}
      >{m.project_create_cancel()}</Button
    >
    <Button
      variant={action.kind === "delete" ? "danger" : "solid"}
      loading={saving}
      disabled={action.kind === "edit" && (!normalized.success || !dirty)}
      onclick={confirm}
      >{action.kind === "edit" ? m.conversation_settings_save() : title}</Button
    >
  {/snippet}
</EditorDialog>
