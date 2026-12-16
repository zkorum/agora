<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { prioritizationItemText } from "$logic/agora/prioritization-item.js";

  import PrioritizationItemContent from "./prioritization-item-content.svelte";
  import type { BwsSelection, ChoiceItem } from "./view-types.js";

  let {
    items,
    selection,
    onchange,
    beforeChange = () => true,
    disabled = false,
    clearOnly = false,
    detailsHeader,
  }: {
    items: readonly Pick<ChoiceItem, "value" | "content" | "translation">[];
    selection: BwsSelection | undefined;
    onchange: (selection: BwsSelection) => void;
    beforeChange?: (trigger: HTMLInputElement) => boolean;
    disabled?: boolean;
    clearOnly?: boolean;
    detailsHeader?: Snippet<[id: string]>;
  } = $props();
  const instance = $props.id();
  const kinds = ["best", "worst"] as const;

  function choose({
    kind,
    value,
    trigger,
  }: {
    kind: keyof BwsSelection;
    value: string | undefined;
    trigger: HTMLInputElement;
  }) {
    if (disabled || (clearOnly && value !== undefined)) return;
    // Native activation changes the column before `change` fires. Only the
    // parent can commit it: it may defer the proposal for confirmation.
    for (const peer of trigger.ownerDocument.getElementsByName(trigger.name))
      if (peer instanceof HTMLInputElement)
        peer.checked = peer.value === selection?.[kind];
    if (!beforeChange(trigger)) return;
    const next = { ...selection, [kind]: value };
    const other = kind === "best" ? "worst" : "best";
    if (value !== undefined && next[other] === value) next[other] = undefined;
    onchange(next);
  }
</script>

<!-- Named native radios keep each column a single keyboard group even though
     its controls belong to separate semantic table rows. -->
<div class="@container/bws">
  <table class="w-full table-fixed text-start wrap-anywhere">
    <caption class="sr-only">{m.participant_comparison_bws_prompt()}</caption>
    <colgroup
      class="
        hidden
        @3xs/bws:table-column-group
      "
    >
      <col />
      <col
        span={2}
        class="
          w-12
          @md/bws:w-20
          compact-ballot:w-11
        "
      />
    </colgroup>
    <thead
      class="
        sr-only
        @3xs/bws:not-sr-only
      "
    >
      <tr
        class="
          border-b border-sky-lighter text-sm text-ink-light
          compact-ballot:[&>th]:py-1
        "
      >
        <th scope="col" class="py-2 ps-1 pe-2 text-start font-normal"
          >{m.authoring_statement()}</th
        >
        <th
          scope="col"
          class="px-0.5 py-2 text-center font-medium text-green-darkest"
          >{m.authoring_most()}</th
        >
        <th
          scope="col"
          class="px-0.5 py-2 text-center font-medium text-red-darkest"
          >{m.authoring_least()}</th
        >
      </tr>
    </thead>
    <tbody>
      {#each items as item (item.value)}
        {@const text = prioritizationItemText(item.content)}
        <tr
          class="
            grid grid-cols-2 border-b border-sky-lighter
            @3xs/bws:table-row
          "
        >
          <td
            class="
              col-span-2 py-2 text-start
              @3xs/bws:ps-1 @3xs/bws:pe-2
              compact-ballot:py-1
              compact-ballot:@3xs/bws:pe-1
            "
          >
            {#snippet header()}{@render detailsHeader?.(item.value)}{/snippet}
            <PrioritizationItemContent
              ballotPreview="bws"
              content={item.content}
              translation={item.translation}
              detailsHeader={detailsHeader && header}
            />
          </td>
          {#each kinds as kind (kind)}
            {@const most = kind === "best"}
            {@const checked = selection?.[kind] === item.value}
            {@const inactive = disabled || (clearOnly && !checked)}
            <td
              class="
                py-1 text-center align-middle
                compact-ballot:py-0.5
              "
            >
              <label
                class={[
                  `
                    mx-auto grid min-h-11 w-full place-items-center gap-1
                    rounded-lg py-1
                    motion-safe:transition-colors
                    @3xs/bws:w-11 @3xs/bws:rounded-full @3xs/bws:py-0
                  `,
                  inactive ? "cursor-not-allowed" : "cursor-pointer",
                  most
                    ? `
                      accent-green-darkest
                      has-checked:bg-green-lightest
                      has-enabled:hover:bg-green-lightest
                    `
                    : `
                      accent-red-darkest
                      has-checked:bg-red-lightest
                      has-enabled:hover:bg-red-lightest
                    `,
                ]}
              >
                <input
                  type="radio"
                  disabled={inactive}
                  name={`${instance}-${kind}`}
                  value={item.value}
                  {checked}
                  aria-label={most
                    ? m.authoring_most_choice({ text })
                    : m.authoring_least_choice({ text })}
                  onclick={(event) => {
                    // Clicking a checked radio does not dispatch change.
                    if (checked)
                      choose({
                        kind,
                        value: undefined,
                        trigger: event.currentTarget,
                      });
                  }}
                  onkeydown={(event) => {
                    // Browsers need not dispatch click when Space activates a checked radio.
                    if (
                      event.key !== " " ||
                      event.altKey ||
                      event.ctrlKey ||
                      event.metaKey ||
                      event.shiftKey
                    )
                      return;
                    event.preventDefault();
                    if (!event.repeat)
                      choose({
                        kind,
                        value: checked ? undefined : item.value,
                        trigger: event.currentTarget,
                      });
                  }}
                  onchange={(event) => {
                    choose({
                      kind,
                      value: item.value,
                      trigger: event.currentTarget,
                    });
                  }}
                  class="
                    size-5.5 cursor-[inherit]
                    focus-visible:outline-2 focus-visible:outline-offset-2
                    focus-visible:outline-primary-base
                    motion-safe:ballot-indicator-press
                    compact-ballot:size-4.5
                  "
                />
                <span
                  aria-hidden="true"
                  class="
                    text-sm
                    @3xs/bws:hidden
                  "
                >
                  {most ? m.authoring_most() : m.authoring_least()}
                </span>
              </label>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>
