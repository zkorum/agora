<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    getGatheringExcerpt,
    getGatheringResponseFields,
    normalizeGatheringSearch,
  } from "$logic/agora/gathering-format.js";
  import type {
    LinkedContribution,
    LinkedConversationSource,
  } from "$logic/agora/linked-conversation.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import GatheringResponseReader from "$ui/agora/gathering-response-reader.svelte";
  import LinkedContributionRows from "$ui/agora/linked-contribution-rows.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import SearchField from "$ui/shared/search-field.svelte";

  import type { LinkedContributionPager } from "./view-types.js";

  let {
    source,
    contributions,
    selectedIds,
    ontoggle,
    pager,
    autoLoad = false,
    amendment,
  }: {
    source: LinkedConversationSource;
    contributions: readonly LinkedContribution[];
    selectedIds?: ReadonlySet<string>;
    ontoggle?: (id: string) => void;
    pager?: LinkedContributionPager;
    autoLoad?: boolean;
    amendment?: {
      onremove: ((id: string) => boolean) | undefined;
      disabled: boolean;
      focusChooser: () => void;
    };
  } = $props();
  const uid = $props.id();
  let query = $state("");
  const showSearch = $derived(
    amendment ? contributions.length > 24 || !!query : contributions.length > 0,
  );
  let readingId = $state<string>();
  let opener: HTMLElement | undefined;
  const locale = $derived(getLocale());
  const gathering = $derived(source.conversationType === "gathering");
  function responseFields(row: LinkedContribution) {
    return gathering && source.responseFormat && row.answers
      ? getGatheringResponseFields({
          responseFormat: source.responseFormat,
          answers: row.answers,
        })
      : [];
  }
  function rowTitle(row: LinkedContribution) {
    if (!gathering) return prioritizationItemText(row.content);
    const text =
      responseFields(row)[0]?.value ?? prioritizationItemText(row.content);
    return (
      getGatheringExcerpt({ text, limit: 96, locale }) ||
      m.gathering_analysis_no_answers()
    );
  }
  // Populate the full-text index only when searching, not when opening the picker.
  const searchIndex = $derived(
    contributions.map((row) => {
      const fields = responseFields(row);
      const text = fields.length
        ? fields.map(({ label, value }) => `${label} ${value}`).join(" ")
        : prioritizationItemText(row.content);
      return { row, text: normalizeGatheringSearch({ locale, text }) };
    }),
  );
  const needle = $derived(
    normalizeGatheringSearch({ locale, text: showSearch ? query.trim() : "" }),
  );
  const visible = $derived(
    needle
      ? searchIndex
          .filter(({ text }) => text.includes(needle))
          .map(({ row }) => row)
      : contributions,
  );
  function read({ id, trigger }: { id: string; trigger: HTMLElement }) {
    opener = trigger;
    readingId = id;
  }
  async function loadManually(event: MouseEvent) {
    const button = event.currentTarget;
    const firstNew = visible.length;
    const filter = needle;
    await pager?.loadMore();
    await tick();
    if (
      filter === needle &&
      (document.activeElement === button ||
        document.activeElement === document.body)
    )
      document
        .getElementById(uid)
        ?.querySelectorAll<HTMLLIElement>(":scope > ul > li")
        [firstNew]?.focus();
  }
  async function remove({ id, index }: { id: string; index: number }) {
    if (!amendment?.onremove?.(id)) return;
    await tick();
    const next = document.getElementById(
      `${uid}-read-${Math.min(index, visible.length - 1)}`,
    );
    if (next) next.focus({ preventScroll: true });
    else amendment.focusChooser();
  }
</script>

<div
  role="group"
  aria-label={source.title || m.linked_picker_title()}
  class="grid min-w-0 gap-3"
  id={uid}
  tabindex="-1"
