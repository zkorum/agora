<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import { collectionFilter } from "$ui/shared/collection-filter.js";
  import CollectionFilters from "$ui/shared/collection-filters.svelte";
  import Select from "$ui/shared/select.svelte";

  import { mappingOpinionList, mappingSortOptions } from "./analysis-list.js";
  import AnalysisList from "./analysis-list.svelte";
  import { analysisListReading } from "./analysis-navigation.js";

  let {
    opinions,
    hasSnapshot,
    children,
  }: {
    opinions: readonly PolisOpinion[];
    hasSnapshot: boolean;
    children: Snippet<[readonly PolisOpinion[]]>;
  } = $props();

  type Options = Parameters<typeof mappingOpinionList>[0];
  const dir = $derived(getTextDirection());
  const getReading = analysisListReading();
  const reading = $derived(getReading(false));
  const {
    sort: selectedSort,
    votes: selectedVotes,
    origin,
  } = $derived(reading);

  function changeFilters(next: Partial<Omit<Options, "opinions">>) {
    Object.assign(reading, next);
    reading.expanded = undefined;
  }
  const sort = $derived(
    !hasSnapshot && (selectedSort === "most" || selectedSort === "least")
      ? "newest"
      : selectedSort,
  );
  const votes = $derived(hasSnapshot ? selectedVotes : "all");
  const rows = $derived(mappingOpinionList({ opinions, sort, votes, origin }));
  const sortOptions = $derived(mappingSortOptions(hasSnapshot));
</script>

<AnalysisList
  {rows}
  text={(opinion: PolisOpinion) => opinion.text}
  compact={false}
  filtered={votes !== "all" || origin !== "all"}
  resetKey={`${sort}:${votes}:${origin}`}
  {children}
>
  {#snippet controls()}
    <Select
      type="single"
      {dir}
      items={sortOptions}
      value={sort}
      placeholder={m.mapping_list_sort()}
      triggerProps={{ "aria-label": m.mapping_list_sort() }}
      onValueChange={(next: Options["sort"] | undefined) => {
        if (next && next !== sort) changeFilters({ sort: next });
      }}
    >
      {#snippet leading()}
        <span
          class="icon-[lucide--arrow-up-down] size-4 shrink-0"
          aria-hidden="true"
        ></span>
      {/snippet}
    </Select>
    <CollectionFilters
      filters={[
        collectionFilter({
          label: m.mapping_list_votes(),
          disabled: !hasSnapshot,
          items: [
            { value: "all", label: m.mapping_list_all() },
            { value: "voted", label: m.mapping_list_voted() },
            { value: "unvoted", label: m.mapping_list_unvoted() },
          ],
          value: votes,
          onchange: (next) => {
            changeFilters({ votes: next });
          },
        }),
        collectionFilter({
          label: m.mapping_list_origin(),
          items: [
            { value: "all", label: m.mapping_list_all() },
            { value: "seed", label: m.mapping_list_seed() },
            { value: "participant", label: m.mapping_list_participant() },
          ],
          value: origin,
          onchange: (next) => {
            changeFilters({ origin: next });
          },
        }),
      ]}
    />
  {/snippet}
</AnalysisList>
