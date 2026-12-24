<script lang="ts">
  import { onMount } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    getTextDirection,
    type Locale,
    locales,
  } from "#lib/paraglide/runtime.js";
  import {
    displayLanguageCode,
    displayLanguages,
    getDisplayLanguageItems,
  } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Popover from "$ui/shared/popover.svelte";
  import SearchableOptionList from "$ui/shared/searchable-option-list.svelte";
  import SelectionOption from "$ui/shared/selection-option.svelte";
  import type {
    LanguageSelectVariant,
    SelectItem,
  } from "$ui/shared/view-types.js";

  let {
    value,
    onchange,
    variant = "compact",
  }: {
    value: Locale;
    onchange?: (locale: Locale) => void;
    variant?: LanguageSelectVariant;
  } = $props();

  let mounted = $state(false);
  let open = $state(false);
  const dir = $derived(getTextDirection(value));
  const label = $derived(m.language_label());

  const nativeName = $derived(
    displayLanguages[displayLanguageCode(value)].label,
  );
  const abbreviation = $derived(
    value === "zh-hans"
      ? "中简"
      : value === "zh-hant"
        ? "中繁"
        : value.toUpperCase(),
  );
  const items = $derived(
    getDisplayLanguageItems({ displayLocale: value, codes: locales }),
  );

  onMount(() => {
    mounted = true;
  });
</script>

<div {dir} class="inline-flex min-w-0">
  <Popover
    {label}
    raised
    bind:open
    triggerProps={{
      disabled: !mounted || onchange === undefined,
      class: "min-w-0 pointer-coarse:min-h-11 [&&]:px-3",
    }}
    contentProps={{
      dir,
      class:
        "flex w-72 flex-col gap-1 overscroll-contain p-1.5 pt-3 [@media(max-height:360px)]:pt-1.5",
    }}
  >
    {#snippet trigger()}
      <span class="sr-only">{label}</span>
      {#if variant === "header"}
        <span
          class="
            icon-[lucide--languages] size-4 shrink-0 text-ink-light
            @max-xs:hidden
          "
          aria-hidden="true"
        ></span>
      {/if}
      <bdi
        lang={value}
        class={[
          "truncate",
          {
            "sr-only": variant === "compact",
            "@max-xs:sr-only": variant === "header",
          },
        ]}>{nativeName}</bdi
      >
      <span class={{ "hidden @max-xs:inline": variant === "header" }}>
        <GradientText angle={122}>{abbreviation}</GradientText>
      </span>
      <Icon name="chevron" size={16} />
    {/snippet}
    <SearchableOptionList
      {items}
      mode="inline"
      label={m.language_search()}
      noResultsLabel={m.language_search_empty()}
    >
      {#snippet option(item: SelectItem<Locale>)}
        {@const selected = item.value === value}
        <Button
          variant="unstyled"
          class="
            flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg
            px-3 py-2 text-start text-sm
            hover:bg-sky-lighter
            focus-visible:bg-sky-lighter focus-visible:outline-2
            focus-visible:-outline-offset-2 focus-visible:outline-primary-base
            aria-current:bg-primary-lightest
          "
          aria-current={selected ? "true" : undefined}
          onclick={() => {
            open = false;
            onchange?.(item.value);
          }}
        >
          <SelectionOption label={item.label} {selected}>
            <bdi lang={item.value} class="self-start">{item.label}</bdi>
          </SelectionOption>
        </Button>
      {/snippet}
    </SearchableOptionList>
  </Popover>
</div>