>
  {#if showSearch}<SearchField
      label={m.linked_picker_search()}
      bind:value={query}
    />{/if}
  {#key needle}
    <!-- A remote page is already bounded; don't add a second local pager. -->
    <LinkedContributionRows
      rows={visible}
      keepVisible={pager ? () => true : undefined}
      class="grid gap-2"
      horizontalWhenWide={amendment !== undefined}
      rowClass={`rounded-xl border border-sky-lighter bg-sky-white wrap-anywhere ${amendment ? "p-4" : "px-4 py-2"}`}
    >
      {#snippet children(row: LinkedContribution, index: number)}
        {@const id = row.id}
        {@const title = rowTitle(row)}
        {#if amendment}
          <Button
            variant="unstyled"
            id={`${uid}-read-${index}`}
            aria-haspopup="dialog"
            class="
              grid min-h-11 min-w-0 flex-1 cursor-pointer justify-items-start
              gap-1 rounded-sm text-start
              focus-visible:outline-2 focus-visible:outline-primary-base
            "
            onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
              read({ id, trigger: event.currentTarget });
            }}
          >
            <span class="sr-only">{m.gathering_analysis_read()}: </span>
            <bdi class="line-clamp-2 max-w-full leading-6 wrap-anywhere"
              >{title}</bdi
            >
            <span
              class="
                inline-flex max-w-full items-center gap-1.5 rounded-md border
                border-sky-lighter px-2 py-0.5 text-xs text-ink-light
              "
            >
              <span
                class="icon-[lucide--link-2] size-3.5 shrink-0"
                aria-hidden="true"
              ></span>
              <span class="sr-only">{m.linked_picker_title()}: </span>
              <bdi class="min-w-0 truncate"
                >{source.title || m.project_workspace_activity_untitled()}</bdi
              >
            </span>
          </Button>
          {#if amendment.onremove}
            <Button
              variant="quiet"
              size="icon"
              class="size-11 justify-self-end text-sky-dark"
              disabled={amendment.disabled}
              aria-label={m.selector_remove_selection({ name: title })}
              onclick={() => remove({ id, index })}
              ><span class="icon-[lucide--trash-2] size-4" aria-hidden="true"
              ></span></Button
            >
          {/if}
        {:else}
          <div class="flex flex-wrap items-center justify-between gap-x-3">
            <div
              class="min-w-0 grow basis-48 whitespace-pre-wrap"
              id={`${uid}-title-${index}`}
            >
              {#if ontoggle}
                <CheckboxField
                  label={title}
                  labelDir="auto"
                  checked={selectedIds?.has(id) ?? false}
                  onCheckedChange={() => {
                    ontoggle(id);
                  }}
                />
              {:else}
                <p dir="auto" class="font-medium">{title}</p>
              {/if}
            </div>
            {#if gathering}
              <Button
                size="control"
                variant="quiet"
                class="max-w-full wrap-anywhere whitespace-normal"
                aria-haspopup="dialog"
                aria-describedby={`${uid}-title-${index}`}
                onclick={(
                  event: MouseEvent & { currentTarget: HTMLElement },
                ) => {
                  read({ id, trigger: event.currentTarget });
                }}>{m.gathering_analysis_read()}</Button
              >
            {/if}
          </div>
        {/if}
      {/snippet}
    </LinkedContributionRows>
  {/key}
  {#if !visible.length}<p role="status"
      >{contributions.length
        ? m.selector_no_results()
        : m.linked_picker_empty()}</p
    >{/if}
  {#if pager}
    <InfiniteScroll
      more={pager.more}
      busy={pager.loading}
      loadingMore={pager.loadingMore}
      failed={pager.failed}
      auto={autoLoad && !needle}
      loadMore={pager.loadMore}
      onmanual={loadManually}
    />
  {/if}
</div>
{#if gathering}
  <GatheringResponseReader
    rows={visible}
    bind:readingId
    description={source.title}
    focusTarget={() =>
      opener?.isConnected ? opener : document.getElementById(uid)}
  >
    {#snippet children(row: LinkedContribution)}
      {@const fields = responseFields(row)}
      {#if !fields.length && prioritizationItemText(row.content)}
        <PrioritizationItemContent content={row.content} />
      {:else}
        <GatheringAnswerList {fields} />
      {/if}
    {/snippet}
  </GatheringResponseReader>
{/if}
