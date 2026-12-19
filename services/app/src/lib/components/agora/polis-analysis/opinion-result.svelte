<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { readObservation } from "$logic/agora/observation.js";
  import type {
    PolisOpinion,
    PolisOpinionGroup,
  } from "$logic/agora/polis-analysis.js";
  import {
    formatExactAmount as fmt,
    formatPercent,
  } from "$logic/shared/format-amount.js";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";

  import {
    type Comparison,
    comparisonAudience,
    summarize,
    voteChoices,
  } from "./vote-breakdown.js";

  let {
    participant,
    readOpinion,
    opinion,
    rank,
    groups,
    total,
    scope,
    comparison = "thisGroup",
    compact = false,
    showCounts = false,
  }: {
    participant: boolean;
    readOpinion?: Snippet<[PolisOpinion, Snippet<[string]>]>;
    opinion: PolisOpinion;
    rank?: number;
    groups: readonly PolisOpinionGroup[];
    total: number;
    scope?: string;
    comparison?: Comparison;
    compact?: boolean;
    showCounts?: boolean;
  } = $props();
  const uid = $props.id();
  let open = $state(false);
  let opener = $state.raw<HTMLElement | null>(null);
  const redacted = $derived(opinion.identity.kind === "redacted");
  const all = $derived(
    summarize({
      label: m.polis_analysis_all_participants(),
      participants: total,
      votes: opinion.votes,
    }),
  );
  const group = $derived(
    scope === undefined ? undefined : groups.find((g) => g.id === scope),
  );
  const shown = $derived(
    !group
      ? all
      : summarize(
          comparison === "thisGroup"
            ? {
                label: group.name,
                participants: group.participantCount,
                votes: readObservation({ series: group.votes, id: opinion.id }),
              }
            : comparisonAudience({
                opinion,
                groups,
                selected: group,
                total,
                comparison,
              }),
        ),
  );
  const rows = $derived([
    { id: undefined, ...all },
    ...groups.map((g) => ({
      id: g.id,
      ...summarize({
        label: g.name,
        participants: g.participantCount,
        votes: readObservation({ series: g.votes, id: opinion.id }),
      }),
    })),
  ]);
</script>

<div
  class={[
    "min-w-0 rounded-lg border border-sky-lighter bg-sky-white",
    !compact && "@container/result",
  ]}
