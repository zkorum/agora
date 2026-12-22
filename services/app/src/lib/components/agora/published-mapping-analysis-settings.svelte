<script lang="ts">
  import { onDestroy, untrack } from "svelte";

  import MappingAnalysisFields from "./mapping-analysis-fields.svelte";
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

<MappingAnalysisFields {disabled} bind:labels bind:groups />
