<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import type { ProjectLanguageCode } from "$logic/agora/project-creation.js";

  import TranslationLanguageFields from "./translation-language-fields.svelte";

  let {
    id,
    direction,
    disabled,
    errors,
    targetLanguageCodes = $bindable(),
    dynamicTranslationEnabled = $bindable(),
  }: {
    id: string;
    direction: "ltr" | "rtl";
    disabled: boolean;
    errors?: ReadonlyMap<string, string>;
    targetLanguageCodes: ProjectLanguageCode[];
    dynamicTranslationEnabled: boolean;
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
</div>
