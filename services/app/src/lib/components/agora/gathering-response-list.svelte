<script lang="ts">
  import { tick } from "svelte";

  import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    type GatheringResponseFormat,
    getGatheringResponseFields,
    normalizeGatheringSearch,
  } from "$logic/agora/gathering-format.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import SearchField from "$ui/shared/search-field.svelte";

  let {
    notice,
    responses,
    responseFormat,
  }: {
    notice: string | undefined;
    responses: readonly GatheringParticipantResponse[];
    responseFormat: Readonly<GatheringResponseFormat>;
  } = $props();

  const headingId = $props.id();
  const pageSize = 24;
  let visibleCount = $state(pageSize);
  let query = $state("");
  const locale = $derived(getLocale());
  const needle = $derived(
    normalizeGatheringSearch({ text: query.trim(), locale }),
  );
  const rows = $derived(
    responses.map(({ responseSlugId, answers }) => {
      const fields = getGatheringResponseFields({ responseFormat, answers });
      return {
        responseSlugId,
        fields,
        searchTerms: fields.map(({ value }) =>
          normalizeGatheringSearch({ text: value, locale }),
        ),
      };
    }),
  );
  const matchingRows = $derived(
    needle
      ? rows.filter(({ searchTerms }) =>
          searchTerms.some((text) => text.includes(needle)),
        )
      : rows,
  );
  function search(value: string) {
    query = value;
    visibleCount = pageSize;
  }
  async function showMore() {
    const firstNewIndex = visibleCount;
    visibleCount += pageSize;
    await tick();
    document.getElementById(`${headingId}-row-${firstNewIndex}`)?.focus();
  }
</script>

<Panel appearance="activity" labelledby={headingId}>
  <h2
    id={headingId}
    class="
      mb-3 text-title-sm font-semibold
      md:mb-6
    ">{m.gathering_analysis_participants()}</h2
  >
  {#if notice}
    <p class={["text-sm text-ink-light", rows.length > 0 && "mb-4"]}>{notice}</p
    >
  {:else if !rows.length}
    <p>{m.gathering_moderation_no_participant_responses()}</p>
  {/if}
  {#if rows.length}
    <SearchField
      label={m.authoring_search_responses()}
      aria-describedby={headingId}
      bind:value={() => query, search}
    />
    {#if matchingRows.length}
      <ul class="mt-4 grid gap-3 border-t border-sky-lighter pt-4">
        {#each matchingRows.slice(0, visibleCount) as row, index (row.responseSlugId)}
          <li
            id={`${headingId}-row-${index}`}
            tabindex="-1"
            class="rounded-xl border border-sky-lighter bg-sky-white p-4"
          >
            <GatheringAnswerList fields={row.fields} />
          </li>
        {/each}
      </ul>
      {#if matchingRows.length > visibleCount}
        <Button
          class="mt-4"
          size="control"
          variant="quiet"
          aria-describedby={headingId}
          onclick={showMore}>{m.common_see_more()}</Button
        >
      {/if}
    {:else}
      <p class="mt-4" role="status">{m.authoring_no_matching_responses()}</p>
    {/if}
  {/if}
</Panel>
