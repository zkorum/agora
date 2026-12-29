<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import ParticipationModeField from "./participation-mode-field.svelte";
  import ProjectLanguageFields from "./project-language-fields.svelte";
  import type { ProjectDefaults } from "./project-settings-review.js";

  let {
    id,
    dir,
    value,
    allowStrong,
    disabled,
    canConfigureEmailUpdates,
    emailIssue,
    needsContact,
    onchange,
    survey,
  }: {
    id: string;
    dir: "ltr" | "rtl";
    value: ProjectDefaults;
    allowStrong: boolean;
    disabled: boolean;
    canConfigureEmailUpdates: boolean;
    emailIssue: string | undefined;
    needsContact: boolean;
    onchange: (change: Partial<ProjectDefaults>) => void;
    survey: Snippet;
  } = $props();
</script>

<section
  id={`${id}-access`}
  data-project-defaults
  tabindex="-1"
  class="
    grid shrink-0 gap-4 border-t border-sky-lighter pt-6
    sm:gap-6
  "
  aria-labelledby={`${id}-access-heading`}
>
  <div class="grid gap-1">
    <h2
      id={`${id}-access-heading`}
      class="text-lg/6 font-semibold text-ink-darker"
    >
      {m.project_detail_participation()}
    </h2>
    <p class="text-ink-light">{m.project_defaults_description()}</p>
  </div>
  <ParticipationModeField
    {dir}
    heading="h3"
    {allowStrong}
    {disabled}
    value={value.participationMode}
    onchange={(participationMode: ProjectDefaults["participationMode"]) => {
      onchange({ participationMode });
    }}
  />
  <Select
    type="single"
    variant="field"
    {dir}
    disabled={disabled || !canConfigureEmailUpdates}
    label={m.project_create_email_updates()}
    placeholder={m.project_create_email_updates()}
    hint={needsContact
      ? m.conversation_settings_contact()
      : m.project_create_email_updates_description()}
    error={emailIssue}
    value={value.emailUpdatesEnabled ? "ask" : "off"}
    items={[
      { value: "ask", label: m.project_create_email_ask() },
      { value: "off", label: m.project_create_email_off() },
    ]}
    onValueChange={(next) => {
      if (next) onchange({ emailUpdatesEnabled: next === "ask" });
    }}
  />
  {@render survey()}
</section>

<section
  id={`${id}-moderation`}
  tabindex="-1"
  class="grid shrink-0 gap-4 border-t border-sky-lighter pt-6"
  aria-labelledby={`${id}-moderation-heading`}
>
  <h2
    id={`${id}-moderation-heading`}
    class="text-lg/6 font-semibold text-ink-darker"
  >
    {m.moderation_section()}
  </h2>
  <SettingRow
    icon="eye"
    title={m.pre_moderation_heading()}
    description={value.preModerationEnabled
      ? m.pre_moderation_on_hint()
      : m.pre_moderation_off_hint()}
    {disabled}
    bind:checked={
      () => value.preModerationEnabled,
      (preModerationEnabled: boolean) => {
        onchange({ preModerationEnabled });
      }
    }
  />
</section>

<section
  id={`${id}-languages`}
  tabindex="-1"
  class="grid shrink-0 gap-4 border-t border-sky-lighter pt-6"
  aria-labelledby={`${id}-languages-heading`}
>
  <ProjectLanguageFields
    {id}
    direction={dir}
    {disabled}
    bind:targetLanguageCodes={
      () => value.languageSettings.targetLanguageCodes,
      (
        targetLanguageCodes: ProjectDefaults["languageSettings"]["targetLanguageCodes"],
      ) => {
        onchange({
          languageSettings: { ...value.languageSettings, targetLanguageCodes },
        });
      }
    }
    bind:dynamicTranslationEnabled={
      () => value.languageSettings.dynamicTranslationEnabled,
      (dynamicTranslationEnabled: boolean) => {
        onchange({
          languageSettings: {
            ...value.languageSettings,
            dynamicTranslationEnabled,
          },
        });
      }
    }
  />
</section>
