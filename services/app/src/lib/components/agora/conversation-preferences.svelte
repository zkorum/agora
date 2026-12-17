<script lang="ts">
  import type { ParticipationSettings } from "#lib/api/published-mapping-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import TranslationLanguageFields from "./translation-language-fields.svelte";

  type Preferences = ParticipationSettings["preferences"];
  let {
    defaults,
    value,
    disabled,
    discoveryRef = $bindable(null),
    onchange,
  }: {
    defaults: ParticipationSettings["defaults"];
    value: Preferences;
    disabled: boolean;
    discoveryRef?: HTMLElement | null;
    onchange: (change: Partial<Preferences>) => void;
  } = $props();
  const dir = $derived(getTextDirection());
  const custom = $derived(
    value.language.languageSettingsSource === "conversation_override"
      ? value.language.multilingualSetting
      : undefined,
  );
  const email = $derived(value.conversationEmailUpdateEnabledOverride);
  function updateLanguage(
    change: Partial<ParticipationSettings["defaults"]["language"]>,
  ) {
    onchange({
      language: {
        languageSettingsSource: "conversation_override",
        multilingualSetting: { ...(custom ?? defaults.language), ...change },
      },
    });
  }
</script>

<Select
  type="single"
  {dir}
  {disabled}
  label={m.project_create_languages()}
  placeholder={m.project_create_languages()}
  value={value.language.languageSettingsSource}
  items={[
    { value: "project_inherited", label: m.conversation_settings_defaults() },
    {
      value: "conversation_override",
      label: m.conversation_settings_custom_languages(),
    },
  ]}
  onValueChange={(source: string | undefined) => {
    if (source === "conversation_override") updateLanguage({});
    if (source === "project_inherited")
      onchange({ language: { languageSettingsSource: source } });
  }}
/>
<TranslationLanguageFields
  {dir}
  disabled={disabled || !custom}
  bind:targetLanguageCodes={
    () => (custom ?? defaults.language).additionalLanguageCodes,
    (
      additionalLanguageCodes: ParticipationSettings["defaults"]["language"]["additionalLanguageCodes"],
    ) => {
      updateLanguage({ additionalLanguageCodes });
    }
  }
  bind:dynamicTranslationEnabled={
    () => (custom ?? defaults.language).dynamicTranslationEnabled,
    (dynamicTranslationEnabled: boolean) => {
      updateLanguage({ dynamicTranslationEnabled });
    }
  }
/>
<Select
  type="single"
  {dir}
  disabled={disabled || !defaults.canConfigureEmailUpdates}
  label={m.project_create_email_updates()}
  placeholder={m.project_create_email_updates()}
  value={email === null ? "inherit" : email ? "ask" : "off"}
  items={[
    {
      value: "inherit",
      label: m.conversation_settings_inherit_value({
        value: defaults.emailUpdatesEnabled
          ? m.project_create_email_ask()
          : m.project_create_email_off(),
      }),
    },
    { value: "ask", label: m.project_create_email_ask() },
    { value: "off", label: m.project_create_email_off() },
  ]}
  onValueChange={(next) => {
    if (next)
      onchange({
        conversationEmailUpdateEnabledOverride:
          next === "inherit" ? null : next === "ask",
      });
  }}
/>
{#if (email ?? defaults.emailUpdatesEnabled) && !defaults.hasContactEmail}
  <p role="status">{m.conversation_settings_contact()}</p>
{/if}
<SettingRow
  icon="globe"
  bind:ref={discoveryRef}
  title={m.conversation_settings_discovery()}
  description={defaults.directoryVisibility === "unlisted"
    ? m.conversation_settings_unlisted()
    : undefined}
  {disabled}
  bind:checked={
    () => value.isIndexed,
    (isIndexed: boolean) => {
      onchange({ isIndexed });
    }
  }
/>
