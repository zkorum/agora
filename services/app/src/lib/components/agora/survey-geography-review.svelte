<script lang="ts">
  import { SvelteMap } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { geographicAreaLevelLabel } from "$logic/agora/geographic-level.js";
  import SurveyGeographyAttribution from "$ui/agora/survey-geography-attribution.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    type GeographicLevel,
    geographicSearchText,
    type GeographyResponse,
    type SurveyGeography,
  } from "../../../../../shared/src/surveyGeography.js";

  type Overrides = SurveyGeography["overrides"];
  let {
    dir,
    disabled,
    mappings,
    overrides,
    onapply,
  }: {
    dir: "ltr" | "rtl";
    disabled: boolean;
    mappings: GeographyResponse["mappings"];
    overrides: Overrides;
    onapply: (next: Overrides) => void;
  } = $props();

  let open = $state(false);
  let search = $state("");
  let changes = $state.raw<Partial<Record<string, GeographicLevel>>>({});
  const term = $derived(geographicSearchText(search));
  const visible = $derived(
    open
      ? mappings.filter(({ area }) =>
          geographicSearchText(`${area.name} ${area.code}`).includes(term),
        )
      : [],
  );

  function apply() {
    if (disabled) return;
    const next = new SvelteMap(
      overrides?.map(({ code, level }) => [code, level]),
    );
    for (const { area, level } of mappings) {
      const changed = changes[area.code];
      if (changed && changed !== level) next.set(area.code, changed);
    }
    open = false;
    onapply(
      next.size
        ? [...next].map(([code, level]) => ({ code, level }))
        : undefined,
    );
  }
</script>

<Button
  variant="neutral"
  size="control"
  class="justify-self-start whitespace-normal"
  {disabled}
  aria-haspopup="dialog"
  onclick={() => {
    changes = {};
    search = "";
    open = true;
  }}
>
  {m.survey_geo_review()}
</Button>

<Dialog internal {dir} title={m.survey_geo_review()} bind:open>
  <div class="grid min-w-0 gap-3 [--search-field-width:100%]">
    <SearchField label={m.survey_geo_search()} bind:value={search} />
    <SurveyGeographyAttribution />
    <div class="grid min-w-0 divide-y divide-sky-lighter">
      {#each visible as { area, levels, level, adapted } (area.code)}
        {@const current = changes[area.code] ?? level}
        <div class="grid min-w-0 gap-1 py-3">
          {#if levels.length < 2}
            <div class="flex flex-wrap justify-between gap-2 text-sm">
              <bdi class="font-medium">{area.name}</bdi>
              <span>{geographicAreaLevelLabel({ area, level })}</span>
            </div>
          {:else}
            <Select
              type="single"
              variant="field"
              {dir}
              label={area.name}
              placeholder={m.survey_geo_level()}
              items={levels.map((value) => ({
                value,
                label: geographicAreaLevelLabel({ area, level: value }),
              }))}
              value={current}
              {disabled}
              onValueChange={(value: GeographicLevel | undefined) => {
                if (value) changes = { ...changes, [area.code]: value };
              }}
            />
          {/if}
          {#if adapted && current === level}
            <p class="text-sm text-ink-light">{m.survey_geo_broader()}</p>
          {/if}
        </div>
      {:else}
        <p role="status">{m.survey_geo_search_empty()}</p>
      {/each}
    </div>
  </div>
  {#snippet footer()}
    <Button variant="neutral" size="control" onclick={() => (open = false)}>
      {m.project_create_cancel()}
    </Button>
    <Button variant="solid" size="control" {disabled} onclick={apply}>
      {m.authoring_done()}
    </Button>
  {/snippet}
</Dialog>
