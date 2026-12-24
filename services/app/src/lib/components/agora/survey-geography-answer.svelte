<script lang="ts">
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";

  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import {
    surveyGeographyAnswerOptions,
    surveyGeographyOptions,
  } from "#lib/api/survey-geography.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    geographicAnswerGroups,
    geographicCountryCode,
  } from "$logic/agora/geographic-answer.js";
  import {
    geographicAreaLevelLabel,
    geographicPresetLabel,
  } from "$logic/agora/geographic-level.js";
  import SurveyGeographyAttribution from "$ui/agora/survey-geography-attribution.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import {
    outsideGeographicId,
    type SurveyGeography,
  } from "../../../../../shared/src/surveyGeography.js";
  import SurveyGeographyField from "./survey-geography-field.svelte";

  let {
    geography,
    value,
    savedLabel,
    dir,
    disabled,
    inputProps,
    onselect,
  }: {
    geography: SurveyGeography;
    value: string | undefined;
    savedLabel: string | undefined;
    dir: "ltr" | "rtl";
    disabled: boolean;
    inputProps: {
      "aria-labelledby": string;
      "aria-describedby": string;
      "aria-required": boolean;
    };
    onselect: (option: { value: string; label: string } | undefined) => void;
  } = $props();

  const selected = $derived(
    value?.startsWith("geo:") && value !== outsideGeographicId
      ? value.slice(4)
      : undefined,
  );
  const fieldProps = $derived({
    "aria-describedby": `${inputProps["aria-labelledby"]} ${inputProps["aria-describedby"]}`,
    "aria-required": inputProps["aria-required"],
  });
  const resolved = $derived(geography.resolved ?? []);
  const subnational = $derived(
    resolved.some(({ level }) => level !== "country"),
  );
  const mapping = createQuery(() => ({
    ...surveyGeographyOptions({
      edition: geography.edition,
      coverage: geography.coverage,
      level: geography.level,
      overrides: geography.overrides,
    }),
    enabled: subnational,
  }));
  const groups = $derived(
    geographicAnswerGroups({
      geography,
      mappings: mapping.data?.mappings ?? [],
    }),
  );
  const split = $derived(subnational && groups.size > 1);
  const needCountries = $derived(
    split && [...groups.values()].some(({ area }) => area.level !== "country"),
  );
  const world = createQuery(() => ({
    ...surveyGeographyOptions({
      edition: geography.edition,
      coverage: [],
      level: "country",
    }),
    enabled: needCountries,
  }));
  const outside = $derived(
    geography.outside && geography.outsideLabel
      ? { value: outsideGeographicId, label: geography.outsideLabel }
      : undefined,
  );
  const countries = $derived.by(() => {
    const names = new Map(
      world.data?.mappings.map(({ area }) => [area.code, area.name]),
    );
    const options = [];
    for (const [code, { area }] of groups) {
      const label = area.level === "country" ? area.name : names.get(code);
      if (label) options.push({ value: `geo:${code}`, label });
    }
    const collator = new Intl.Collator(getLocale());
    options.sort((a, b) => collator.compare(a.label, b.label));
    return options;
  });
  const countryScope = $derived<SurveyGeography>({
    edition: geography.edition,
    coverage: [],
    level: "country",
    resolved: Array.from(groups.keys(), (code) => ({ code, level: "country" })),
    outside: false,
  });

  let local = $state<{ country: string; answer: string | undefined }>();
  const localCountry = $derived(
    local?.answer === value ? local?.country : undefined,
  );
  const directCountry = $derived(
    selected && groups.has(selected) ? selected : undefined,
  );
  const restoring = $derived(
    split && !!selected && !localCountry && !directCountry,
  );
  const saved = createInfiniteQuery(() => ({
    ...surveyGeographyAnswerOptions({
      answers: geography,
      search: "",
      selected,
    }),
    enabled: restoring,
  }));
  const restored = $derived(
    restoring
      ? saved.data?.pages[0]?.areas.find(({ code }) => code === selected)
      : undefined,
  );
  const country = $derived(
    localCountry ??
      directCountry ??
      (restored && geographicCountryCode(restored)),
  );
  const group = $derived(
    split ? groups.get(country ?? "") : [...groups.values()].at(0),
  );
  const assignments = $derived(group ? group.resolved : resolved);
  const level = $derived(assignments[0]?.level ?? geography.level);
  const label = $derived(
    group && assignments.every((entry) => entry.level === level)
      ? geographicAreaLevelLabel({ area: group.area, level })
      : geographicPresetLabel(group ? geography.level : level),
  );
  const showPlace = $derived(!split || (!!group && level !== "country"));
  const ready = $derived(
    !subnational || resolved.length === 1 || !!mapping.data,
  );
  const retry = $derived(
    subnational && showReadRetry(mapping)
      ? mapping
      : needCountries && showReadRetry(world)
        ? world
        : restoring && (showReadRetry(saved) || (saved.isSuccess && !restored))
          ? saved
          : undefined,
  );
  function choose(chosen: { value: string; label: string } | undefined) {
    if (split && country) local = { country, answer: chosen?.value };
    onselect(chosen);
  }

  function chooseCountry(option: { value: string; label: string } | undefined) {
    const code = option?.value.slice(4);
    const target = code ? groups.get(code) : undefined;
    if (code === country && target) return;
    const final =
      target?.resolved[0]?.level === "country" ||
      option?.value === outsideGeographicId;
    local = code && !final ? { country: code, answer: undefined } : undefined;
    if (value || final) onselect(final ? option : undefined);
  }
</script>

{#if split}
  <SurveyGeographyField
    answers={countryScope}
    label={m.survey_geo_country()}
    {dir}
    {disabled}
    {countries}
    value={value === outsideGeographicId
      ? value
      : country
        ? `geo:${country}`
        : undefined}
    {outside}
    pending={needCountries && world.isPending}
    inputProps={fieldProps}
    onselect={chooseCountry}
  />
{/if}
{#if !ready || (restoring && !restored)}
  {#if savedLabel}<p>{savedLabel}</p>{/if}
  {#if !retry}<p role="status">{m.survey_geo_loading()}</p>{/if}
{/if}
{#if retry}
  <ReadRetry
    message={m.survey_geo_unavailable()}
    loading={retry.isFetching}
    retry={() => void retry.refetch()}
  />
{/if}
{#if ready && showPlace}
  {#key split ? country : undefined}
    <SurveyGeographyField
      answers={split ? { ...geography, resolved: assignments } : geography}
      {label}
      {dir}
      {disabled}
      {value}
      {selected}
      savedLabel={restored?.name ?? savedLabel}
      outside={split ? undefined : outside}
      inputProps={fieldProps}
      onselect={choose}
    />
  {/key}
{/if}
<SurveyGeographyAttribution />
