<script lang="ts">
  import { tick } from "svelte";

  import type { QvPluralConfiguration } from "#lib/api/qv-plural-management.js";
  import * as m from "#lib/paraglide/messages.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import { collectionFilter } from "$ui/shared/collection-filter.js";
  import CollectionFilters from "$ui/shared/collection-filters.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import { createSelectionSearch } from "$ui/shared/selection.js";

  import {
    type QvPluralSource,
    qvPluralSourceKey,
    qvPluralSourceLabels,
    rankingSourceLimit,
  } from "./qv-plural-draft.js";
  import QvPluralQuestion from "./qv-plural-question.svelte";

  let {
    sources,
    selected,
    disabled,
    onchange,
  }: {
    sources: ReadonlyMap<
      string,
      QvPluralConfiguration["availableSources"][number]
    >;
    selected: readonly QvPluralSource[];
    disabled: boolean;
    onchange: (sources: QvPluralSource[]) => void;
  } = $props();

  const uid = $props.id();
  const pageSize = 50;
  let query = $state("");
  let onlySelected = $state(false);
  let filter = $state<QvPluralSource["kind"] | "all">("all");
  let searchField = $state.raw<HTMLInputElement | null>(null);
  const labels = $derived(qvPluralSourceLabels());
  const keys = $derived(new Set(selected.map(qvPluralSourceKey)));
  const rows = $derived([
    ...Array.from(sources, ([value, { label, source, question }]) => ({
      value,
      label,
      source,
      searchText: question?.options?.join(" "),
      description: labels[source.kind],
      available: true,
    })),
    // Keep stale choices removable without retaining a withdrawn label.
    ...selected.flatMap((source) => {
      const value = qvPluralSourceKey(source);
      return sources.has(value)
        ? []
        : [
            {
              value,
              label: m.plural_source_unavailable(),
              source,
              description: labels[source.kind],
              available: false,
            },
          ];
    }),
  ]);
  const kinds = $derived([...new Set(rows.map(({ source }) => source.kind))]);
  const scope = $derived(
    kinds.length > 1 && filter !== "all" && kinds.includes(filter)
      ? filter
      : "all",
  );
  const search = $derived(createSelectionSearch(rows));
  const matches = $derived(
    search(query).filter(
      ({ source, value }) =>
        (scope === "all" || source.kind === scope) &&
        (!onlySelected || keys.has(value)),
    ),
  );
  let limit = $state(pageSize);
  const visible = $derived(matches.slice(0, limit));

  function focusFirstMatch(event: KeyboardEvent) {
    if (
      event.isComposing ||
      event.key !== "ArrowDown" ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const first = document
      .getElementById(uid)
      ?.querySelector<HTMLElement>('li button[role="checkbox"]:enabled');
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }

  async function toggle({
    source,
    checked,
  }: {
    source: QvPluralSource;
    checked: boolean;
  }) {
    if (disabled) return;
    const key = qvPluralSourceKey(source);
    if (checked) {
      if (keys.size < rankingSourceLimit && sources.has(key) && !keys.has(key))
        onchange([...selected, source]);
    } else {
      onchange(selected.filter((item) => qvPluralSourceKey(item) !== key));
      if (onlySelected || !sources.has(key)) {
        await tick();
        searchField?.focus();
      }
    }
  }

  async function showMore() {
    const next = matches.at(limit);
    limit += pageSize;
    await tick();
    if (next) document.getElementById(`${uid}-${next.value}`)?.focus();
  }
</script>

<fieldset
  id={uid}
  class="grid min-w-0 gap-2 wrap-anywhere [--search-field-width:100%]"
>
  <legend class="mb-1 font-semibold">{m.plural_sources()}</legend>
  <p class="text-sm text-ink-light"
    >{m.plural_source_minimum()}
    {m.plural_source_limit({ limit: formatExactAmount(rankingSourceLimit) })}</p
  >
  <SearchField
    label={`${m.explore_search()}: ${m.plural_sources()}`}
    onkeydown={focusFirstMatch}
    bind:ref={searchField}
    bind:value={
      () => query,
      (value: string) => {
        query = value;
        limit = pageSize;
      }
    }
  />
  <div class="flex flex-wrap items-center justify-between gap-2">
    {#if kinds.length > 1}
      <CollectionFilters
        filters={[
          collectionFilter({
            label: m.plural_sources(),
            value: scope,
            items: [
              { value: "all", label: m.resources_filter_all() },
              ...kinds.map((kind) => ({ value: kind, label: labels[kind] })),
            ],
            onchange: (next) => {
              filter = next;
              limit = pageSize;
            },
          }),
        ]}
      />
    {/if}
    <CheckboxField
      label={m.plural_selected_only()}
      bind:checked={
        () => onlySelected,
        (next: boolean) => {
          onlySelected = next;
          limit = pageSize;
        }
      }
    />
    <p role="status" class="text-sm text-ink-light">
      {m.selector_selected_count({ count: formatExactAmount(keys.size) })}
    </p>
  </div>
  {#each kinds as kind (kind)}
    {@const group = visible.filter(({ source }) => source.kind === kind)}
    {#if group.length}
      <section class="grid min-w-0 gap-1" aria-labelledby={`${uid}-${kind}`}>
        <h3 id={`${uid}-${kind}`} class="font-semibold">{labels[kind]}</h3>
        {#if kind !== "mapping"}
          <!-- Whole-survey actions deliberately ignore search, pagination and selected-only. -->
          {@const missing = rows.filter(
            (row) =>
              row.available && row.source.kind === kind && !keys.has(row.value),
          )}
          <div class="flex flex-wrap gap-1">
            <Button
              size="sm"
              variant="ghost"
              class="min-h-10 max-w-full whitespace-normal"
              disabled={disabled ||
                !missing.length ||
                selected.length + missing.length > rankingSourceLimit}
              aria-describedby={`${uid}-${kind}`}
              onclick={() => {
                onchange([...selected, ...missing.map(({ source }) => source)]);
              }}>{m.plural_select_whole_survey()}</Button
            >
            <Button
              size="sm"
              variant="ghost"
              class="min-h-10 max-w-full whitespace-normal"
              disabled={disabled ||
                !selected.some((source) => source.kind === kind)}
              aria-describedby={`${uid}-${kind}`}
              onclick={async () => {
                onchange(selected.filter((source) => source.kind !== kind));
                if (onlySelected) {
                  await tick();
                  searchField?.focus();
                }
              }}>{m.plural_clear_whole_survey()}</Button
            >
          </div>
        {/if}
        <ul class="divide-y divide-sky-lighter">
          {#each group as row (row.value)}
            {@const question = sources.get(row.value)?.question}
            <li id={`${uid}-${row.value}`} tabindex="-1">
              <CheckboxField
                label={row.label}
                labelDir="auto"
                aria-describedby={`${uid}-${kind}`}
                disabled={disabled ||
                  (!keys.has(row.value) && keys.size >= rankingSourceLimit)}
                bind:checked={
                  () => keys.has(row.value),
                  (checked: boolean) =>
                    void toggle({ source: row.source, checked })
                }
              />
              {#if question}<div class="ps-7 pb-2"
                  ><QvPluralQuestion {question} compact /></div
                >{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/each}
  {#if !matches.length}
    <p role="status">{m.selector_no_results()}</p>
  {:else if matches.length > limit}
    <Button size="control" variant="neutral" onclick={showMore}
      >{m.selector_load_more()}</Button
    >
  {/if}
</fieldset>
