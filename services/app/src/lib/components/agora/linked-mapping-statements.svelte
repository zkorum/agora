<script lang="ts">
  import type { LinkedMappingAnalysis } from "#lib/api/linked-draft.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import type { PolisOutcome } from "$logic/agora/polis-analysis.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import MappingOutcomeDivider from "$ui/agora/mapping-outcome-divider.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    type MappingSort,
    mappingSortOptions,
    sortMappingStatements,
  } from "./analysis-list.js";
  import AnalysisList from "./analysis-list.svelte";

  let {
    source,
    analysis,
    selectedIds,
    ontoggle,
  }: {
    source: LinkedConversationSource;
    analysis: LinkedMappingAnalysis | undefined;
    selectedIds: ReadonlySet<string>;
    ontoggle: (id: string) => void;
  } = $props();

  const dir = $derived(getTextDirection());
  const outcomes = $derived(analysis?.outcomes);
  type View = PolisOutcome | "all";
  const views = $derived([
    { value: "approved", label: m.polis_analysis_approved() },
    { value: "rejected", label: m.polis_analysis_rejected() },
    { value: "divisive", label: m.polis_analysis_divisive() },
    { value: "all", label: m.submission_all() },
  ] as const);
  let view = $state<View>("approved");
  const ranking = $derived(view === "all" ? undefined : outcomes?.[view]);
  const sorts = $derived(mappingSortOptions(!!outcomes));
  let sort = $state<MappingSort>("most");
  const order = $derived(!outcomes && sort !== "oldest" ? "newest" : sort);

  const statements = $derived(
    ranking
      ? [...ranking.qualified, ...ranking.lowerRanked]
      : sortMappingStatements({
          rows: [...source.contributions],
          sort: order,
          voteCount: (row) => analysis?.voteCounts.get(row.id),
        }),
  );
  const rows = $derived(
    statements.map(({ id, content }, index) => ({
      id,
      content,
      rank: ranking ? index + 1 : undefined,
    })),
  );
  type Row = (typeof rows)[number];
  function statementText(row: Row) {
    return prioritizationItemText(row.content);
  }
</script>

<div class="grid min-w-0 gap-3">
  <div class="flex min-w-0 flex-wrap items-center gap-2">
    {#if outcomes}
      <Select
        type="single"
        {dir}
        items={views}
        value={view}
        placeholder={m.polis_filter_title()}
        triggerProps={{ "aria-label": m.polis_filter_title() }}
        onValueChange={(next: View | undefined) => {
          if (next) view = next;
        }}
      >
        {#snippet leading()}
          <span
            class="
              icon-[lucide--list-filter] size-4 shrink-0 text-primary-base
            "
            aria-hidden="true"
          ></span>
        {/snippet}
      </Select>
      <HelpDialog contextual {dir} title={m.linked_picker_recommendations()}>
        <div
          class="
            grid gap-2 rounded-xl border border-sky-lighter bg-sky-white p-4
          "
        >
          <div class="flex items-start gap-3">
            <span
              class="
                mt-0.5 icon-[lucide--square-check] size-5 shrink-0
                text-primary-base
              "
              aria-hidden="true"
            ></span>
            <div>
              <p class="font-semibold">{m.polis_analysis_approved()}</p>
              <p class="text-sm/relaxed">{m.linked_picker_recommended_help()}</p
              >
            </div>
          </div>
          <MappingOutcomeDivider />
          <div class="flex items-start gap-3">
            <span
              class="
                mt-0.5 icon-[lucide--square] size-5 shrink-0 text-ink-light
              "
              aria-hidden="true"
            ></span>
            <p class="text-sm/relaxed">{m.linked_picker_manual_help()}</p>
          </div>
        </div>
        <p class="text-sm/relaxed">{m.linked_picker_views_help()}</p>
      </HelpDialog>
    {:else}
      <span class="font-medium">{m.submission_all()}</span>
    {/if}
    {#if !ranking}
      <Select
        type="single"
        {dir}
        items={sorts}
        value={order}
        placeholder={m.mapping_list_sort()}
        triggerProps={{ "aria-label": m.mapping_list_sort() }}
        onValueChange={(next: MappingSort | undefined) => {
          if (next) sort = next;
        }}
      />
    {/if}
  </div>
  <AnalysisList
    {rows}
    compact={false}
    text={statementText}
    resetKey={ranking ? view : order}
  >
    {#snippet empty()}
      <p class="text-sm text-ink-base"
        >{ranking
          ? m.polis_analysis_empty_outcome()
          : m.mapping_report_no_statements()}</p
      >
    {/snippet}
    {#snippet children(visible: readonly Row[])}
      {@const boundary = ranking?.qualified.length ?? 0}
      {@const firstLower = visible.findIndex(
        ({ rank }) => rank !== undefined && rank > boundary,
      )}
      <ol class="grid min-w-0 gap-2">
        {#each visible as row, index (row.id)}
          <li class="grid min-w-0 gap-2">
            {#if index === firstLower}<MappingOutcomeDivider />{/if}
            <div
              class="
                rounded-xl border border-sky-lighter bg-sky-white px-4 py-2
                wrap-anywhere whitespace-pre-wrap
              "
            >
              <CheckboxField
                label={statementText(row)}
                labelDir="auto"
                checked={selectedIds.has(row.id)}
                onCheckedChange={() => {
                  ontoggle(row.id);
                }}
              >
                {#snippet leading()}
                  {#if row.rank !== undefined}
                    <span
                      class="
                        shrink-0 text-sm font-medium text-ink-light tabular-nums
                      ">{formatExactAmount(row.rank)}.</span
                    >
                  {/if}
                {/snippet}
              </CheckboxField>
            </div>
          </li>
        {/each}
      </ol>
    {/snippet}
  </AnalysisList>
</div>
