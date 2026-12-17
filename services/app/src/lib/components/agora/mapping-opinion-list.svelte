<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import Select from "$ui/shared/select.svelte";

  import { mappingOpinionList } from "./analysis-list.js";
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
  let filtersOpen = $state(false);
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
  const filterCount = $derived(
    Number(votes !== "all") + Number(origin !== "all"),
  );
  const rows = $derived(mappingOpinionList({ opinions, sort, votes, origin }));
  const sortOptions = $derived([
    { value: "most", label: m.mapping_list_most(), disabled: !hasSnapshot },
    { value: "least", label: m.mapping_list_least(), disabled: !hasSnapshot },
    { value: "newest", label: m.gathering_analysis_newest() },
    { value: "oldest", label: m.gathering_analysis_oldest() },
  ] as const);
</script>

<AnalysisList
  {rows}
  text={(opinion: PolisOpinion) => opinion.text}
  compact={false}
  filtered={filterCount > 0}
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
        if (next) changeFilters({ sort: next });
      }}
    >
      {#snippet leading()}
        <span
          class="icon-[lucide--arrow-up-down] size-4 shrink-0"
          aria-hidden="true"
        ></span>
      {/snippet}
    </Select>
    <Popover
      bind:open={filtersOpen}
      label={m.mapping_list_filters()}
      contentProps={{ dir, class: "grid w-80 gap-4 p-4" }}
    >
      {#snippet triggerButton({ props })}
        <Button
          {...props}
          variant={filterCount ? "tinted-outline" : "neutral"}
          size="control"
          class="
            whitespace-normal
            pointer-coarse:min-h-11
          "
        >
          <span
            class="icon-[lucide--list-filter] size-4 shrink-0"
            aria-hidden="true"
          ></span>
          {m.mapping_list_filters()}
          {#if filterCount}
            <span
              class="
                rounded-full bg-primary-base px-1.5 text-xs text-sky-white
              "
            >
              {formatExactAmount(filterCount)}
            </span>
          {/if}
        </Button>
      {/snippet}
      <div class="grid gap-2">
        <p class="text-sm font-semibold">{m.mapping_list_votes()}</p>
        <SegmentedControl
          label={m.mapping_list_votes()}
          rootProps={{ dir }}
          appearance="filter"
          disabled={!hasSnapshot}
          items={[
            { value: "all", label: m.mapping_list_all() },
            { value: "voted", label: m.mapping_list_voted() },
            { value: "unvoted", label: m.mapping_list_unvoted() },
          ]}
          value={votes}
          onchange={(value: string) => {
            if (value === "all" || value === "voted" || value === "unvoted")
              changeFilters({ votes: value });
          }}
        />
      </div>
      <div class="grid gap-2">
        <p class="text-sm font-semibold">{m.mapping_list_origin()}</p>
        <SegmentedControl
          label={m.mapping_list_origin()}
          rootProps={{ dir }}
          appearance="filter"
          items={[
            { value: "all", label: m.mapping_list_all() },
            { value: "seed", label: m.mapping_list_seed() },
            { value: "participant", label: m.mapping_list_participant() },
          ]}
          value={origin}
          onchange={(value: string) => {
            if (value === "all" || value === "seed" || value === "participant")
              changeFilters({ origin: value });
          }}
        />
      </div>
      <Button
        variant="ghost"
        size="control"
        disabled={!filterCount}
        onclick={() => {
          changeFilters({ votes: "all", origin: "all" });
          filtersOpen = false;
        }}
      >
        {m.selector_clear()}
      </Button>
    </Popover>
  {/snippet}
</AnalysisList>
