<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { rankingSourceKey } from "$logic/agora/plural-voting.js";
  import type { PublishedPluralRanking } from "$logic/agora/prioritization-analysis.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import { createSelectionSearch } from "$ui/shared/selection.js";

  import OpinionGroupMap from "./polis-analysis/opinion-group-map.svelte";
  import type { ResolveRankingSource } from "./ranking-source-navigation.js";

  let {
    ranking,
    resolveSource,
  }: { ranking: PublishedPluralRanking; resolveSource?: ResolveRankingSource } =
    $props();
  const id = $props.id();
  let open = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
  let query = $state("");
  const batchSize = 50;
  let limit = $state(batchSize);
  let detailKey = $state<string>();
  const labels = $derived({
    projectSurvey: m.plural_project_questions(),
    activitySurvey: m.plural_this_survey(),
    linkedMappingSurvey: m.plural_linked_survey(),
    mapping: m.plural_opinion_groups(),
  });
  const rows = $derived(
    open
      ? ranking.sources.map((source, sourceIndex) => ({
          ...source,
          sourceIndex,
          value: source.reference
            ? rankingSourceKey(source.reference)
            : `unavailable-${sourceIndex}`,
          label: source.title ?? m.plural_source_unavailable(),
          searchText: `${labels[source.kind]} ${source.originTitle ?? ""}`,
        }))
      : [],
  );
  // Coverage is in published source order, not search or display order.
  function sourceCoverage(sourceIndex: number) {
    const { coverage } = ranking;
    if (coverage.status === "withheld") return;
    const source = coverage.sources.at(sourceIndex);
    if (!source) return;
    switch (source.status) {
      case "omitted":
        return { status: source.status, note: m.plural_source_omitted() };
      case "measured":
        return {
          status: source.status,
          note: m.plural_source_overlap({
            count: fmt(source.matchedBallots),
            total: fmt(coverage.eligibleBallots),
          }),
        };
    }
  }
  const search = $derived(createSelectionSearch(rows));
  const filtered = $derived(query.trim() ? search(query) : rows);
  const visible = $derived(filtered.slice(0, limit));
  const selectedSource = $derived(
    detailKey === undefined
      ? undefined
      : rows.find((row) => row.value === detailKey),
  );
  const destination = $derived(
    selectedSource?.reference && resolveSource?.(selectedSource.reference),
  );
  const detail = $derived(
    (destination ?? selectedSource?.mappingInput) ? selectedSource : undefined,
  );
  const kinds = [
    "projectSurvey",
    "activitySurvey",
    "linkedMappingSurvey",
    "mapping",
  ] as const;
  async function showDetail(value: string) {
    detailKey = value;
    await tick();
    document
      .getElementById(id)
      ?.querySelector("[data-dialog-scroll-body]")
      ?.scrollTo({ top: 0 });
    document.getElementById(`${id}-back`)?.focus();
  }
  async function back() {
    const previous = detailKey;
    detailKey = undefined;
    await tick();
    document.getElementById(`${id}-row-${previous}`)?.focus();
  }
</script>

{#snippet sourcesBack()}
  <DialogBackButton
    id={`${id}-back`}
    label={m.plural_ranking_sources()}
    onclick={back}
  />
{/snippet}

<Button
  variant="ghost"
  size="control"
  class="min-h-11 px-2"
  bind:ref={trigger}
  aria-haspopup="dialog"
  aria-expanded={open}
  aria-controls={open ? id : undefined}
  onclick={() => {
    query = "";
    limit = batchSize;
    detailKey = undefined;
    open = true;
  }}
>
  {m.plural_ranking_sources()}
</Button>
<Dialog
  bind:open
  variant="participant-action"
  title={detail?.label ?? m.plural_ranking_sources()}
  backAction={detail ? sourcesBack : undefined}
  dir={getTextDirection()}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    id,
    onEscapeKeydown: (event: KeyboardEvent) => {
      if (detail) {
        event.preventDefault();
        void back();
      }
    },
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
      document.getElementById(`${id}-sources`)?.focus({ preventScroll: true });
    },
    onCloseAutoFocus: (event: Event) => {
      if (trigger?.isConnected) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      }
    },
  }}
