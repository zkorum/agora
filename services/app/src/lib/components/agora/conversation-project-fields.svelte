<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import type { ConversationSettings } from "$logic/agora/conversation-settings.js";
  import {
    projectEmailUpdatesSchema,
    type WorkspaceProject,
  } from "$logic/agora/project-creation.js";
  import { displayLanguages } from "$logic/shared/display-language.js";
  import Select from "$ui/shared/select.svelte";

  import ParticipationModeField from "./participation-mode-field.svelte";
  import { projectEmailUpdatesLabels } from "./project-presentation.js";
  import TranslationLanguageFields from "./translation-language-fields.svelte";

  let {
    settings = $bindable(),
    project,
    dir,
    disabled,
  }: {
    settings: ConversationSettings;
    project: WorkspaceProject;
    dir: "ltr" | "rtl";
    disabled: boolean;
  } = $props();

  function inherit(value: string) {
    return {
      value: "inherit" as const,
      label: m.conversation_settings_inherit_value({ value }),
    };
  }
  const emailLabels = $derived(projectEmailUpdatesLabels());
  const emailItems = $derived([
    inherit(emailLabels[project.emailUpdates]),
    ...projectEmailUpdatesSchema.options.map((value) => ({
      value,
      label: emailLabels[value],
      disabled: value === "ask" && !project.contact?.email,
    })),
  ]);
  const languageSummary = $derived(
    project.languageSettings.targetLanguageCodes.length
      ? new Intl.ListFormat(getLocale()).format(
          project.languageSettings.targetLanguageCodes.map(
            (code) => displayLanguages[code].label,
          ),
        )
      : m.conversation_settings_no_languages(),
  );
  const translationSummary = $derived(
    project.languageSettings.dynamicTranslationEnabled
      ? m.project_create_dynamic_translation_on()
      : m.project_create_dynamic_translation_off(),
  );
  const languageItems = $derived([
    inherit(
      `${languageSummary} · ${m.project_create_dynamic_translation()}: ${translationSummary}`,
    ),
    { value: "custom", label: m.conversation_settings_custom_languages() },
  ] as const);
</script>

<ParticipationModeField
  {dir}
  {disabled}
  projectDefault={project.authentication}
  value={settings.authentication}
  onchange={(value: ConversationSettings["authentication"]) => {
    settings.authentication = value;
  }}
/>
<Select
  type="single"
  variant="field"
  {dir}
  {disabled}
  items={languageItems}
  label={m.project_create_languages()}
  placeholder={m.project_create_languages()}
  value={settings.languageSettings ? "custom" : "inherit"}
  onValueChange={(value: "inherit" | "custom" | undefined) => {
    if (value === "inherit") settings.languageSettings = undefined;
    else if (value === "custom" && !settings.languageSettings) {
      settings.languageSettings = {
        ...project.languageSettings,
        targetLanguageCodes: [...project.languageSettings.targetLanguageCodes],
      };
    }
  }}
/>
{#if settings.languageSettings}
  <div class="grid min-w-0 gap-4 border-s-2 border-sky-lighter ps-4">
    <TranslationLanguageFields
      {dir}
      {disabled}
      bind:targetLanguageCodes={settings.languageSettings.targetLanguageCodes}
      bind:dynamicTranslationEnabled={
        settings.languageSettings.dynamicTranslationEnabled
      }
    />
  </div>
{/if}
<Select
  type="single"
  variant="field"
  {dir}
  {disabled}
  items={emailItems}
  label={m.project_create_email_updates()}
  placeholder={m.project_create_email_updates()}
  hint={project.contact?.email
    ? undefined
    : m.conversation_settings_email_contact_required()}
  value={settings.emailUpdates ?? "inherit"}
  onValueChange={(value: "inherit" | ConversationSettings["emailUpdates"]) => {
    if (value) settings.emailUpdates = value === "inherit" ? undefined : value;
  }}
/>
