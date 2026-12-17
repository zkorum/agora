<script lang="ts">
  import { onDestroy, untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    getProjectBodyStatus,
    projectBodyCharacterLimit,
  } from "$logic/agora/project-rich-text.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import { MAX_LENGTH_CONVERSATION_TITLE } from "../../../../../shared/src/shared.js";
  import { getPublishedSettingsOpening } from "./published-preview-settings.svelte.js";

  interface Change {
    original: string;
    mine: string;
  }
  let {
    title,
    description,
    disabled,
    ontitle,
    ondescription,
  }: {
    title: string;
    description: string;
    disabled: boolean;
    ontitle: (change: Change) => void;
    ondescription: (change: Change) => void;
  } = $props();
  const opening = getPublishedSettingsOpening();
  // A refresh while Settings is open must not replace either the user's
  // wording or the version they saw when they started editing it.
  const initial = untrack(() => ({ title, description }));
  let name = $state(initial.title);
  let body = $state(initial.description);
  const status = $derived(getProjectBodyStatus(body));
  const dirty = $derived(
    name !== initial.title || body !== initial.description,
  );
  const valid = $derived(
    !!name.trim() &&
      name.trim().length <= MAX_LENGTH_CONVERSATION_TITLE &&
      !status.failure,
  );
  onDestroy(
    opening.register({
      dirty: () => dirty,
      busy: () => false,
      canKeep: () => !dirty || (!disabled && valid),
      keep() {
        if (disabled || !valid) return;
        if (name !== initial.title)
          ontitle({ original: initial.title, mine: name.trim() });
        if (body !== initial.description)
          ondescription({ original: initial.description, mine: status.html });
      },
    }),
  );
</script>

<div class="grid min-w-0 gap-3">
  <Field
    label={m.conversation_settings_name()}
    bind:value={name}
    readonly={disabled}
    inputProps={{
      maxlength: MAX_LENGTH_CONVERSATION_TITLE,
      required: true,
      dir: "auto",
    }}
    error={!name.trim() ? m.conversation_settings_name_required() : undefined}
  />
  <RichTextEditor
    label={m.conversation_settings_description()}
    value={body}
    onValueChange={(value: string) => {
      body = value;
    }}
    {disabled}
    placeholder={m.conversation_settings_add_description()}
    invalidMessage={status.failure === "html_too_long"
      ? m.project_body_html_too_long()
      : status.failure
        ? m.conversation_settings_description_too_long({
            limit: formatExactAmount(projectBodyCharacterLimit),
          })
        : undefined}
    countLabel={formatCharacterCount({
      count: status.characterCount,
      limit: projectBodyCharacterLimit,
    })}
  />
</div>