>
  <Button
    variant="unstyled"
    class="
      group grid w-full min-w-0 cursor-pointer
      grid-cols-[minmax(0,1fr)_minmax(3rem,19%)_auto] items-center gap-x-2
      gap-y-1.5 rounded-lg px-3 py-2.5 text-start leading-snug
      hover:bg-sky-lightest
      focus-visible:outline-2 focus-visible:outline-offset-2
      focus-visible:outline-primary-base
      @min-[30rem]/result:grid-cols-[minmax(0,1fr)_auto]
      @min-[30rem]/result:px-3.5
    "
    aria-haspopup="dialog"
    aria-label={m.polis_analysis_opinion_open({ opinion: opinion.text })}
    aria-describedby={rank === undefined ? uid : `${uid}-rank ${uid}`}
    title={m.polis_analysis_view_opinion()}
    bind:ref={opener}
    onclick={() => (open = true)}
  >
    <span
      class={[
        `
          col-start-1 row-start-1 line-clamp-3 min-w-0 text-statement
          wrap-anywhere
          @min-[30rem]/result:line-clamp-none
        `,
        redacted ? "text-ink-light italic" : "text-ink-base",
      ]}
    >
      {#if rank !== undefined}
        <bdi
          id={`${uid}-rank`}
          dir="ltr"
          class="
            me-1.5 inline-block rounded-md bg-sky-lightest px-1.5 text-sm
            font-semibold text-ink-dark not-italic tabular-nums
          ">#{fmt(rank)}</bdi
        >
      {/if}
      <span>{opinion.text}</span>
    </span>
    <span
      class="
        col-start-2 row-start-1 w-full max-w-32 justify-self-end
        @min-[30rem]/result:col-span-2 @min-[30rem]/result:col-start-1
        @min-[30rem]/result:row-start-2 @min-[30rem]/result:max-w-none
      "
    >
      {#if shown.cells}
        <span
          aria-hidden="true"
          class="flex h-2 overflow-hidden rounded-full bg-sky-lighter"
        >
          {#each shown.cells as cell (cell.value)}
            <span
              class={["w-(--share) flex-none", cell.color]}
              style:--share={`${cell.share}%`}
            ></span>
          {/each}
        </span>
      {:else}
        <span class="text-xs text-ink-light"
          >{m.polis_analysis_no_observations()}</span
        >
      {/if}
    </span>
    <span
      aria-hidden="true"
      class="
        col-start-3 row-start-1 icon-[lucide--chevron-right] size-3.5
        text-ink-light
        group-hover:text-primary-dark
        @min-[30rem]/result:col-start-2
        rtl:-scale-x-100
      "
    ></span>
    {#if !compact}
      <span
        aria-hidden="true"
        class={[
          "flex-wrap gap-x-3 gap-y-1 text-xs text-ink-base tabular-nums",
          showCounts
            ? "col-span-full flex"
            : `
              col-span-2 hidden
              @min-[30rem]/result:flex
            `,
        ]}
      >
        {#each shown.cells ?? [] as cell (cell.value)}
          {@const percent = formatPercent(cell.percent / 100)}
          <span class="inline-flex items-center gap-1 whitespace-nowrap"
            ><span class={["size-2 rounded-full", cell.color]}
            ></span>{#if showCounts}
              {m.polis_analysis_cell_description({
                label: cell.label,
                count: fmt(cell.count),
                percent,
              })}
            {:else}{percent} {cell.label}{/if}</span
          >
        {/each}
      </span>
    {/if}
  </Button>
  <span id={uid} class="sr-only"
    >{shown.label}: {shown.cells
      ?.map((c) =>
        m.polis_analysis_cell_description({
          label: c.label,
          count: fmt(c.count),
          percent: formatPercent(c.percent / 100),
        }),
      )
      .join(", ") ?? m.polis_analysis_no_observations()}</span
  >
</div>
{#if open}
  <Dialog
    headingRole="compact"
    variant={participant ? "participant-action" : undefined}
    bind:open
    title={m.polis_analysis_opinion_title()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        if (!opener?.isConnected) return;
        event.preventDefault();
        opener.focus({ preventScroll: true });
      },
    }}
  >
    <article class="mt-4">
      {#if redacted}
        <StatementCardHeader identity={{ kind: "deleted-account" }} />
        <p class="text-statement text-ink-light italic">{opinion.text}</p>
      {:else}
        <StatementCardHeader
          identity={opinion.identity}
          edited={opinion.edited}
        />
        {#snippet body(text: string)}
          <ExpandableText
            {text}
            lines={2}
            contentClass="text-statement text-ink-base"
          />
        {/snippet}
        {#if readOpinion}
          {@render readOpinion(opinion, body)}
        {:else}
          {@render body(opinion.text)}
        {/if}
      {/if}
    </article>
    <table
      class="
        mt-5 w-full table-fixed border-collapse text-end text-xs tabular-nums
        sm:text-sm
      "
    >
      <caption class="sr-only">{m.polis_analysis_table_caption()}</caption>
      <thead class="text-ink-base"
        ><tr
          ><th scope="col" class="w-[31%] py-2 text-start"
            >{m.polis_analysis_group_column()}</th
          >
          {#each voteChoices() as choice (choice.value)}<th
              scope="col"
              class="
                text-[.68rem] leading-tight wrap-anywhere
                sm:text-xs
              "
              ><span
                class={[
                  "ms-auto mb-1 block h-1 w-5 rounded-full",
                  choice.color,
                ]}
              ></span>{choice.label}</th
            >{/each}
        </tr></thead
      >
      <tbody>
        {#each rows as row (row.id)}
          <tr class="border-t border-sky-lighter">
            <th
              scope="row"
              class="
                py-2 pe-1 text-start leading-tight font-medium wrap-anywhere
              "
            >
              {row.label}
              <span class="block text-xs font-normal text-ink-light">
                {fmt(row.participants)}
                <span class="sr-only">{m.authoring_participants()}</span>
              </span>
            </th>
            {#if row.cells}
              {#each row.cells as cell (cell.value)}<td class="py-1"
                  >{fmt(cell.count)}<span class="block text-xs text-ink-light"
                    >{formatPercent(cell.percent / 100)}</span
                  ></td
                >{/each}
            {:else}<td colspan="4">{m.polis_analysis_no_observations()}</td
              >{/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </Dialog>
{/if}
