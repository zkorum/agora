<script lang="ts">
  import { tick } from "svelte";

  import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    type GatheringResponseFormat,
    normalizeGatheringSearch,
  } from "$logic/agora/gathering-format.js";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import ContentAuthor from "$ui/agora/content-author.svelte";
  import ContentCard from "$ui/agora/content-card.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import GatheringResponseNavigation from "$ui/agora/gathering-response-navigation.svelte";
  import GatheringResponseReader from "$ui/agora/gathering-response-reader.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    type GatheringResponseSort,
    prepareGatheringRows,
    sortGatheringRows,
  } from "./gathering-response-presentation.js";

  let {
    responseFormat,
    responses,
    emptyDescription,
    headingId,
  }: {
    responseFormat: Readonly<GatheringResponseFormat>;
    responses: readonly GatheringAnalysisResponse[];
    emptyDescription: string;
    headingId: string;
  } = $props();

  const dir = $derived(getTextDirection());
  const locale = $derived(getLocale());
  const sortOptions = $derived([
    { value: "newest", label: m.gathering_analysis_newest() },
    { value: "oldest", label: m.gathering_analysis_oldest() },
  ] as const);
  let sort = $state<GatheringResponseSort>("newest");
  let query = $state("");
  const cardsPerPage = 24;
  let requestedPage = $state(0);

  const rows = $derived(
    prepareGatheringRows({ responses, responseFormat, locale }),
  );
  const sortedRows = $derived(sortGatheringRows({ rows, sort }));
  const needle = $derived(
    normalizeGatheringSearch({ text: query.trim(), locale }),
  );
  const matchingRows = $derived(
    needle
      ? sortedRows.filter((row) =>
          row.searchTerms.some((text) => text.includes(needle)),
        )
      : sortedRows,
  );
  const pageCount = $derived(Math.ceil(matchingRows.length / cardsPerPage));
  const page = $derived(Math.min(requestedPage, Math.max(0, pageCount - 1)));
  const cards = $derived(
    matchingRows.slice(page * cardsPerPage, (page + 1) * cardsPerPage),
  );

  let readingId = $state<string>();
  const listId = $props.id();
  let opener: HTMLElement | undefined;
  async function goToPage(next: number) {
    requestedPage = next;
    await tick();
    const list = document.getElementById(listId);
    list?.focus({ preventScroll: true });
    list?.scrollIntoView({ block: "start" });
  }
</script>

<AnalysisReportSection {headingId} title={m.gathering_analysis_all()}>
  {#if rows.length}
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div
        class="max-w-79 min-w-0 flex-[1_1_10rem] [--search-field-width:100%]"
      >
        <SearchField
          bind:value={
            () => query,
            (value: string) => {
              query = value;
              requestedPage = 0;
            }
          }
          label={m.authoring_search_responses()}
        />
      </div>
      {#if rows.length > 1}
        <Select
          type="single"
          {dir}
          items={sortOptions}
          value={sort}
          placeholder={m.gathering_analysis_sort()}
          triggerProps={{ "aria-label": m.gathering_analysis_sort() }}
          onValueChange={(next: typeof sort | undefined) => {
            if (next) {
              sort = next;
              requestedPage = 0;
            }
          }}
        />
      {/if}
    </div>
  {/if}
  <div
    role="group"
    aria-label={m.gathering_analysis_all()}
    tabindex="-1"
    id={listId}
    class="
      grid scroll-mt-[calc(var(--analysis-sticky-top,0px)+0.5rem)] gap-2
      md:gap-3
    "
  >
    {#if !rows.length}
      <EmptyState
        icon="message"
        title={m.gathering_analysis_empty()}
        description={emptyDescription}
      />
    {:else}
      {#each cards as card, index (card.id)}
        <ContentCard
          author={card.author}
          fields={card.fields}
          position={{
            current: page * cardsPerPage + index + 1,
            total: matchingRows.length,
          }}
          onread={(trigger: HTMLElement) => {
            opener = trigger;
            readingId = card.id;
          }}
        />
      {:else}
        <p role="status" class="text-sm text-ink-light"
          >{m.authoring_no_matching_responses()}</p
        >
      {/each}
      {#if pageCount > 1}
        <GatheringResponseNavigation
          index={page}
          count={pageCount}
          ongo={goToPage}
        />
      {/if}
    {/if}
  </div>
</AnalysisReportSection>

<GatheringResponseReader
  rows={matchingRows}
  bind:readingId
  focusTarget={() =>
    opener?.isConnected ? opener : document.getElementById(listId)}
>
  {#snippet children(row: (typeof matchingRows)[number])}
    <ContentAuthor author={row.author} />
    <GatheringAnswerList fields={row.fields} />
  {/snippet}
</GatheringResponseReader>
