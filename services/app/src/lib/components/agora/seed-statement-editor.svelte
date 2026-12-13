<script lang="ts">
  import { untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { LinkedStatementRow } from "$logic/agora/linked-conversation.js";
  import { parsePrioritizationItem } from "$logic/agora/prioritization-item.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import LinkedStatementOrigin from "$ui/agora/linked-statement-origin.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import {
    countPlainTextCharacters,
    countUnicodeCodePoints,
    getRichTextCharacterLimit,
    hasVisiblePlainText,
    MAX_LENGTH_OPINION,
  } from "../../../../../shared/src/shared.js";
  import {
    type AuthoringContent,
    isDuplicateSeedStatement,
  } from "./conversation-authoring.js";
  import EditorDialog from "./editor-dialog.svelte";
  import OpinionWritingTips from "./opinion-writing-tips.svelte";

  let {
    statements,
    initialId,
    initialValue,
    wording,
    prioritizing,
    readOnly,
    pending,
    canAdd,
    dir,
    onsave,
    onclose,
    returnFocus,
  }: {
    statements: Readonly<AuthoringContent["statements"]>;
    initialId: string | undefined;
    initialValue: string;
    wording?: Pick<LinkedStatementRow, "originalContent" | "latestContent">;
    prioritizing: boolean;
    readOnly: boolean;
    pending: boolean;
    canAdd: boolean;
    dir: "ltr" | "rtl";
    onsave: (row: {
      id: string | undefined;
      content: string;
      originalContent?: string;
    }) => boolean;
    onclose: () => void;
    returnFocus: () => void;
  } = $props();
  const formId = $props.id();
  const fieldId = `${formId}-field`;
  const errorId = `${formId}-error`;
  let open = $state(true);
  let dismissTips = $state<() => void>();
  // Compare against the row we opened, not a later refresh of the props.
  const initial = untrack(() => ({
    id: initialId,
    content: initialValue,
    originalContent: wording?.originalContent,
  }));
  let adoptedLatest = $state<string>();
  let statement = $state(initial.content);
  let failure = $state<"duplicate" | "save">();
  const title = $derived(
    readOnly
      ? prioritizing
        ? m.authoring_seed_items()
        : m.authoring_seed_opinions()
      : initial.id
        ? m.authoring_edit_statement()
        : m.authoring_add_statement(),
  );
  const item = $derived(
    prioritizing ? parsePrioritizationItem(statement) : undefined,
  );
  // Empty paragraphs, whitespace, and list markers alone are not proposals.
  // Keep the raw value for other invalid drafts, which still contain edits.
  function comparableStatement({
    value,
    parsed,
  }: {
    value: string;
    parsed: ReturnType<typeof parsePrioritizationItem> | undefined;
  }) {
    if (parsed?.success) return parsed.content.html;
    return parsed?.reason === "plain_text_empty" ? "" : value;
  }
  const openingStatement = untrack(() =>
    comparableStatement({ value: initial.content, parsed: item }),
  );
  const dirty = $derived(
    !readOnly &&
      (adoptedLatest !== undefined ||
        comparableStatement({ value: statement, parsed: item }) !==
          openingStatement),
  );
  const countLabel = $derived.by(() => {
    if (!item)
      return formatCharacterCount({
        count: countUnicodeCodePoints(statement),
        limit: MAX_LENGTH_OPINION,
      });
    if (!item.success && item.reason === "html_too_long") return "";
    return formatCharacterCount({
      count: item.success
        ? countPlainTextCharacters(item.content.plainText).characterCount
        : item.count,
      limit: getRichTextCharacterLimit("ranking_item"),
    });
  });
  const submission = $derived.by(() => {
    if (item) return item.success ? item.content.html : undefined;
    const text = statement.trim();
    return hasVisiblePlainText(text) &&
      countUnicodeCodePoints(text) <= MAX_LENGTH_OPINION
      ? text
      : undefined;
  });
  function update(value: string) {
    statement = value;
    failure = undefined;
  }
  function chooseWording({
    value,
    useLatest,
  }: {
    value: string;
    useLatest: boolean;
  }) {
    adoptedLatest = useLatest ? value : undefined;
    update(value);
    document.getElementById(fieldId)?.focus({ preventScroll: true });
  }
  function validate() {
    if (submission === undefined) return false;
    if (
      initial.content !== submission &&
      isDuplicateSeedStatement({
        statements,
        id: initial.id,
        plainText: item?.success ? item.content.plainText : submission,
        prioritizing,
      })
    ) {
      failure = "duplicate";
      return false;
    }
    return true;
  }
  function focusInvalid() {
    document.getElementById(fieldId)?.focus();
  }
  function focusEditor(event?: Event) {
    if (!open) {
      event?.preventDefault();
      return;
    }
    if (readOnly || pending) return;
    const field =
      document.getElementById(fieldId) ?? document.getElementById(formId);
    if (field) {
      event?.preventDefault();
      field.focus({ preventScroll: true });
    }
  }
  function save() {
    const content = submission;
    if (!open || pending || readOnly || content === undefined) return false;
    const existing =
      initial.id === undefined
        ? undefined
        : statements.find((row) => row.id === initial.id);
    if (
      (initial.id === undefined
        ? !canAdd
        : existing?.content !== initial.content) ||
      wording?.originalContent !== initial.originalContent ||
      (adoptedLatest !== undefined && adoptedLatest !== wording?.latestContent)
    ) {
      failure = "save";
      return false;
    }
    try {
      if (
        !onsave({
          id: initial.id,
          content,
          originalContent: adoptedLatest ?? initial.originalContent,
        })
      ) {
        failure = "save";
        return false;
      }
      return true;
    } catch {
      failure = "save";
      return false;
    }
  }
</script>

<EditorDialog
  {dirty}
  saveOnExit={{
    save,
    validate,
    focusInvalid,
    disabled: submission === undefined || readOnly,
  }}
  busy={pending}
  bind:open
  {dir}
  {title}
  variant="composer"
  description={readOnly ? m.authoring_closed_content() : undefined}
  closeLabel={m.workspace_dialog_close()}
  rootProps={{
    onOpenChangeComplete: (next: boolean) => {
      if (!next) onclose();
    },
  }}
  contentProps={{
    onOpenAutoFocus: focusEditor,
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      returnFocus();
    },
  }}
