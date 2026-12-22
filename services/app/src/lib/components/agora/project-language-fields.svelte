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

<div class="flex min-w-0 flex-col gap-4">
  <div class="grid gap-1">
    <h2
      class="m-0 text-lg/6 font-semibold text-ink-darker"
      id={`${id}-languages-heading`}
    >
      {m.project_create_languages()}
    </h2>
    <p class="m-0 text-ink-light">
      {m.project_create_languages_description()}
    </p>
    <p class="mt-2 flex items-baseline gap-2 text-sm text-ink-light">
      <strong
        class="
          rounded-md bg-sky-lighter px-2 py-1 text-xs font-semibold
          text-ink-dark
        ">{m.project_create_auto()}</strong
      >
      <span>{m.project_create_auto_description()}</span>
    </p>
  </div>
  <TranslationLanguageFields
    inputId={`${id}-target-languages`}
    error={errors?.get(`${id}-target-languages`)}
    dir={direction}
    bind:targetLanguageCodes
    bind:dynamicTranslationEnabled
    {disabled}
  />
</div>
