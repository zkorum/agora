<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    type RankingSource,
    type RankingSourceChoice,
    rankingSourceKey,
  } from "$logic/agora/plural-voting.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import ConversationBadge from "$ui/agora/conversation-badge.svelte";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import { createSelectionSearch } from "$ui/shared/selection.js";

  import type {
    ProjectSurvey,
    ProjectSurveyQuestion,
  } from "../../../../../shared/src/projectSurvey.js";

  let {
    id,
    scope,
    survey,
    empty,
    choices,
    selectedKeys,
    unavailable,
    linkedSourceId,
    conflict,
    disabled,
    onchange,
    onbulk,
  }: {
    id: string;
    scope: RankingSource["kind"];
    survey: ProjectSurvey | undefined;
    empty: string;
    choices: readonly RankingSourceChoice[];
    selectedKeys: ReadonlySet<string>;
    unavailable: readonly RankingSource[];
    linkedSourceId: string | undefined;
    conflict: string | undefined;
    disabled: boolean;
    onchange: (change: { source: RankingSource; checked: boolean }) => void;
    onbulk: (change: {
      kind: Exclude<RankingSource["kind"], "mapping">;
      checked: boolean;
    }) => void;
  } = $props();
  interface Item {
    value: string;
    label: string;
    searchText?: string;
    source: RankingSource | undefined;
    question?: ProjectSurveyQuestion;
    linked?: boolean;
    skipped?: boolean;
  }
  let query = $state("");
  let onlySelected = $state(false);
  let expanded = $state<string>();
  const batchSize = 100;
  let limit = $state(batchSize);
  const rows = $derived.by(() => {
    const items: Item[] = [];
    if (scope === "mapping") {
      for (const { source, title, noMappingGroups } of choices) {
        if (source.kind === "mapping")
          items.push({
            source,
            value: rankingSourceKey(source),
            label: title ?? m.plural_source_unavailable(),
            skipped: noMappingGroups,
            linked: source.conversationId === linkedSourceId,
          });
      }
      const byTitle = new Intl.Collator(getLocale(), {
        sensitivity: "base",
        numeric: true,
      });
      items.sort(
        (a, b) =>
          Number(Boolean(b.linked)) - Number(Boolean(a.linked)) ||
          byTitle.compare(a.label, b.label) ||
          (a.value < b.value ? -1 : a.value > b.value ? 1 : 0),
      );
    } else {
      const byQuestion = new Map(
        choices.flatMap(({ source }) =>
          source.kind === scope ? [[source.questionId, source] as const] : [],
        ),
      );
      for (const question of survey?.questions ?? []) {
        items.push({
          value: `question:${question.id}`,
          label: question.prompt,
          searchText: question.options.map((o) => o.label).join(" "),
          question,
          source: byQuestion.get(question.id),
        });
      }
    }
    for (const source of unavailable) {
      if (source.kind === scope)
        items.push({
          value: rankingSourceKey(source),
          label: m.plural_source_unavailable(),
          source,
          skipped: true,
        });
    }
    return items;
  });
  const search = $derived(createSelectionSearch(rows));
  // An older pin for the same question does not select its current version.
  const canSelectMore = $derived(
    choices.some(({ source }) => !selectedKeys.has(rankingSourceKey(source))),
  );
  function isSelected(item: Item) {
    return (
      item.source !== undefined &&
      selectedKeys.has(rankingSourceKey(item.source))
    );
  }
  const matches = $derived(query.trim() ? search(query) : rows);
  const filtered = $derived(
    onlySelected ? matches.filter(isSelected) : matches,
  );
  const visible = $derived(filtered.slice(0, limit));
  function setQuery(next: string) {
    query = next;
    limit = batchSize;
  }
  async function showMore() {
    const next = filtered.at(limit);
    limit += batchSize;
    await tick();
    if (next)
      document
        .getElementById(`${id}-row-${next.value}`)
        ?.querySelector<HTMLElement>("button:enabled")
        ?.focus();
  }
  function focusResults(event: KeyboardEvent) {
    if (
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      (event.key !== "ArrowDown" && event.key !== "Enter")
    )
      return;
    event.preventDefault();
    document
      .getElementById(`${id}-results`)
      ?.querySelector<HTMLElement>("button:enabled")
      ?.focus();
  }
  async function toggleItem({
    item,
    checked,
  }: {
    item: Item;
    checked: boolean;
  }) {
    if (!item.source) return;
    const row = document.getElementById(`${id}-row-${item.value}`);
    const losingFocus =
      onlySelected && !checked && row?.contains(document.activeElement);
    onchange({ source: item.source, checked });
    if (losingFocus) {
      await tick();
      document.getElementById(`${id}-search`)?.focus();
    }
  }
</script>

