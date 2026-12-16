<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";

  import type { RankingMode } from "../../../../../shared/src/types/zod.js";
  import BwsChoice from "./bws-choice.svelte";
  import ChoiceGroup from "./choice-group.svelte";
  import GatheringResponseReader from "./gathering-response-reader.svelte";
  import PrioritizationItemContent from "./prioritization-item-content.svelte";
  import type { BwsSelection, ReadChoice } from "./view-types.js";

  interface Candidate {
    id: string;
    content: string;
    translation?: Snippet;
  }
  let {
    method,
    candidates,
    linkedGathering,
    selection,
    detailsHeader,
    disabled,
    clearOnly = false,
    beforeChange,
    onchange,
  }: {
    method: RankingMode;
    candidates: readonly Candidate[];
    linkedGathering: boolean;
    selection: BwsSelection;
    detailsHeader?: Snippet<[id: string]>;
    disabled: boolean;
    clearOnly?: boolean;
    beforeChange?: (trigger?: HTMLInputElement) => boolean;
    onchange: (choice: BwsSelection) => void;
  } = $props();

  const items = $derived(
    candidates.map(({ id, content, translation }) => ({
      value: id,
      content,
      translation: readingId === id ? undefined : translation,
      label: linkedGathering
        ? m.participant_comparison_choose_response()
        : m.participant_comparison_choose(),
    })),
  );
  let readingId = $state<string>();
  let trigger: HTMLElement | undefined;
  const read: ReadChoice = ({ value, opener }) => {
    trigger = opener;
    readingId = value;
  };
  function select(best: string | undefined) {
    if (clearOnly && best !== undefined) return;
    if (beforeChange && !beforeChange()) return;
    if (best === undefined) {
      onchange({});
      return;
    }
    const other = candidates.find(({ id }) => id !== best);
    if (other) onchange({ best, worst: other.id });
  }
</script>

{#if method === "pairwise"}
  <ChoiceGroup
    label={m.participant_comparison_pairwise_prompt()}
    {items}
    {disabled}
    {clearOnly}
    selected={selection.best}
    detailsHeader={linkedGathering ? undefined : detailsHeader}
    onread={linkedGathering ? read : undefined}
    onselect={select}
  />
  {#if linkedGathering}
    <!-- The target task is the entire reader scope, never the source collection. -->
    <GatheringResponseReader
      rows={candidates}
      bind:readingId
      focusTarget={() => trigger}
    >
      {#snippet children(item: Candidate)}
        <div class="min-w-0">
          {@render detailsHeader?.(item.id)}
          <PrioritizationItemContent voting content={item.content} />
          {@render item.translation?.()}
        </div>
      {/snippet}
    </GatheringResponseReader>
  {/if}
{:else}
  <BwsChoice
    {items}
    {selection}
    {detailsHeader}
    {beforeChange}
    {disabled}
    {clearOnly}
    {onchange}
  />
{/if}
