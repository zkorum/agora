<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import type {
    PolisAnalysisSnapshot,
    PolisGroupCandidate,
    PolisOpinion,
    PolisOutcome,
  } from "$logic/agora/polis-analysis.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import OpinionResult from "./opinion-result.svelte";
  import VoteLegend from "./vote-legend.svelte";

  let {
    participant,
    snapshot,
    opinionsById,
    candidate,
    outcome,
    summary,
  }: {
    participant: boolean;
    snapshot: PolisAnalysisSnapshot;
    opinionsById: ReadonlyMap<string, PolisOpinion>;
    candidate: PolisGroupCandidate | undefined;
    outcome: PolisOutcome;
    summary: boolean;
  } = $props();
  const uid = $props.id();
  let confirmOpen = $state(false);
  let expanded = $state(false);
  const groups = $derived(candidate?.groups ?? []);
  const ranking = $derived(candidate?.outcomes[outcome]);
  function resolveOpinions({
    ids,
    limit,
  }: {
    ids: readonly string[] | undefined;
    limit?: number;
  }) {
    const opinions: PolisOpinion[] = [];
    for (const id of ids ?? []) {
      const opinion = opinionsById.get(id);
      if (opinion) opinions.push(opinion);
      if (opinions.length === limit) break;
    }
    return opinions;
  }
  const qualified = $derived(
    resolveOpinions({
      ids: ranking?.qualifiedOpinionIds,
      limit: summary ? 3 : undefined,
    }),
  );
  const initial = $derived(summary ? qualified : qualified.slice(0, 15));
  const lowerRanked = $derived(
    resolveOpinions({ ids: ranking?.lowerRankedOpinionIds }),
  );
  const remaining = $derived(
    qualified.length - initial.length + lowerRanked.length,
  );
</script>

{#snippet result(opinion: PolisOpinion, triggerId?: string)}
  <OpinionResult
    {participant}
    {opinion}
    {triggerId}
    {groups}
    total={snapshot.participantCount}
  />
{/snippet}

{#if !summary}
  <p class="text-sm text-ink-base"
    >{outcome === "approved"
      ? m.polis_analysis_approved_help()
      : outcome === "rejected"
        ? m.polis_analysis_rejected_help()
        : m.polis_analysis_divisive_help()}</p
  >
{/if}
<div class="grid min-w-0 gap-2">
  {#if initial.length || expanded}<VoteLegend />{/if}
  {#each expanded ? qualified : initial as opinion, index (opinion.id)}
    {@render result(
      opinion,
      index === initial.length ? `${uid}-added` : undefined,
    )}
  {/each}
  {#if !initial.length && !expanded}
    <p class="text-sm text-ink-base">{m.polis_analysis_empty_outcome()}</p>
  {/if}
  {#if !summary && remaining}
    {#if expanded}
      {#if lowerRanked.length}
        <h3
          id={qualified.length === initial.length ? `${uid}-added` : undefined}
          tabindex="-1"
          class="
            mt-2 border-t border-sky-lighter pt-3 text-sm font-medium
            text-ink-base
          "
        >
          {m.polis_analysis_lower_ranked()}
        </h3>
        {#each lowerRanked as opinion (opinion.id)}
          {@render result(opinion)}
        {/each}
      {/if}
    {:else}
      <Button
        id={`${uid}-more`}
        variant="secondary"
        size="sm"
        class="justify-self-center"
        aria-haspopup="dialog"
        aria-expanded={confirmOpen}
        onclick={() => (confirmOpen = true)}
      >
        {m.polis_analysis_load_more()} ({fmt(remaining)})
      </Button>
    {/if}
    <Dialog
      headingRole={participant ? undefined : "confirmation"}
      variant={participant ? "participant-action" : undefined}
      bind:open={confirmOpen}
      title={m.polis_analysis_load_more_title()}
      closeLabel={m.workspace_dialog_close()}
      dir={getTextDirection()}
      contentProps={{
        "aria-describedby": `${uid}-load-description`,
        onCloseAutoFocus(event: Event) {
          const target = document.getElementById(
            `${uid}-${expanded ? "added" : "more"}`,
          );
          if (!target) return;
          event.preventDefault();
          target.focus({ preventScroll: !expanded });
        },
      }}
    >
      <p id={`${uid}-load-description`} class="mt-3 text-ink-base"
        >{m.polis_analysis_load_more_description()}</p
      >
      {#snippet footer()}
        <Button variant="secondary" onclick={() => (confirmOpen = false)}
          >{m.project_create_cancel()}</Button
        >
        <Button
          onclick={() => {
            expanded = true;
            confirmOpen = false;
          }}>{m.polis_analysis_load_more()}</Button
        >
      {/snippet}
    </Dialog>
  {/if}
</div>
