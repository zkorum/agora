<script lang="ts">
  import dropdownIcon from "#lib/assets/agora/project-creation/dropdown.svg";
  import languagesIcon from "#lib/assets/agora/project-creation/languages.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    type ProjectLanguageCode,
    projectLanguageSchema,
    projectTargetLanguageLimit,
  } from "$logic/agora/project-creation.js";
  import { getDisplayLanguageItems } from "$logic/shared/display-language.js";
  import Combobox from "$ui/shared/combobox.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  let {
    dir,
    inputId,
    error,
    disabled,
    targetLanguageCodes = $bindable(),
    dynamicTranslationEnabled = $bindable(),
  }: {
    dir: "ltr" | "rtl";
    inputId?: string;
    error?: string;
    disabled: boolean;
    targetLanguageCodes: ProjectLanguageCode[];
    dynamicTranslationEnabled: boolean;
  } = $props();

  const languages = $derived(
    getDisplayLanguageItems({
      displayLocale: getLocale(),
      codes: projectLanguageSchema.options,
    }),
  );
  const languageItems = $derived(
    languages.map((item) => ({
      ...item,
      disabled:
        (!dynamicTranslationEnabled ||
          targetLanguageCodes.length >= projectTargetLanguageLimit) &&
        !targetLanguageCodes.includes(item.value),
    })),
  );
</script>

<SettingRow
  title={m.project_create_dynamic_translation()}
  description={m.project_create_dynamic_translation_description()}
  icon="globe"
  bind:checked={dynamicTranslationEnabled}
  disabled={disabled ||
    (dynamicTranslationEnabled
      ? targetLanguageCodes.length > 0
      : targetLanguageCodes.length > projectTargetLanguageLimit)}
/>
<Combobox
  type="multiple"
  variant="field"
  {dir}
  {error}
  inputProps={{ id: inputId }}
  items={languageItems}
  label={m.project_create_additional_languages()}
  hint={dynamicTranslationEnabled
    ? m.project_create_additional_languages_hint({
        limit: projectTargetLanguageLimit,
      })
    : m.project_create_translation_off_hint()}
  placeholder={m.language_search()}
  noResultsLabel={m.language_search_empty()}
  triggerProps={{ "aria-label": m.language_search() }}
  bind:value={targetLanguageCodes}
  rootProps={{ name: "targetLanguageCodes" }}
  clearable
  disabled={disabled ||
    (!dynamicTranslationEnabled && targetLanguageCodes.length === 0)}
>
  {#snippet indicator()}<img src={dropdownIcon} alt="" />{/snippet}
  {#snippet leading()}<img src={languagesIcon} alt="" />{/snippet}
</Combobox>
