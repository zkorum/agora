<script lang="ts">
  import { RadioGroup } from "bits-ui";
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import Icon from "$ui/shared/icon.svelte";

  import PrioritizationItemContent from "./prioritization-item-content.svelte";
  import type { ChoiceItem, ReadChoice } from "./view-types.js";

  let {
    item,
    disabled,
    onclear,
    onread,
    detailsHeader,
  }: {
    item: ChoiceItem;
    disabled: boolean;
    onclear: (() => void) | undefined;
    onread?: ReadChoice;
    detailsHeader?: Snippet<[id: string]>;
  } = $props();
  const contentId = $props.id();
  const labelId = `${contentId}-label`;

  function clearSelection(event: Event) {
    if (!onclear) return;
    // Override the radio's normal activation only when clearing a selection.
    event.preventDefault();
    onclear();
  }
</script>

<div class="@container/choice grid min-w-0">
  <RadioGroup.Item
    value={item.value}
    {disabled}
    onclick={clearSelection}
    onkeydown={(event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      // Bits handles Space on keydown; Enter activates its button via click.
      // A held activation key must not keep toggling the pending vote.
      if (event.repeat) event.preventDefault();
      else if (event.key === " ") clearSelection(event);
    }}
    aria-labelledby={`${labelId} ${contentId}`}
    class="
      group col-start-1 row-start-1 flex min-h-11 cursor-pointer items-start
      justify-end rounded-xl border border-sky-lighter bg-sky-white p-2
      focus-visible:outline-3 focus-visible:outline-offset-2
      focus-visible:outline-primary-light
      enabled:not-aria-checked:hover:border-sky-base
      disabled:cursor-not-allowed
      aria-checked:border-primary-light aria-checked:bg-primary-lightest/25
      motion-safe:transition-colors
      @3xs/choice:px-4 @3xs/choice:py-3.5
      compact-ballot:@3xs/choice:p-2.5
    "
  >
    {#snippet children({ checked })}
      <span class="sr-only" id={labelId}>{item.label}:</span>
      <span
        class={[
          `
            grid size-5.5 place-items-center rounded-full border
            group-disabled:opacity-60
            motion-safe:ballot-indicator-press
            compact-ballot:size-5
          `,
          checked
            ? "border-primary-base bg-primary-base text-sky-white"
            : "border-sky-dark bg-sky-white",
        ]}
        aria-hidden="true"
      >
        {#if checked}<Icon name="check" size={16} />{/if}
      </span>
    {/snippet}
  </RadioGroup.Item>
  <!-- The text shares the radio's hit area; disclosure and reader buttons
       remain independent controls, even when voting is disabled. -->
  <div
    class="
      pointer-events-none z-0 col-start-1 row-start-1 min-w-0 px-2 pt-10 pb-3.5
      text-start
      @3xs/choice:ps-4 @3xs/choice:pe-13 @3xs/choice:pt-3.5
      compact-ballot:pb-2.5
      compact-ballot:@3xs/choice:ps-2.5 compact-ballot:@3xs/choice:pe-10
      compact-ballot:@3xs/choice:pt-2.5
      [&_button]:pointer-events-auto
    "
  >
    {#snippet header()}{@render detailsHeader?.(item.value)}{/snippet}
    <PrioritizationItemContent
      ballotPreview="pairwise"
      content={item.content}
      translation={item.translation}
      {contentId}
      detailsHeader={detailsHeader && header}
      reader={onread && {
        label: m.participant_comparison_read_response(),
        open: (opener: HTMLElement) => {
          onread({ value: item.value, opener });
        },
      }}
    />
  </div>
</div>
