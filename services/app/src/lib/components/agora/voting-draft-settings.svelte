<script lang="ts" generics="Snapshot">
  import { type ComponentProps, untrack } from "svelte";

  import type { ResultsVisibility } from "#lib/api/results-visibility.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { MappingDraftChanges } from "$logic/agora/draft-edit-review.js";
  import Select from "$ui/shared/select.svelte";

  import DraftSettings from "./draft-settings.svelte";
  import MappingAnalysisFields from "./mapping-analysis-fields.svelte";
  import {
    visibilityLabel,
    visibilityQuestion,
  } from "./published-result-review.js";

  type Options = Pick<
    MappingDraftChanges,
    | "aiLabelingEnabled"
    | "preferredOpinionGroupCount"
    | "communityResultsVisibility"
  >;
  let {
    original,
    options,
    onstage,
    ...settings
  }: Pick<
    ComponentProps<typeof DraftSettings>,
    | "settingsKey"
    | "query"
    | "result"
    | "pending"
    | "setupDirty"
    | "showApproval"
  > & {
    original: Snapshot;
    options:
      | ({ method: "mapping" } & Required<Options>)
      | {
          method: "comparisons" | "qv";
          communityResultsVisibility: ResultsVisibility;
        };
    onstage: (edit: {
      original: Snapshot;
      patch: Options;
    }) => (() => void) | undefined;
  } = $props();

  // A background refresh must not move the baseline of the open dialog.
  const initial = untrack(() => ({ original, options }));
  const { method, communityResultsVisibility } = initial.options;
  const analysis =
    initial.options.method === "mapping" ? initial.options : undefined;
  let labels = $state(analysis?.aiLabelingEnabled ?? false);
  let groups = $state(analysis?.preferredOpinionGroupCount ?? null);
  let visibility = $state(communityResultsVisibility);
  const choices: readonly ResultsVisibility[] = [
    "everyone",
    "while_closed",
    "facilitators_only",
  ];
  const items = $derived(
    choices
      .filter((value) => method !== "qv" || value !== "everyone")
      .map((value) => ({ value, label: visibilityLabel({ method, value }) })),
  );
  const question = $derived(visibilityQuestion(method));
  const patch = $derived<Options>({
    ...(visibility !== communityResultsVisibility && {
      communityResultsVisibility: visibility,
    }),
    ...(analysis &&
      labels !== analysis.aiLabelingEnabled && { aiLabelingEnabled: labels }),
    ...(analysis &&
      groups !== analysis.preferredOpinionGroupCount && {
        preferredOpinionGroupCount: groups,
      }),
  });
  const edited = $derived(Object.keys(patch).length > 0);
</script>

<DraftSettings
  {...settings}
  additionalEdited={edited}
  onstageAdditional={() =>
    edited ? onstage({ original: initial.original, patch }) : undefined}
>
  {#snippet additional(disabled: boolean)}
    <Select
      type="single"
      variant="field"
      dir={getTextDirection()}
      label={question}
      placeholder={question}
      hint={method === "qv" ? m.qv_tally_visibility_help() : undefined}
      {items}
      value={visibility}
      {disabled}
      onValueChange={(next: ResultsVisibility | undefined) => {
        if (next && !disabled && (method !== "qv" || next !== "everyone"))
          visibility = next;
      }}
    />
    {#if analysis}
      <MappingAnalysisFields {disabled} bind:labels bind:groups />
    {/if}
  {/snippet}
</DraftSettings>
