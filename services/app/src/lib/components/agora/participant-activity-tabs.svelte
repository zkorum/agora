<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { ParticipantDestination } from "$logic/agora/participant-paths.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import Tabs from "$ui/shared/tabs.svelte";

  import ParticipantActionBar from "./participant-action-bar.svelte";
  import { participantComparisonFilters } from "./participant-comparison-filter.js";
  import type { ParticipantCounts } from "./participant-count-details.js";
  import { participantOpinionFilters } from "./participant-opinion-filter.js";
  import ParticipantStatementLayout from "./participant-statement-layout.svelte";
  import type {
    ParticipantActivityTab as Tab,
    ParticipantBallotFilters,
    ParticipantStatementControls,
    ParticipantStatementFilter,
  } from "./view-types.js";

  let {
    tab,
    ontab,
    mapping,
    statementCount,
    destination,
    counts,
    add,
    composerTrigger = $bindable(null),
    filterOpen = $bindable(false),
    participate,
    analysis,
  }: {
    tab: Tab;
    ontab: (next: Tab) => void;
    mapping: Parameters<typeof participantOpinionFilters>[0] | undefined;
    statementCount: number;
    destination: ParticipantDestination | undefined;
    counts: ParticipantCounts;
    add: ParticipantStatementControls["add"];
    filterOpen?: boolean;
    composerTrigger?: HTMLElement | null;
    participate: Snippet<[ParticipantBallotFilters]>;
    analysis: Snippet;
  } = $props();
  let selectedFilter = $state<ParticipantStatementFilter>();
  const opinionFilters = $derived(
    mapping ? participantOpinionFilters(mapping) : [],
  );
  const comparisonFilters = $derived(
    mapping ? [] : participantComparisonFilters({ allowStatements: !!add }),
  );
  const items = $derived(mapping ? opinionFilters : comparisonFilters);
  const filters = $derived<ParticipantBallotFilters>({
    opinion:
      opinionFilters.find(({ value }) => value === selectedFilter)?.value ??
      "discover",
    comparison:
      comparisonFilters.find(({ value }) => value === selectedFilter)?.value ??
      "voting",
  });
  let tabBarHeight = $state(0);
  const tabs = $derived([
    {
      value: "participate",
      icon: mapping ? "opinion" : "ranking",
      compactLabel: true,
      count: formatAmount(statementCount),
      label: mapping
        ? m.prioritization_analysis_statements()
        : m.app_nav_participate(),
    },
    { value: "analysis", label: m.draft_preview_analysis(), icon: "results" },
  ] as const);
</script>

<div style:--analysis-sticky-top={`${tabBarHeight}px`}>
  <Tabs
    {tabs}
    value={tab}
    onValueChange={ontab}
    appearance="conversation"
    keepMounted={["participate"]}
    label={m.draft_preview_sections()}
    rootProps={{ dir: getTextDirection() }}
  >
    {#snippet layout(list: Snippet, panels: Snippet)}
      <ParticipantActionBar
        {list}
        {destination}
        {counts}
        bind:pinnedHeight={tabBarHeight}
      />
      <ParticipantStatementLayout
        {panels}
        dir={getTextDirection()}
        {tabBarHeight}
        controls={tab === "participate" && items.length > 1
          ? {
              items,
              value: mapping ? filters.opinion : filters.comparison,
              onfilter: (value: ParticipantStatementFilter) =>
                (selectedFilter = value),
              add,
            }
          : undefined}
        bind:filterOpen
        bind:composerTrigger
      />
    {/snippet}
    {#snippet panel(value: Tab)}
      {#if value === "participate"}
        <section aria-label={m.app_nav_participate()} class="min-w-0">
          {@render participate(filters)}
        </section>
      {:else}
        {@render analysis()}
      {/if}
    {/snippet}
  </Tabs>
</div>
