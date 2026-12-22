<script lang="ts">
  import type { ParticipationSettings } from "#lib/api/published-mapping-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Select from "$ui/shared/select.svelte";

  import TranslationLanguageFields from "./translation-language-fields.svelte";

  type Preferences = ParticipationSettings["preferences"];
  let {
    defaults,
    emailIssue,
    value,
    disabled,
    discoveryId,
    onchange,
  }: {
    defaults: ParticipationSettings["defaults"];
    emailIssue: string | undefined;
    value: Preferences;
    disabled: boolean;
    discoveryId?: string;
    onchange: (change: Partial<Preferences>) => void;
  } = $props();
  const id = $props.id();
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
  error={emailIssue}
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
<div>
  <CheckboxField
    id={discoveryId}
    label={m.conversation_settings_discovery()}
    aria-describedby="{id}-discovery"
    {disabled}
    bind:checked={
      () => value.isIndexed,
      (isIndexed: boolean) => {
        onchange({ isIndexed });
      }
    }
  />
  <p id="{id}-discovery" class="ps-7 text-sm text-ink-light">
    {m.conversation_settings_discovery_description()}
  </p>
</div>
<div>
  <CheckboxField
    label={m.conversation_settings_share_when_closed()}
    aria-describedby="{id}-closed"
    {disabled}
    bind:checked={
      () => value.shareWhenClosed ?? true,
      (shareWhenClosed: boolean) => {
        onchange({ shareWhenClosed });
      }
    }
  />
  <p id="{id}-closed" class="ps-7 text-sm text-ink-light">
    {m.conversation_settings_share_when_closed_description()}
  </p>
</div>