>
  <form
    id={formId}
    tabindex="-1"
    class={[
      "grid gap-3",
      !prioritizing && !readOnly && "max-md:compact-composer-writing-height",
    ]}
    onsubmit={(event) => {
      event.preventDefault();
      if (dismissTips) return;
      if (!validate()) focusInvalid();
      else if (save()) open = false;
    }}
  >
    {#if wording}<LinkedStatementOrigin />{/if}
    {#if failure === "save"}<p role="alert">{m.authoring_action_failed()}</p
      >{/if}
    {#if prioritizing}
      <RichTextEditor
        id={fieldId}
        composer
        onready={(field: HTMLElement) => {
          // Don't steal focus if the user moved on while Tiptap was loading.
          if (
            open &&
            !pending &&
            !readOnly &&
            document.activeElement?.id === formId
          )
            field.focus({ preventScroll: true });
        }}
        value={statement}
        onValueChange={update}
        label={m.authoring_statement()}
        placeholder={m.authoring_add_statement()}
        disabled={readOnly || pending}
        {countLabel}
        invalidMessage={failure === "duplicate"
          ? m.activity_duplicate_seed()
          : item && !item.success && item.reason !== "plain_text_empty"
            ? m.authoring_item_too_large()
            : undefined}
      />
    {:else}
      {#snippet writingTips()}
        <OpinionWritingTips
          bind:dismiss={dismissTips}
          disabled={pending}
          onreturn={focusEditor}
        />
      {/snippet}
      <Field
        label={m.authoring_statement()}
        placeholder={readOnly ? undefined : m.opinion_placeholder()}
        multiline
        readonly={readOnly || pending}
        bind:value={() => statement, update}
        hint={countLabel}
        footerAction={readOnly ? undefined : writingTips}
        textareaProps={{
          id: fieldId,
          class:
            "resize-none text-base leading-relaxed [--field-textarea-min-height:var(--composer-writing-height)] [field-sizing:content]",
          required: true,
          maxlength: MAX_LENGTH_OPINION * 2,
          "aria-invalid": failure === "duplicate" || undefined,
          "aria-describedby": failure === "duplicate" ? errorId : undefined,
        }}
      />
      {#if failure === "duplicate"}<p
          id={errorId}
          role="alert"
          class="text-red-darkest">{m.activity_duplicate_seed()}</p
        >{/if}
    {/if}
    {#if wording && !readOnly}
      {@const original = initial.originalContent}
      {@const latest = wording.latestContent}
      {@const offerLatest = latest !== original}
      {#if offerLatest || statement !== original || adoptedLatest !== undefined}
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          {#if offerLatest && original !== undefined}
            <p class="w-full text-sm text-ink-light"
              >{m.linked_source_changed()}</p
            >
          {/if}
          {#if offerLatest}
            <Button
              variant="quiet"
              size="control"
              disabled={pending ||
                (adoptedLatest === latest && statement === latest)}
              onclick={() => {
                chooseWording({ value: latest, useLatest: true });
              }}>{m.linked_use_latest()}</Button
            >
          {/if}
          {#if original !== undefined}<Button
              variant="quiet"
              size="control"
              disabled={pending ||
                (statement === original && adoptedLatest === undefined)}
              onclick={() => {
                chooseWording({ value: original, useLatest: false });
              }}>{m.linked_restore_original()}</Button
            >{/if}
        </div>
      {/if}
    {/if}
  </form>
  {#snippet footer(requestClose)}
    {#if readOnly}
      <Button variant="solid" disabled={pending} onclick={requestClose}
        >{m.authoring_done()}</Button
      >
    {:else}
      <Button
        variant="neutral"
        size="control"
        disabled={pending}
        onclick={requestClose}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        size="control"
        type="submit"
        form={formId}
        disabled={pending || submission === undefined}
        >{m.authoring_done()}</Button
      >
    {/if}
  {/snippet}
</EditorDialog>
