<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import {
    type ProjectLanguageCode,
    projectTitleSchema,
  } from "$logic/agora/project-creation.js";
  import { displayLanguages } from "$logic/shared/display-language.js";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import {
    type getActiveProjectLocalizationDrafts,
    getProjectBodyEditorFeedback,
  } from "./project-presentation.js";
  import TranslationLanguageFields from "./translation-language-fields.svelte";

  let {
    id,
    direction,
    disabled,
    hasOriginalBody,
    errors,
    targetLanguageCodes = $bindable(),
    dynamicTranslationEnabled = $bindable(),
    activeLocalizations = $bindable(),
  }: {
    id: string;
    direction: "ltr" | "rtl";
    disabled: boolean;
    hasOriginalBody: boolean;
    errors?: ReadonlyMap<string, string>;
    targetLanguageCodes: ProjectLanguageCode[];
    dynamicTranslationEnabled: boolean;
    activeLocalizations: ReturnType<typeof getActiveProjectLocalizationDrafts>;
  } = $props();
</script>

<div class="flex flex-col gap-6">
  <div class="flex flex-col gap-1">
    <h2
      class="m-0 text-lg/6 font-semibold text-ink-darker"
      id={`${id}-languages-heading`}
    >
      {m.project_create_languages()}
    </h2>
    <p class="m-0 text-base text-ink-light">
      {m.project_create_languages_description()}
    </p>
  </div>
  <p class="m-0 text-sm text-ink-light">
    <strong class="me-2 text-ink-dark">{m.project_create_auto()}</strong>
    {m.project_create_auto_description()}
  </p>
  <TranslationLanguageFields
    inputId={`${id}-target-languages`}
    error={errors?.get(`${id}-target-languages`)}
    dir={direction}
    bind:targetLanguageCodes
    bind:dynamicTranslationEnabled
    {disabled}
  />
  {#if activeLocalizations.length > 0}
    <p class="m-0 text-sm text-ink-light">
      {dynamicTranslationEnabled
        ? m.project_create_manual_translations_optional()
        : m.project_create_manual_translations_required()}
    </p>
    {#each activeLocalizations as { draft, status, translationRequired } (draft.languageCode)}
      <div class="flex flex-col gap-3 rounded-xl border border-sky-lighter p-4">
        <h3 class="m-0 text-base font-semibold text-ink-dark">
          {displayLanguages[draft.languageCode].label}
        </h3>
        <Field
          label={m.project_create_localized_name({
            language: displayLanguages[draft.languageCode].label,
          })}
          bind:value={draft.projectTitle}
          error={errors?.get(`${id}-name-${draft.languageCode}`)}
          readonly={disabled}
          inputProps={{
            id: `${id}-name-${draft.languageCode}`,
            required: translationRequired,
            maxlength: projectTitleSchema.maxLength ?? undefined,
          }}
        />
        <RichTextEditor
          id={`${id}-body-${draft.languageCode}`}
          label={m.project_create_localized_body({
            language: displayLanguages[draft.languageCode].label,
          })}
          value={draft.body}
          onValueChange={(value: string) => {
            draft.body = value;
          }}
          placeholder={m.project_create_body_placeholder()}
          {disabled}
          required={translationRequired && hasOriginalBody}
          {...getProjectBodyEditorFeedback({
            status,
            error: errors?.get(`${id}-body-${draft.languageCode}`),
          })}
        />
      </div>
    {/each}
  {/if}
</div>
