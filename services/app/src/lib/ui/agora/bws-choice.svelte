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
    disabled = false,
    clearOnly = false,
    detailsHeader,
  }: {
    items: readonly Pick<ChoiceItem, "value" | "content" | "translation">[];
    selection: BwsSelection | undefined;
    onchange: (selection: BwsSelection, trigger: HTMLInputElement) => void;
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
    const next = { ...selection, [kind]: value };
    const other = kind === "best" ? "worst" : "best";
    if (value !== undefined && next[other] === value) next[other] = undefined;
    onchange(next, trigger);
  }
</script>

{#snippet sign(most: boolean)}
  <span
    aria-hidden="true"
    class={[
      "text-lg/5 font-bold",
      most ? "text-green-darkest" : "text-red-darkest",
    ]}>{most ? "+" : "−"}</span
  >
{/snippet}

<div class="@container/bws grid min-w-0 grid-cols-1 gap-1.5 wrap-anywhere">
  <div
    aria-hidden="true"
    class="flex flex-wrap gap-x-3 gap-y-1 text-sm font-medium text-ink-dark"
  >
    {#each kinds as kind (kind)}
      {@const most = kind === "best"}
      <span class="flex min-w-0 items-baseline gap-1">
        {@render sign(most)}
        <span>{most ? m.authoring_most() : m.authoring_least()}</span>
      </span>
    {/each}
  </div>
  <table
    class="
      w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-2
      text-start
      @max-3xs/bws:border-spacing-y-0
      @3xs/bws:-my-2
    "
  >
    <caption class="sr-only">{m.participant_comparison_bws_prompt()}</caption>
    <colgroup
      class="
        hidden
        @3xs/bws:table-column-group
      "
    >
      <col />
      <col
        class="
          w-11
          @md/bws:w-16
        "
      />
      <col
        class="
          w-12
          @md/bws:w-17
        "
      />
    </colgroup>
    <thead
      class="
        sr-only
        @3xs/bws:not-sr-only
      "
    >
      <tr class="text-sm text-ink-light">
        <th scope="col" class="ps-3 pe-2 text-start font-normal"
          >{m.authoring_statement()}</th
        >
        {#each kinds as kind (kind)}
          {@const most = kind === "best"}
          <th
            scope="col"
            class="
              text-center
              last:pe-1
            "
          >
            {@render sign(most)}
            <span class="sr-only"
              >{most ? m.authoring_most() : m.authoring_least()}</span
            >
          </th>
        {/each}
      </tr>
    </thead>
    <tbody
      class="@max-3xs/bws:grid @max-3xs/bws:grid-cols-1 @max-3xs/bws:gap-2"
    >
      {#each items as item (item.value)}
        {@const text = prioritizationItemText(item.content)}
        <tr
          class="
            grid grid-cols-2
            @max-3xs/bws:rounded-xl @max-3xs/bws:border
            @max-3xs/bws:border-sky-lighter @max-3xs/bws:bg-sky-white
            @3xs/bws:table-row
            @3xs/bws:[&>td]:border-y @3xs/bws:[&>td]:border-sky-lighter
            @3xs/bws:[&>td]:bg-sky-white
          "
        >
          <td
            class="
              col-span-2 min-w-0 p-2.5 text-start
              @3xs/bws:rounded-s-xl @3xs/bws:border-s @3xs/bws:pe-1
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
                p-1 text-center align-middle
                @3xs/bws:px-0
                @3xs/bws:last:rounded-e-xl @3xs/bws:last:border-e
                @3xs/bws:last:pe-0.75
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
                    size-4.5 cursor-pointer
                    focus-visible:outline-2 focus-visible:outline-offset-2
                    focus-visible:outline-primary-base
                    disabled:cursor-not-allowed
                    motion-safe:ballot-indicator-press
                    @md/bws:size-5.5
                  "
                />
                <span class="@3xs/bws:hidden">
                  {@render sign(most)}
                </span>
              </label>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>
