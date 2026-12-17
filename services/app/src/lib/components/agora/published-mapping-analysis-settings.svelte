<script lang="ts">
  import { onDestroy, untrack } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import type { MappingProposal } from "./published-mapping-review.js";
  import { getPublishedSettingsOpening } from "./published-preview-settings.svelte.js";

  let {
    aiLabelingEnabled,
    preferredOpinionGroupCount,
    disabled,
    onlabels,
    ongroups,
  }: {
    aiLabelingEnabled: boolean;
    preferredOpinionGroupCount: number | null;
    disabled: boolean;
    onlabels: (
      change: NonNullable<MappingProposal["aiLabelingEnabled"]>,
    ) => void;
    ongroups: (
      change: NonNullable<MappingProposal["preferredOpinionGroupCount"]>,
    ) => void;
  } = $props();
  const opening = getPublishedSettingsOpening();
  const initial = untrack(() => ({
    aiLabelingEnabled,
    preferredOpinionGroupCount,
  }));
  let labels = $state(initial.aiLabelingEnabled);
  let groups = $state(initial.preferredOpinionGroupCount);
  const dirty = $derived(
    labels !== initial.aiLabelingEnabled ||
      groups !== initial.preferredOpinionGroupCount,
  );
  const groupChoices = $derived([
    { value: "auto", label: m.polis_controls_auto() },
    ...[2, 3, 4, 5, 6].map((count) => ({
      value: String(count),
      label: m.polis_controls_groups({ count }),
    })),
  ]);
  onDestroy(
    opening.register({
      dirty: () => dirty,
      busy: () => false,
      canKeep: () => !dirty || !disabled,
      keep() {
        if (disabled) return;
        if (labels !== initial.aiLabelingEnabled)
          onlabels({ expected: initial.aiLabelingEnabled, value: labels });
        if (groups !== initial.preferredOpinionGroupCount)
          ongroups({
            expected: initial.preferredOpinionGroupCount,
            value: groups,
          });
      },
    }),
  );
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
