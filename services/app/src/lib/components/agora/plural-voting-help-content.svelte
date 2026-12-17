<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import {
    formatSignedAmount,
    formatSignedScore,
  } from "$logic/shared/format-amount.js";
  import Disclosure from "$ui/shared/disclosure.svelte";

  import PrioritizationReferenceLinks from "./prioritization-reference-links.svelte";
  let {
    audience,
    allowExternalLinks,
  }: { audience: "facilitator" | "participant"; allowExternalLinks: boolean } =
    $props();
  const cocmReferences = $derived([
    {
      href: "https://doi.org/10.2139/ssrn.4311507",
      label: m.plural_research_paper(),
    },
    {
      href: "https://github.com/Jmiller4/plural-qf/blob/d88292d/pluralqf.py#L7-L32",
      label: m.plural_reference_code(),
    },
  ]);
</script>

{#snippet exampleRow(across: boolean)}
  <tr class="border-t border-sky-lighter">
    <th scope="row" class="py-2 pe-2 text-start font-normal">
      <span aria-hidden="true" class="mb-1 flex gap-2">
        {#each ["first", "second"] as group (group)}
          <span class="flex gap-1 rounded-full border border-sky-base p-1">
            {#each ["first", "second"] as voter (voter)}
              <span
                class={[
                  "size-2 rounded-full border border-ink-light",
                  (across ? voter === "first" : group === "first") &&
                    "bg-ink-base",
                ]}
              ></span>
            {/each}
          </span>
        {/each}
      </span>
      {across
        ? m.plural_example_across({ vote: formatSignedAmount(1) })
        : m.plural_example_same({ vote: formatSignedAmount(1) })}
    </th>
    <td class="px-1 text-end tabular-nums"
      ><bdi>{formatSignedAmount(2)}</bdi></td
    >
    <td class="ps-1 text-end font-semibold text-primary-dark tabular-nums"
      ><bdi>{formatSignedScore(across ? 2 : Math.SQRT2)}</bdi></td
    >
  </tr>
{/snippet}

<div class="grid min-w-0 gap-3 text-base/relaxed wrap-anywhere text-ink-base">
  <p>{m.plural_help_intro()}</p>
  <table class="w-full text-sm">
    <caption class="pb-2 text-start font-semibold"
      >{m.plural_example_groups()}</caption
    >
    <thead
      ><tr class="text-ink-light">
        <th scope="col" class="w-1/2 pe-2 pb-1 text-start"
          >{m.participant_qv_votes()}</th
        >
        <th scope="col" class="px-1 pb-1 text-end">{m.plural_raw()}</th>
        <th scope="col" class="ps-1 pb-1 text-end"
          >{m.plural_score_heading()}</th
        >
      </tr></thead
    >
    <tbody>{@render exampleRow(false)}{@render exampleRow(true)}</tbody>
  </table>
  <Disclosure label={m.comparison_analysis_scoring()}>
    <div class="grid gap-2 text-sm/relaxed">
      <p>{m.plural_help()}</p>
      <p>{m.plural_help_score()}</p>
      <PrioritizationReferenceLinks
        links={cocmReferences}
        {allowExternalLinks}
      />
    </div>
  </Disclosure>
  <Disclosure label={m.plural_sources()}>
    <div class="grid gap-2 text-sm/relaxed">
      <p>{m.plural_groups_explained()}</p>
      <p>{m.plural_help_memberships()}</p>
      {#if audience === "facilitator"}
        <p>{m.plural_closing_groups_help()}</p>
        <p>{m.plural_redundant()}</p>
      {/if}
    </div>
  </Disclosure>
</div>