{#snippet mappingIcon()}<ConversationBadge
    kind="polis"
    variant="icon"
  />{/snippet}

<div class="grid min-w-0 gap-3 p-1">
  <div
    class="
      sticky top-0 z-10 grid gap-2 border-b border-sky-lighter bg-sky-white pb-2
      [@media(max-height:40rem)]:static
    "
  >
    <div class="flex items-center gap-2 [--search-field-width:100%]">
      <div class="min-w-0 flex-1"
        ><SearchField
          id={`${id}-search`}
          label={scope === "mapping"
            ? m.plural_find_mappings()
            : m.plural_find_questions()}
          aria-controls={`${id}-results`}
          bind:value={() => query, setQuery}
          onkeydown={focusResults}
        /></div
      >
      {#if query}<Button
          size="icon"
          variant="quiet"
          aria-label={m.plural_clear_search()}
          onclick={() => {
            setQuery("");
            document.getElementById(`${id}-search`)?.focus();
          }}><Icon name="close" /></Button
        >{/if}
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <CheckboxField
        label={m.plural_selected_only()}
        bind:checked={
          () => onlySelected,
          (next: boolean) => {
            onlySelected = next;
            limit = batchSize;
          }
        }
      />
      <p role="status" class="flex items-center gap-1 text-sm text-ink-light">
        {#if scope === "mapping" && selectedKeys.size}{@render mappingIcon()}{/if}
        {m.selector_selected_count({
          count: formatExactAmount(selectedKeys.size),
        })}
      </p>
    </div>
    {#if scope !== "mapping" && rows.length}
      <div class="flex flex-wrap gap-x-2">
        <Button
          size="sm"
          variant="ghost"
          class="min-h-9 max-w-full whitespace-normal"
          disabled={disabled || !canSelectMore}
          onclick={() => {
            onbulk({ kind: scope, checked: true });
          }}>{m.plural_select_whole_survey()}</Button
        >
        <Button
          size="sm"
          variant="ghost"
          class="min-h-9 max-w-full whitespace-normal"
          disabled={disabled || !selectedKeys.size}
          onclick={() => {
            onbulk({ kind: scope, checked: false });
          }}>{m.plural_clear_whole_survey()}</Button
        >
      </div>
    {/if}
    {#if conflict}<p role="status" class="text-sm text-red-darkest"
        >{m.plural_source_conflict({ name: conflict })}</p
      >{/if}
  </div>
  {#if !choices.length && rows.length}
    <p class="text-sm text-ink-light">{empty}</p>
  {/if}
  {#if scope === "mapping" && rows.length}
    <p class="text-sm text-ink-light">{m.plural_mapping_needs_groups()}</p>
  {/if}
  <ul id={`${id}-results`} class="grid min-w-0 gap-2">
    {#each visible as item (item.value)}
      {@const descriptions = [
        (item.question ?? item.linked) && `${id}-detail-${item.value}`,
        item.skipped && `${id}-skip-${item.value}`,
      ].filter(Boolean)}
      <li
        id={`${id}-row-${item.value}`}
        class="
          min-w-0 rounded-lg border border-sky-lighter px-3 py-1 wrap-anywhere
        "
      >
        <CheckboxField
          label={item.label}
          labelDir="auto"
          leading={scope === "mapping" ? mappingIcon : undefined}
          aria-describedby={descriptions.length
            ? descriptions.join(" ")
            : undefined}
          disabled={disabled || !item.source}
          bind:checked={
            () => isSelected(item),
            (checked: boolean) => {
              void toggleItem({ item, checked });
            }
          }
        />
        {#if item.skipped}
          <p
            id={`${id}-skip-${item.value}`}
            class="ms-7 mb-2 text-xs text-ink-light"
          >
            {m.plural_source_skipped()}
          </p>
        {/if}
        {#if item.linked}
          <span
            id={`${id}-detail-${item.value}`}
            class="
              ms-7 mb-2 inline-flex rounded-md bg-primary-lightest px-2 py-1
              text-xs font-medium text-primary-dark
            ">{m.plural_linked_mapping()}</span
          >
        {:else if item.question}
          <div
            class="
              ms-7 flex flex-wrap items-center justify-between gap-x-3 gap-y-1
              pb-1
            "
          >
            <span
              id={`${id}-detail-${item.value}`}
              class="text-xs text-ink-light"
              >{item.question.multiple
                ? `${m.project_survey_multiple()} · ${m.plural_single_only()}`
                : m.project_survey_single()}</span
            >
            <Button
              size="sm"
              variant="ghost"
              class="min-h-9 max-w-full whitespace-normal"
              aria-expanded={expanded === item.value}
              aria-controls={expanded === item.value
                ? `${id}-options-${item.value}`
                : undefined}
              aria-label={`${m.project_survey_answer_options()}: ${item.label}`}
              onclick={() => {
                expanded = expanded === item.value ? undefined : item.value;
              }}
            >
              {m.project_survey_answer_options()} ({formatExactAmount(
                item.question.options.length,
              )})
              <span
                aria-hidden="true"
                class={expanded === item.value
                  ? "icon-[lucide--chevron-up] size-4"
                  : "icon-[lucide--chevron-down] size-4"}
              ></span>
            </Button>
          </div>
          {#if expanded === item.value}
            <ul
              id={`${id}-options-${item.value}`}
              class="
                ms-7 mb-2 grid list-disc gap-1 border-s-2 border-sky-lighter
                py-2 ps-6 text-sm text-ink-base
              "
            >
              {#each item.question.options as option (option.id)}<li dir="auto"
                  >{option.label}</li
                >{/each}
            </ul>
          {/if}
        {/if}
      </li>
    {:else}
      <li role="status" class="py-3 text-ink-light"
        >{rows.length ? m.selector_no_results() : empty}</li
      >
    {/each}
  </ul>
  {#if visible.length < filtered.length}
    <Button
      size="control"
      variant="neutral"
      onclick={() => {
        void showMore();
      }}>{m.selector_load_more()}</Button
    >
  {/if}
</div>
