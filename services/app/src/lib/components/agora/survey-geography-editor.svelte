<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { SvelteMap } from "svelte/reactivity";

  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import { surveyGeographyOptions } from "#lib/api/survey-geography.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    geographicAreaLevelLabel,
    geographicPresetLabel,
  } from "$logic/agora/geographic-level.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import SurveyGeographyAttribution from "$ui/agora/survey-geography-attribution.svelte";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Combobox from "$ui/shared/combobox.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Select from "$ui/shared/select.svelte";

  import { MAX_LENGTH_SURVEY_OPTION } from "../../../../../shared/src/shared.js";
  import {
    type GeographicArea,
    geographicCoverage,
    type GeographicLevel,
    type SurveyGeography,
  } from "../../../../../shared/src/surveyGeography.js";
  import SurveyGeographyReview from "./survey-geography-review.svelte";

  let {
    dir,
    disabled,
    invalid,
    geography,
    onapply,
  }: {
    geography: SurveyGeography;
    dir: "ltr" | "rtl";
    disabled: boolean;
    invalid: boolean;
    onapply: (next: SurveyGeography) => void;
  } = $props();

  let open = $state(false);
  let coverage = $state.raw<string[]>([]);
  let selected = $state.raw<GeographicArea[]>([]);
  let level = $state<GeographicLevel>();
  let overrides = $state.raw<SurveyGeography["overrides"]>();
  let outside = $state(false);
  let search = $state("");

  function configure() {
    coverage = [...geography.coverage];
    selected = [];
    level = geography.edition ? geography.level : undefined;
    overrides = geography.overrides;
    outside = geography.outside;
    search = "";
    open = true;
  }

  const query = createQuery(() => ({
    ...surveyGeographyOptions({
      coverage,
      edition: geography.edition || undefined,
      level,
      overrides,
    }),
    enabled: open,
    placeholderData: (previous) =>
      previous?.coverage.length === coverage.length &&
      previous.coverage.every((area, index) => area.code === coverage[index])
        ? previous
        : undefined,
  }));
  const data = $derived(query.data);
  let page: {
    search: string;
    edition: string | undefined;
    offset?: number;
    previous: GeographicArea[];
  } = $derived({
    search: open ? search.trim() : "",
    edition: geography.edition || undefined,
    previous: [],
  });
  const lookup = createQuery(() => ({
    ...surveyGeographyOptions({
      coverage: [],
      edition: page.edition,
      search: page.search,
      offset: page.offset,
    }),
    enabled: open,
  }));
  const retrySearch = $derived(
    (!!page.search || page.offset !== undefined) && showReadRetry(lookup),
  );
  const matches = $derived.by(() => {
    const results = new SvelteMap<string, GeographicArea>();
    for (const area of page.previous) results.set(area.code, area);
    for (const area of lookup.data?.areas ?? []) results.set(area.code, area);
    return results;
  });
  function loadCoverage() {
    if (!open || disabled || lookup.isFetching) return;
    if (retrySearch) {
      void lookup.refetch({ cancelRefetch: false });
    } else if (lookup.data?.nextOffset !== undefined) {
      page = {
        search: page.search,
        edition: lookup.data.edition,
        offset: lookup.data.nextOffset,
        previous: [...matches.values()],
      };
    }
  }
  const roots = $derived(data?.coverage ?? selected);
  const areas = $derived([
    ...roots,
    ...[...matches.values()].filter((area) => !coverage.includes(area.code)),
  ]);
  const items = $derived(
    areas.map(({ code, name, ancestors }) => ({
      value: code,
      label: name,
      searchText: matches.has(code) ? search : undefined,
      disabled:
        !coverage.includes(code) &&
        (coverage.length >= 250 ||
          ancestors.some((parent) => coverage.includes(parent)) ||
          roots.some((root) => root.ancestors.includes(code))),
    })),
  );
  const singleArea = $derived(
    roots.length === 1 && roots[0].level !== "region" ? roots[0] : undefined,
  );
  const preset = $derived(
    query.isPlaceholderData
      ? level
      : (data?.configuration?.level ?? data?.defaultLevel),
  );
  const custom = $derived(
    !!(query.isPlaceholderData ? overrides : data?.configuration?.overrides)
      ?.length,
  );
  const levelItems = $derived(
    (data?.levels ?? []).map((value) => ({
      value,
      label: singleArea
        ? geographicAreaLevelLabel({ area: singleArea, level: value })
        : geographicPresetLabel(value),
    })),
  );
  const adapted = $derived(data?.mappings.some((item) => item.adapted));
  const summary = $derived.by(() => {
    const groups = new SvelteMap<string, number>();
    for (const { area, level } of data?.mappings ?? []) {
      const label = geographicAreaLevelLabel({ area, level });
      groups.set(label, (groups.get(label) ?? 0) + 1);
    }
    return [...groups];
  });

  function chooseLevel(value: GeographicLevel | "custom" | undefined) {
    if (!value || value === "custom") return;
    level = value;
    overrides = undefined;
  }

  function chooseCoverage(codes: string[]) {
    const next = [...codes].sort();
    if (!geographicCoverage.safeParse(next).success) return;
    selected = areas.filter((area) => next.includes(area.code));
    if (data?.configuration && !query.isPlaceholderData) {
      if (level) level = data.configuration.level;
      overrides = data.configuration.overrides;
    }
    coverage = next;
    if (!coverage.length) outside = false;
    search = "";
  }

  const outsideLabel = $derived.by(() => {
    if (
      geography.outsideLabel &&
      geography.coverage.length === coverage.length &&
      coverage.every((code, index) => code === geography.coverage[index])
    )
      return geography.outsideLabel;
    const area = new Intl.ListFormat(getLocale()).format(
      roots.map((root) => root.name),
    );
    const label = m.survey_geo_outside({ area });
    if (label.length <= MAX_LENGTH_SURVEY_OPTION) return label;
    return (
      label
        .slice(0, MAX_LENGTH_SURVEY_OPTION - 1)
        .replace(/[\uD800-\uDBFF]$/, "") + "…"
    );
  });
  const canApply = $derived(
    !disabled && !!data?.configuration && !query.isPlaceholderData,
  );

  function apply() {
    if (!canApply || !data?.configuration) return;
    onapply({
      ...data.configuration,
      outside,
      outsideLabel: outside ? outsideLabel : undefined,
    });
    open = false;
  }
