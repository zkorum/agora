<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { prioritizationMethodLabel } from "$ui/agora/prioritization-method.js";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import HelpDialog from "$ui/shared/help-dialog.svelte";

  import type { RankingMode } from "../../../../../shared/src/types/zod.js";
  import PluralVotingHelpContent from "./plural-voting-help-content.svelte";
  import PrioritizationReferenceLinks from "./prioritization-reference-links.svelte";

  let {
    allowExternalLinks = true,
    open = $bindable(false),
    ...help
  }: {
    open?: boolean;
    allowExternalLinks?: boolean;
  } & (
    | { topic: "plural"; audience: "participant" | "facilitator" }
    | {
        method: RankingMode;
        topic: "personal" | "community";
        hasScores: boolean;
      }
    | {
        method: RankingMode;
        topic: "participation";
      }
    | {
        method: "qv";
        topic: "personal" | "community";
        allowOpposition: boolean;
      }
  ) = $props();
  const title = $derived.by(() => {
    switch (help.topic) {
      case "plural":
        return m.plural_voting();
      case "participation":
        return prioritizationMethodLabel(help.method);
      case "personal":
        return m.comparison_analysis_personal();
      case "community":
        return m.comparison_analysis_community();
    }
  });
  const solidago = {
    href: "https://github.com/tournesol-app/tournesol/tree/main/solidago",
    label: "Solidago",
  };
  const references = $derived(
    help.topic !== "plural" && help.method === "bws"
      ? [
          solidago,
          {
            href: "https://en.wikipedia.org/wiki/Best%E2%80%93worst_scaling",
            label: prioritizationMethodLabel(help.method),
          },
        ]
      : [solidago],
  );
</script>

{#snippet scoreScale()}
  <p class="border-s-2 border-primary-light ps-3 text-sm/relaxed">
    {m.comparison_analysis_score_scale()}
  </p>
{/snippet}

{#snippet scoring(showScale: boolean)}
  <p>{m.comparison_analysis_aggregation()}</p>
  {#if showScale}{@render scoreScale()}{/if}
  <PrioritizationReferenceLinks links={references} {allowExternalLinks} />
{/snippet}

<HelpDialog {title} bind:open contextual dir={getTextDirection()}>
  {#if help.topic === "plural"}
    <PluralVotingHelpContent audience={help.audience} {allowExternalLinks} />
  {:else if help.method === "qv"}
    <p
      >{help.topic === "personal"
        ? m.qv_analysis_personal_help()
        : m.qv_analysis_community_help()}</p
    >
    <p>{m.qv_analysis_cost_help()}</p>
    {#if help.allowOpposition}<p>{m.qv_analysis_opposition_help()}</p>{/if}
  {:else if help.topic === "participation"}
    {#if help.method === "bws"}
      <p>{m.participant_comparison_bws_help()}</p>
    {:else}
      <p>
        {m.participant_comparison_inferred()}
        {m.participant_comparison_pairwise_advance()}
      </p>
    {/if}
    <p class="text-sm">{m.participant_comparison_review_hint()}</p>
    <Disclosure label={m.comparison_analysis_scoring()}>
      <div class="grid gap-3">{@render scoring(true)}</div>
    </Disclosure>
  {:else if help.topic === "personal"}
    <p>{m.comparison_analysis_personal_help()}</p>
    {#if help.hasScores}{@render scoreScale()}{/if}
  {:else}
    {@render scoring(help.hasScores)}
  {/if}
</HelpDialog>
