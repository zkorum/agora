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
  import Dialog from "$ui/shared/dialog.svelte";
  import ExpandableText from "$ui/shared/expandable-text.svelte";

  import type { ReportSelection } from "../abuse-report.js";
  import AbuseReportDialog from "../abuse-report-dialog.svelte";
  import type {
    AnalysisOpinionSelection,
    ReadAnalysisOpinion,
  } from "../view-types.js";
  import { summarize, voteChoices } from "./vote-breakdown.js";

  let {
    selection,
    opinionsById,
    groups,
    total,
    participant,
    headingId,
    readOpinion,
    reportAvailable,
    onclose,
  }: {
    selection: AnalysisOpinionSelection;
    opinionsById: ReadonlyMap<string, PolisOpinion>;
    groups: readonly PolisOpinionGroup[];
    total: number;
    participant: boolean;
    headingId: string;
    readOpinion?: ReadAnalysisOpinion;
    reportAvailable?: boolean;
    onclose: () => void;
  } = $props();

  // A live result may leave the ranking or search while its statement
  // remains readable. Only the current frame determines what can be shown.
  const opinion = $derived(opinionsById.get(selection.id));
  const redacted = $derived(opinion?.identity.kind === "redacted");
  let open = $state(true);
  let report = $state.raw<ReportSelection>();
  let afterClose: ((opener: HTMLElement) => void) | undefined;
  const rows = $derived([
    {
      id: undefined,
      ...summarize({
        label: m.polis_analysis_all_participants(),
        participants: total,
        votes: opinion?.votes,
      }),
    },
    ...groups.map((group) => ({
      id: group.id,
      ...summarize({
        label: group.name,
        participants: group.participantCount,
        votes: readObservation({ series: group.votes, id: selection.id }),
      }),
    })),
  ]);

  function restoreFocus(event: Event) {
    const { opener } = selection;
    const target = opener.isConnected
      ? opener
      : document.getElementById(headingId);
    onclose();
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: target === opener });
    afterClose?.(target);
  }

  function presentLogin(present: (opener: HTMLElement) => void) {
    if (!open || report || !opinion || !reportAvailable) return;
    afterClose = present;
    open = false;
  }
</script>

{#if open && opinion}
  <Dialog
    headingRole="compact"
    variant={participant ? "participant-action" : undefined}
    bind:open
    title={m.polis_analysis_opinion_title()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    contentProps={{ onCloseAutoFocus: restoreFocus }}
  >
    <article class="mt-4">
      {#if redacted}
        <p class="text-statement text-ink-light italic">{opinion.text}</p>
      {:else}
        {#snippet body(text: string, actions?: Snippet)}
          <StatementCardHeader
            identity={opinion.identity}
            edited={opinion.edited}
            {actions}
          />
          <ExpandableText
            {text}
            lines={2}
            contentClass="text-statement text-ink-base"
          />
        {/snippet}
        {#if readOpinion}
          {@render readOpinion(
            opinion,
            body,
            (selected) => (report = selected),
          )}
        {:else}
          {@render body(opinion.text)}
        {/if}
      {/if}
    </article>
    {#if report}
      <AbuseReportDialog
        {...report}
        available={!redacted && reportAvailable}
        onclose={() => (report = undefined)}
        afterCheck={presentLogin}
      />
    {/if}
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
