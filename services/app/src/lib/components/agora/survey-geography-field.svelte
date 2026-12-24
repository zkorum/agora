<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import { surveyGeographyAnswerOptions } from "#lib/api/survey-geography.js";
  import * as m from "#lib/paraglide/messages.js";
  import Combobox from "$ui/shared/combobox.svelte";

  import type { SurveyGeography } from "../../../../../shared/src/surveyGeography.js";

  interface Option {
    value: string;
    label: string;
  }
  let {
    answers,
    label,
    value,
    selected,
    savedLabel,
    outside,
    countries,
    pending = false,
    dir,
    disabled,
    inputProps,
    onselect,
  }: {
    answers: SurveyGeography;
    label: string;
    value: string | undefined;
    selected?: string;
    savedLabel?: string;
    outside: Option | undefined;
    countries?: Option[];
    pending?: boolean;
    dir: "ltr" | "rtl";
    disabled: boolean;
    inputProps: { "aria-describedby": string; "aria-required": boolean };
    onselect: (option: Option | undefined) => void;
  } = $props();

  let search = $state("");
  let term = $state("");
  let chosenCountry = $state.raw<Option>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const remote = $derived(!countries || !!term);
  const query = createInfiniteQuery(() => ({
    ...surveyGeographyAnswerOptions({
      answers,
      search: term,
      selected: term ? undefined : selected,
    }),
    enabled: remote,
  }));
  const failed = $derived(remote && search === term && showReadRetry(query));
  const loading = $derived(
    !countries && (search !== term || (query.isPending && !failed)),
  );
  const busy = $derived(search !== term || query.isFetching);
  function load() {
    if (busy || disabled) return;
    if (query.hasNextPage && (!failed || query.isFetchNextPageError))
      void query.fetchNextPage({ cancelRefetch: false });
    else if (failed) void query.refetch({ cancelRefetch: false });
  }
  const items = $derived.by(() => {
    const seen = new SvelteSet<string>();
    const results = [];
    for (const page of remote && search === term
      ? (query.data?.pages ?? [])
      : []) {
      for (const { code, name } of page.areas) {
        const id = `geo:${code}`;
        if (seen.has(id)) continue;
        seen.add(id);
        results.push({
          value: id,
          label: name,
          searchText: term,
        });
      }
    }
    for (const option of countries ?? []) {
      if (!seen.has(option.value)) results.push(option);
      seen.add(option.value);
    }
    if (value && !seen.has(value)) {
      if (chosenCountry?.value === value) results.push(chosenCountry);
      else if (selected && savedLabel)
        results.push({ value, label: savedLabel });
    }
    if (outside) results.push(outside);
    return results;
  });

  function changeSearch(text: string) {
    clearTimeout(timer);
    search = text.trim();
    if (!search) term = "";
    else
      timer = setTimeout(() => {
        term = search;
      }, 250);
  }
  onDestroy(() => {
    clearTimeout(timer);
  });

  function choose(next: string | undefined) {
    const chosen = items.find((item) => item.value === next);
    if (countries)
      chosenCountry =
        chosen && chosen.value !== outside?.value
          ? { value: chosen.value, label: chosen.label }
          : undefined;
    changeSearch("");
    onselect(chosen);
  }
</script>

<Combobox
  type="single"
  {label}
  {dir}
  {disabled}
  {items}
  {value}
  pinLast={!!outside}
  clearable={!inputProps["aria-required"]}
  placeholder={loading || pending
    ? m.survey_geo_loading()
    : m.survey_geo_search()}
  noResultsLabel={m.survey_geo_search_empty()}
  loadingLabel={m.survey_geo_loading()}
  triggerProps={{ "aria-label": m.survey_geo_search() }}
  inputProps={{
    ...inputProps,
    maxlength: 80,
    "aria-busy": loading || busy || pending,
    oninput: (event: Event) => {
      if (event.currentTarget instanceof HTMLInputElement)
        changeSearch(event.currentTarget.value);
    },
  }}
  status={loading ? { kind: "loading" } : undefined}
  paging={failed || (remote && query.hasNextPage) || (countries && busy)
    ? {
        busy,
        error: failed ? m.survey_geo_unavailable() : undefined,
        load,
      }
    : undefined}
  onValueChange={choose}
  onOpenChange={(open) => {
    if (!open) changeSearch("");
  }}
/>