</script>

<Button
  variant="neutral"
  size="control"
  class="justify-self-start whitespace-normal"
  aria-haspopup="dialog"
  aria-invalid={invalid || undefined}
  {disabled}
  onclick={configure}
>
  {m.project_summary_edit({ field: m.survey_geography() })}
</Button>
{#if geography.edition}
  <p class="text-sm text-ink-base">
    {#if !geography.coverage.length}{m.survey_geo_world()} ·
    {/if}
    {geography.overrides?.length
      ? m.survey_geo_custom()
      : geographicPresetLabel(geography.level)}
  </p>
{/if}
{#if invalid}
  <p role="alert" class="text-sm text-red-darkest"
    >{m.survey_geo_unavailable()}</p
  >
{/if}

<Dialog internal {dir} title={m.survey_geography()} bind:open>
  <div class="grid min-w-0 gap-4">
    <Combobox
      type="multiple"
      {dir}
      {items}
      disabled={disabled || roots.length !== coverage.length}
      label={m.survey_geo_scope()}
      placeholder={m.survey_geo_world()}
      noResultsLabel={m.survey_geo_search_empty()}
      loadingLabel={m.survey_geo_loading()}
      triggerProps={{ "aria-label": m.survey_geo_search() }}
      value={coverage}
      onValueChange={chooseCoverage}
      onOpenChange={(visible) => {
        if (!visible) search = "";
      }}
      inputProps={{
        maxlength: 80,
        oninput: (event: Event) => {
          if (event.currentTarget instanceof HTMLInputElement)
            search = event.currentTarget.value;
        },
      }}
      status={lookup.isPending && !page.previous.length && !retrySearch
        ? { kind: "loading" }
        : undefined}
      paging={retrySearch ||
      lookup.data?.nextOffset !== undefined ||
      (page.previous.length && lookup.isPending)
        ? {
            busy: lookup.isFetching,
            error: retrySearch ? m.survey_geo_unavailable() : undefined,
            load: loadCoverage,
          }
        : undefined}
    />
    {#if showReadRetry(lookup) && !retrySearch}
      <ReadRetry
        message={m.survey_geo_unavailable()}
        loading={lookup.isFetching}
        retry={() => {
          void lookup.refetch();
        }}
      />
    {/if}
    {#if showReadRetry(query)}
      <ReadRetry
        message={m.survey_geo_unavailable()}
        loading={query.isFetching}
        retry={() => {
          void query.refetch();
        }}
      />
    {:else if !data}
      <p role="status">{m.selector_loading()}</p>
    {/if}
    {#if data}
      <Select
        type="single"
        variant="field"
        {dir}
        {disabled}
        label={m.survey_geo_level()}
        placeholder={m.survey_geo_level()}
        items={custom
          ? [
              ...levelItems,
              { value: "custom" as const, label: m.survey_geo_custom() },
            ]
          : levelItems}
        value={custom ? "custom" : preset}
        onValueChange={chooseLevel}
      />
      {#if query.isPlaceholderData}
        <p role="status">{m.selector_loading()}</p>
      {:else if !data.configuration}
        <p role="status">{m.survey_geo_narrow()}</p>
      {/if}
      {#if !singleArea && data.configuration && data.mappings.length}
        <div class="grid min-w-0 gap-3 rounded-xl bg-sky-lightest p-4">
          {#if adapted}
            <p class="text-sm text-ink-base">{m.survey_geo_adapt()}</p>
          {/if}
          <dl class="grid gap-1 text-sm">
            {#each summary as [label, count] (label)}
              <div class="flex justify-between gap-3">
                <dt>{label}</dt>
                <dd class="font-semibold tabular-nums"
                  >{formatExactAmount(count)}</dd
                >
              </div>
            {/each}
          </dl>
          <SurveyGeographyReview
            {dir}
            disabled={disabled || query.isPlaceholderData}
            mappings={data.mappings}
            overrides={data.configuration.overrides}
            onapply={(changes: SurveyGeography["overrides"]) => {
              level = preset;
              overrides = changes;
            }}
          />
        </div>
      {/if}
      {#if coverage.length}
        <CheckboxField
          {disabled}
          label={m.survey_geo_include({ option: outsideLabel })}
          bind:checked={outside}
        />
      {/if}
    {/if}
    <SurveyGeographyAttribution />
  </div>
  {#snippet footer()}
    <Button variant="neutral" size="control" onclick={() => (open = false)}>
      {m.project_create_cancel()}
    </Button>
    <Button variant="solid" size="control" disabled={!canApply} onclick={apply}>
      {m.project_survey_apply()}
    </Button>
  {/snippet}
</Dialog>
