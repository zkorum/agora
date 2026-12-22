<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  let {
    labels = $bindable(),
    groups = $bindable(),
    disabled,
  }: {
    labels: boolean;
    groups: number | null;
    disabled: boolean;
  } = $props();
  const groupChoices = $derived([
    { value: "auto", label: m.polis_controls_auto() },
    ...[2, 3, 4, 5, 6].map((count) => ({
      value: String(count),
      label: m.polis_controls_groups({ count }),
    })),
  ]);
</script>

<div class="grid min-w-0 gap-3">
  <SettingRow
    title={m.conversation_settings_ai_labels()}
    icon="analysis"
    {disabled}
    bind:checked={labels}
  />
  <Select
    type="single"
    variant="field"
    dir={getTextDirection()}
    label={m.conversation_settings_preferred_groups()}
    items={groupChoices}
    value={String(groups ?? "auto")}
    placeholder={m.polis_controls_auto()}
    {disabled}
    onValueChange={(selected: string | undefined) => {
      if (selected) groups = selected === "auto" ? null : Number(selected);
    }}
  />
</div>
