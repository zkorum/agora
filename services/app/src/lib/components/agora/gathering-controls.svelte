<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Panel from "$ui/shared/panel.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import PreModerationField from "./pre-moderation-field.svelte";

  let {
    amendment,
    allowNewResponses,
    onallow,
    approval,
    onapproval,
    projectDefault,
    disabled,
    dir,
  }: {
    amendment: boolean;
    allowNewResponses: boolean;
    onallow: (value: boolean) => void;
    approval: boolean | null;
    onapproval: (value: boolean | null) => void;
    projectDefault: boolean;
    disabled: boolean;
    dir: "ltr" | "rtl";
  } = $props();
  const id = $props.id();
</script>

{#if amendment}
  <Panel appearance="activity" labelledby={`${id}-participation`}>
    <h2
      id={`${id}-participation`}
      class="
        mb-3 text-panel-title font-medium text-ink-dark
        md:mb-6
      "
    >
      {m.gathering_participation_heading()}
    </h2>
    <SettingRow
      title={m.gathering_additional_participants()}
      description={m.gathering_additional_participants_help()}
      icon="message"
      {disabled}
      bind:checked={() => allowNewResponses, onallow}
    />
  </Panel>
{/if}
<Panel appearance="activity" labelledby={`${id}-moderation`}>
  <h2
    id={`${id}-moderation`}
    class="
      mb-3 text-panel-title font-medium text-ink-dark
      md:mb-6
    "
  >
    {m.moderation_section()}
  </h2>
  <PreModerationField
    gathering
    value={approval}
    {projectDefault}
    {dir}
    {disabled}
    onchange={onapproval}
  />
</Panel>
