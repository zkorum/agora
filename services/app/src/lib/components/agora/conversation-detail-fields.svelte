<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import type { normalizeRichTextInput } from "../../../../../shared/src/richText.js";
  import {
    countPlainTextCharacters,
    MAX_LENGTH_CONVERSATION_BODY,
    MAX_LENGTH_CONVERSATION_TITLE,
  } from "../../../../../shared/src/shared.js";

  let {
    title = $bindable(),
    descriptionHtml = $bindable(),
    status,
    disabled,
    focusDescription = false,
    showTitleError = true,
  }: {
    title: string;
    descriptionHtml: string;
    status:
      | ReturnType<typeof getProjectBodyStatus>
      | ReturnType<typeof normalizeRichTextInput>;
    disabled: boolean;
    focusDescription?: boolean;
    showTitleError?: boolean;
  } = $props();

  const feedback = $derived.by(() => {
    if ("failure" in status) return status;
    if (status.success)
      return {
        characterCount: countPlainTextCharacters(status.content.plainText)
          .characterCount,
        failure: undefined,
      };
    return {
      characterCount:
        status.reason === "html_too_long" ? undefined : status.count,
      failure: status.reason,
    };
  });
</script>

<Field
  label={m.conversation_settings_name()}
  bind:value={title}
  readonly={disabled}
  inputProps={{
    maxlength: MAX_LENGTH_CONVERSATION_TITLE,
    required: true,
    dir: "auto",
  }}
  error={showTitleError && !title.trim()
    ? m.conversation_settings_name_required()
    : undefined}
/>
<RichTextEditor
  label={m.conversation_settings_description()}
  value={descriptionHtml}
  onValueChange={(value: string) => {
    descriptionHtml = value;
  }}
  onready={(field: HTMLElement) => {
    if (focusDescription) field.focus();
  }}
  {disabled}
  placeholder={m.conversation_settings_add_description()}
  invalidMessage={feedback.failure === "html_too_long"
    ? "failure" in status
      ? m.project_body_html_too_long()
      : m.authoring_item_too_large()
    : feedback.failure
      ? m.conversation_settings_description_too_long({
          limit: formatExactAmount(MAX_LENGTH_CONVERSATION_BODY),
        })
      : undefined}
  countLabel={feedback.characterCount === undefined
    ? ""
    : formatCharacterCount({
        count: feedback.characterCount,
        limit: MAX_LENGTH_CONVERSATION_BODY,
      })}
/>
