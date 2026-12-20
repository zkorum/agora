<script lang="ts">
  import { type Snippet, tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import type { GatheringAnalysisResponse } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { contentAuthorName } from "$logic/agora/content-author.js";
  import {
    type GatheringResponseFormat,
    getGatheringResponseFields,
    normalizeGatheringSearch,
  } from "$logic/agora/gathering-format.js";
  import { visibleSlots } from "$logic/agora/visible-slots.js";
  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import ContentAuthor from "$ui/agora/content-author.svelte";
  import ContentCard from "$ui/agora/content-card.svelte";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import GatheringResponseNavigation from "$ui/agora/gathering-response-navigation.svelte";
  import GatheringResponseReader from "$ui/agora/gathering-response-reader.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Select from "$ui/shared/select.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import ContributionTranslation from "./contribution-translation.svelte";
  import {
    type GatheringResponseSort,
    type GatheringRow,
    prepareGatheringRows,
    sortGatheringRows,
  } from "./gathering-response-presentation.js";
  import { getReportChoices } from "./report-translations.svelte.js";

  let {
    conversationSlugId,
    responseFormat,
    responses,
    paging,
    emptyDescription,
    headingId,
  }: {
    responseFormat: Readonly<GatheringResponseFormat>;
    conversationSlugId?: string;
    responses: readonly GatheringAnalysisResponse[];
    paging?: {
      count: number;
      hasMore: boolean;
      refreshing: boolean;
      failed: boolean;
      request: (count: number) => Promise<void>;
    };
    emptyDescription: string;
    headingId: string;
  } = $props();

  const dir = $derived(getTextDirection());
  const locale = $derived(getLocale());
  const choices = getReportChoices();
  // The list cursor orders response identities, not the last saved edits.
  // Both saved-date sorts and search must include rows beyond that cursor.
  const sortOptions = $derived([
    ...(paging
      ? [{ value: "added", label: m.gathering_analysis_added() } as const]
      : []),
    { value: "newest", label: m.gathering_analysis_newest() },
    { value: "oldest", label: m.gathering_analysis_oldest() },
  ] as const);
  let selectedSort = $state<GatheringResponseSort | "added">();
  const sort = $derived(selectedSort ?? (paging ? "added" : "newest"));
  let query = $state("");
  const cardsPerPage = 24;
  let requestedPage = $state(0);

  const rows = $derived(
    prepareGatheringRows({ responses, responseFormat, locale }),
  );
  const sortedRows = $derived(
    sort === "added" ? rows : sortGatheringRows({ rows, sort }),
  );
  const needle = $derived(
    normalizeGatheringSearch({ text: query.trim(), locale }),
  );
  let readingId = $state<string>();
  function matchesSearch(row: GatheringRow) {
    // Changing language in the reader must not close it mid-read. Reapply
    // the search to this response when navigating away or closing.
    if (row.id === readingId) return true;
    const { displayContent, moderation, sourceVersion } = row.source;
    const choice =
      !moderation &&
      displayContent?.status === "available" &&
      displayContent.sourceVersion === sourceVersion
        ? choices?.get(displayContent)
        : undefined;
    if (choice?.showAlternate && "answers" in choice.alternate) {
      const fields = getGatheringResponseFields({
        responseFormat,
        answers: choice.alternate.answers,
      });
      return [
        contentAuthorName(row.author),
        ...fields.map(({ value }) => value),
      ].some((text) =>
        normalizeGatheringSearch({ text, locale }).includes(needle),
      );
    }
    return row.searchTerms.some((text) => text.includes(needle));
  }
  const matchingRows = $derived(
    needle ? sortedRows.filter(matchesSearch) : sortedRows,
  );
  const needsAll = $derived(sort !== "added" || !!needle);
  const total = $derived(
    paging && !needsAll ? paging.count : matchingRows.length,
  );
  const pageCount = $derived(Math.ceil(total / cardsPerPage));
  const page = $derived(Math.min(requestedPage, Math.max(0, pageCount - 1)));
  const pageEnd = $derived((page + 1) * cardsPerPage);
  const incomplete = $derived(
    paging?.hasMore && (needsAll || rows.length < pageEnd),
  );
  const cards = $derived(matchingRows.slice(page * cardsPerPage, pageEnd));
  const refreshing = $derived(paging?.refreshing);
  let previous = $state.raw<{
    page: number;
    sort: typeof sort;
    ids: string[];
  }>();
  // Remember only what was on screen when this refresh began. A partial
  // window or a changed search cannot establish that a response went away.
  function rememberPage() {
    if (!refreshing) return;
    previous = untrack(() =>
      needle || incomplete
        ? undefined
        : { page, sort, ids: cards.map((card) => card.id) },
    );
  }
  $effect(rememberPage);
  const slots = $derived.by(() => {
    const current = cards.map((card) => card.id);
    if (
      previous?.page !== page ||
      previous.sort !== sort ||
      needle ||
      paging?.hasMore
    )
      return current;
    return visibleSlots({
      current,
      previous: previous.ids,
      available: new Set(rows.map((row) => row.id)),
    });
  });

  // The dialog can navigate past the current grid page. Reuse mounted cards'
  // readings so opening one keeps its language and never needs a second request.
  const readers = new SvelteMap<string, Snippet>();
  function registerReader({ id, reader }: { id: string; reader: Snippet }) {
    return () => {
      readers.set(id, reader);
      return () => readers.delete(id);
    };
  }
  const listId = $props.id();
  let opener: HTMLElement | undefined;
  function selectResponse(id: string | undefined) {
    readingId = id;
    if (!paging || needsAll) return;
    // The reader can move beyond the grid's page, including through rows
    // already cached by a previous search. Keep both in the next refresh.
    const position = id
      ? matchingRows.findIndex((row) => row.id === id) + 1
      : 0;
    void paging.request(Math.max(pageEnd, position));
  }
  function resetPage() {
    previous = undefined;
    requestedPage = 0;
    void paging?.request(needsAll ? Infinity : cardsPerPage);
  }
  async function goToPage(next: number) {
    previous = undefined;
    requestedPage = next;
    void paging?.request(needsAll ? Infinity : pageEnd);
    await tick();
    const list = document.getElementById(listId);
    list?.focus({ preventScroll: true });
    list?.scrollIntoView({ block: "start" });
  }
</script>

{#snippet response(row: GatheringRow, position?: number)}
  {@const { sourceVersion, displayContent, moderation } = row.source}
  {#if conversationSlugId && !moderation && sourceVersion && displayContent?.status === "available" && displayContent.sourceVersion === sourceVersion}
    <ContributionTranslation
      {locale}
      subject={{
        kind: "gathering_response",
        conversationSlugId,
        responseSlugId: row.id,
        sourceVersion,
      }}
      {displayContent}
    >
      {#snippet answers(
        displayedAnswers: GatheringAnalysisResponse["answers"],
        control: Snippet,
      )}
        {@render content(
          row,
          getGatheringResponseFields({
            responseFormat,
            answers: displayedAnswers,
          }),
          position,
          control,
        )}
      {/snippet}
    </ContributionTranslation>
  {:else}
    {@render content(row, row.fields, position)}
  {/if}
{/snippet}

{#snippet content(
  row: GatheringRow,
  fields: GatheringRow["fields"],
  position: number | undefined,
  control?: Snippet,
)}
  {#snippet report()}
    {#if conversationSlugId && row.source.sourceVersion}
      <AbuseMenu
        target={{
          kind: "gatheringResponse",
          conversationSlugId,
          responseSlugId: row.id,
          sourceVersion: row.source.sourceVersion,
        }}
        displayedText={fields.map((field) => field.value).join("\n")}
      />
    {/if}
  {/snippet}
  {#snippet reader()}
    <div class="flex items-center justify-between gap-2">
      <ContentAuthor author={row.author} />
      {@render report()}
    </div>
    <GatheringAnswerList {fields} />
    {@render control?.()}
  {/snippet}
  {#if position !== undefined}
    <div
      class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-1"
      {@attach control && registerReader({ id: row.id, reader })}
    >
      <ContentCard
        author={row.author}
        {fields}
        position={{ current: position, total }}
        translation={readingId === row.id ? undefined : control}
        onread={(trigger: HTMLElement) => {
          opener = trigger;
          selectResponse(row.id);
        }}
      />
      {@render report()}
    </div>
  {:else}
    {@render reader()}
  {/if}
{/snippet}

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
              resetPage();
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
              selectedSort = next;
              resetPage();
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
    {#if incomplete}
      <p role="status" class="text-sm text-ink-light">
        {paging?.failed
          ? m.participant_conversation_load_error()
          : m.participant_conversation_loading()}
      </p>
    {:else if !rows.length && !slots.length}
      <EmptyState
        icon="message"
        title={m.gathering_analysis_empty()}
        description={emptyDescription}
      />
    {:else}
      {#each slots as id (id)}
        {@const index = cards.findIndex((card) => card.id === id)}
        <div animate:reorderResult in:revealResult>
          {#if index >= 0}
            {@render response(cards[index], page * cardsPerPage + index + 1)}
          {:else}
            <article
              class="
                rounded-xl border border-sky-lighter bg-sky-white p-3
                md:p-6
              "
            >
              <p role="status" class="text-statement text-ink-light italic">
                {m.notification_contribution_unavailable()}
              </p>
            </article>
          {/if}
        </div>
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
  {total}
  onrequest={paging?.request}
  pageFailed={paging?.failed}
  unavailable={paging &&
  !paging.hasMore &&
  readingId &&
  !rows.some((row) => row.id === readingId)
    ? m.notification_contribution_unavailable()
    : undefined}
  bind:readingId={() => readingId, selectResponse}
  focusTarget={() =>
    opener?.isConnected ? opener : document.getElementById(listId)}
>
  {#snippet children(row: (typeof matchingRows)[number])}
    {@const reader = readers.get(row.id)}
    {#if reader}
      {@render reader()}
    {:else}
      {@render response(row)}
    {/if}
  {/snippet}
</GatheringResponseReader>