>
  {#if detail}
    {@const coverage = sourceCoverage(detail.sourceIndex)}
    {#if detail.kind === "mapping"}
      {#if detail.mappingInput}
        {@const { mode, groupCount, solution } = detail.mappingInput}
        <p class="my-3 text-sm"
          >{mode === "closing"
            ? m.result_inputs_closing()
            : m.result_inputs_live()} · {m.polis_controls_groups({
            count: fmt(groupCount),
          })}</p
        >
        {#if solution}
          {#if solution.checkpointName}<p class="mb-1 text-sm"
              >{m.polis_controls_checkpoint_status({
                checkpoint: solution.checkpointName,
              })}</p
            >{/if}
          <p class="mb-3 text-sm text-ink-light">{m.plural_mapping_sizes()}</p>
          <OpinionGroupMap
            groups={solution.groups}
            total={solution.participantCount}
          />
        {/if}
      {:else if coverage?.status !== "omitted"}
        <p class="mt-3 text-sm">{m.plural_mapping_unknown()}</p>
      {/if}
    {:else if destination?.kind === "answer"}
      {@const selected = destination.selected}
      <p class="mt-4 text-sm text-ink-light"
        >{m.participant_survey_my_answers()}</p
      >
      <p class="mt-1 wrap-anywhere"
        ><bdi
          >{selected?.[0] ??
            (selected
              ? m.participant_survey_manage_skipped()
              : m.participant_survey_manage_unanswered())}</bdi
        ></p
      >
    {/if}
    {#if coverage}<p class="mt-3 text-sm text-ink-light">{coverage.note}</p
      >{/if}
    {#if detail.kind === "mapping" && destination?.kind === "link"}<Button
        variant="ghost"
        size="control"
        href={destination.href}
        class="mt-3">{m.plural_open_mapping()}</Button
      >{/if}
  {:else}
    <div
      id={`${id}-sources`}
      role="region"
      aria-label={ranking.label}
      tabindex="-1"
      class="
        grid min-w-0 grid-cols-1 gap-4 rounded-sm wrap-anywhere
        focus-visible:outline-2 focus-visible:-outline-offset-2
        focus-visible:outline-primary-base
      "
    >
      <p class="text-sm text-ink-light"><bdi>{ranking.label}</bdi></p>
      {#if rows.length > 1}
        <div class="[--search-field-width:100%]"
          ><SearchField
            label={m.explore_search()}
            bind:value={
              () => query,
              (value: string) => {
                query = value;
                limit = batchSize;
              }
            }
          /></div
        >
      {/if}
      {#each kinds as kind (kind)}
        {@const matches = visible.filter((row) => row.kind === kind)}
        {@const first = matches.at(0)}
        {#if first}
          <section class="min-w-0">
            <h3 class="font-semibold">{labels[kind]}</h3>
            {#if first.originTitle}<p class="text-sm text-ink-light"
                ><bdi>{first.originTitle}</bdi></p
              >{/if}
            <ul class="mt-1 divide-y divide-sky-lighter">
              {#each matches as row (row.value)}
                {@const dest = row.reference && resolveSource?.(row.reference)}
                {@const coverage = sourceCoverage(row.sourceIndex)}
                {@const descriptionId = coverage
                  ? `${id}-overlap-${row.sourceIndex}`
                  : undefined}
                <li>
                  {#if dest ?? row.mappingInput}
                    <Button
                      id={`${id}-row-${row.value}`}
                      aria-describedby={descriptionId}
                      variant="ghost"
                      size="control"
                      class="
                        min-h-11 w-full justify-start px-2 text-start
                        whitespace-normal
                      "
                      {...dest?.kind === "link" && row.kind !== "mapping"
                        ? {
                            href: dest.href,
                            onclick: (event: MouseEvent) => {
                              if (
                                !event.ctrlKey &&
                                !event.metaKey &&
                                !event.shiftKey &&
                                !event.altKey
                              )
                                open = false;
                            },
                          }
                        : { onclick: () => showDetail(row.value) }}
                      trailingIcon="icon-[lucide--chevron-right] size-4 shrink-0 rtl:-scale-x-100"
                    >
                      <bdi class="min-w-0 flex-1 wrap-anywhere">{row.label}</bdi
                      >
                    </Button>
                  {:else}
                    <span
                      id={`${id}-row-${row.value}`}
                      aria-describedby={descriptionId}
                      tabindex="-1"
                      class="block p-2 text-ink-light"
                      ><bdi>{row.label}</bdi></span
                    >
                  {/if}
                  {#if coverage}<p
                      id={descriptionId}
                      class="px-2 pb-2 text-sm text-ink-light"
                      >{coverage.note}</p
                    >{/if}
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      {/each}
      {#if filtered.length > limit}
        <Button
          variant="quiet"
          size="control"
          onclick={async () => {
            const next = filtered.at(limit);
            limit += batchSize;
            await tick();
            if (next)
              document.getElementById(`${id}-row-${next.value}`)?.focus();
          }}>{m.common_see_more()}</Button
        >
      {/if}
      {#if !filtered.length}<p role="status">{m.selector_no_results()}</p>{/if}
    </div>
  {/if}
  {#snippet footer()}
    <Button variant="solid" size="control" onclick={() => (open = false)}
      >{m.help_dialog_done()}</Button
    >
  {/snippet}
</Dialog>
