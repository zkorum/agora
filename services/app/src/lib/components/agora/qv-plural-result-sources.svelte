<script lang="ts">
  import { tick } from "svelte";

  import type { PostApiV1ConversationParticipantQvResultsResponse } from "#lib/api/generated/types.gen.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount as fmt } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import { createSelectionSearch } from "$ui/shared/selection.js";

  import OpinionGroupMap from "./polis-analysis/opinion-group-map.svelte";
  import { qvPluralSourceLabels } from "./qv-plural-draft.js";
  import QvPluralQuestion from "./qv-plural-question.svelte";

  type Ready = Extract<
    PostApiV1ConversationParticipantQvResultsResponse,
    { status: "ready" }
  >;
  let { ranking }: { ranking: NonNullable<Ready["pluralRankings"]>[number] } =
    $props();

  const uid = $props.id();
  let open = $state(false);
  let trigger = $state.raw<HTMLElement | null>(null);
  let query = $state("");
  let detailKey = $state<string>();
  const labels = $derived(qvPluralSourceLabels());
  const coverage = $derived({
    no_ballots: m.plural_source_coverage_no_ballots(),
    no_matches: m.plural_source_coverage_no_matches(),
    incomplete: m.plural_source_coverage_incomplete(),
    complete: m.plural_source_coverage_complete(),
    undisclosed: undefined,
  });
  // Only the result's audience-specific projection may be searched. A hidden
  // source is neither an omitted source nor evidence of zero overlap.
  const showCoverage = $derived(
    ranking.sources.every(
      (source) =>
        source.kind !== "unavailable" && source.resultStatus === "available",
    ),
  );
  const rows = $derived(
    ranking.sources.map((source, position) => {
      const disclosed = source.kind !== "unavailable" ? source : undefined;
      const available =
        disclosed?.resultStatus === "available" ? disclosed : undefined;
      const mapping =
        available?.kind === "mapping" ? available.mapping : undefined;
      const question =
        available?.kind !== "mapping" ? available?.question : undefined;
      return {
        value: `${ranking.optionId}-${position}`,
        label: disclosed?.label ?? m.plural_source_unavailable(),
        description: disclosed && labels[disclosed.kind],
        searchText: question?.options?.join(" "),
        mapping,
        question,
        status:
          !disclosed || mapping || question
            ? undefined
            : disclosed.resultStatus === "hidden"
              ? m.plural_result_hidden()
              : m.plural_result_unavailable(),
        note:
          showCoverage && available?.coverage
            ? coverage[available.coverage]
            : undefined,
      };
    }),
  );
  const search = $derived(createSelectionSearch(rows));
  const matches = $derived(search(query));
  const detail = $derived(
    open && detailKey !== undefined
      ? rows.find(
          (row) => row.value === detailKey && (row.mapping ?? row.question),
        )
      : undefined,
  );

  async function back() {
    const previous = detailKey;
    detailKey = undefined;
    await tick();
    document.getElementById(`${uid}-${previous}`)?.focus();
  }
</script>

{#snippet sourcesBack()}
  <DialogBackButton
    id={`${uid}-back`}
    label={m.plural_sources()}
    onclick={back}
  />
{/snippet}

<Button
  variant="ghost"
  size="control"
  bind:ref={trigger}
  aria-haspopup="dialog"
  aria-expanded={open}
  aria-controls={open ? uid : undefined}
  onclick={() => {
    query = "";
    detailKey = undefined;
    open = true;
  }}
>
  {m.plural_ranking_sources()}
</Button>
<Dialog
  bind:open
  variant="participant-action"
  title={detail?.label ?? m.plural_sources()}
  backAction={detail ? sourcesBack : undefined}
  dir={getTextDirection()}
  closeLabel={m.workspace_dialog_close()}
  contentProps={{
    id: uid,
    onEscapeKeydown: (event: KeyboardEvent) => {
      if (detail) {
        event.preventDefault();
        void back();
      }
    },
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
      document.getElementById(`${uid}-ranking`)?.focus({ preventScroll: true });
    },
    onCloseAutoFocus: (event: Event) => {
      if (trigger?.isConnected) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      }
    },
  }}
>
  <div class="grid min-w-0 gap-3 wrap-anywhere [--search-field-width:100%]">
    {#if detail}
      {#if detail.mapping}
        {@const {
          inputMode,
          groupCount,
          checkpointAt,
          groups,
          participantCount,
        } = detail.mapping}
        <p class="text-sm"
          >{inputMode === "closing"
            ? m.result_inputs_closing()
            : m.result_inputs_live()} · {m.polis_controls_groups({
            count: fmt(groupCount),
          })}</p
        >
        <p class="text-sm"
          >{m.polis_controls_checkpoint_status({
            checkpoint: new Intl.DateTimeFormat(getLocale(), {
              dateStyle: "medium",
              timeStyle: "long",
            }).format(new Date(checkpointAt)),
          })}</p
        >
        {#if groups && participantCount !== undefined}
          <p class="text-sm text-ink-light"
            >{m.comparison_checkpoint_participants({
              count: fmt(participantCount),
            })} · {m.plural_mapping_sizes()}</p
          >
          <OpinionGroupMap
            groups={groups.map((group, index) => ({
              id: group.key,
              name: m.mapping_report_group_name({ count: fmt(index + 1) }),
              participantCount: group.participantCount,
            }))}
            total={participantCount}
          />
        {/if}
      {:else if detail.question}
        <QvPluralQuestion question={detail.question} />
      {/if}
      {#if detail.note}<p class="text-sm text-ink-light">{detail.note}</p>{/if}
    {:else}
      <h3 id={`${uid}-ranking`} tabindex="-1" class="font-semibold"
        ><bdi>{ranking.label}</bdi></h3
      >
      <p>{m.plural_groups_explained()}</p>
      {#if rows.some((row) => row.note)}
        <div>
          <h4 class="font-semibold">{m.plural_group_coverage()}</h4>
          <p class="text-ink-light">{m.plural_coverage_explanation()}</p>
        </div>
      {/if}
      {#if rows.length > 1 || query}
        <SearchField
          label={`${m.explore_search()}: ${m.plural_sources()}`}
          bind:value={query}
        />
      {/if}
      <ul class="divide-y divide-sky-lighter">
        {#each matches as row (row.value)}
          <li class="grid gap-1 py-3">
            {#if row.description}<p class="text-ink-light">{row.description}</p
              >{/if}
            {#if row.mapping ?? row.question}
              <Button
                id={`${uid}-${row.value}`}
                variant="ghost"
                size="control"
                class="
                  min-h-11 w-full justify-start px-2 text-start
                  whitespace-normal
                "
                trailingIcon="icon-[lucide--chevron-right] size-4 shrink-0 rtl:-scale-x-100"
                onclick={async () => {
                  detailKey = row.value;
                  await tick();
                  document
                    .getElementById(uid)
                    ?.querySelector("[data-dialog-scroll-body]")
                    ?.scrollTo({ top: 0 });
                  document.getElementById(`${uid}-back`)?.focus();
                }}
                ><bdi class="min-w-0 flex-1 wrap-anywhere">{row.label}</bdi
                ></Button
              >
            {:else}
              <p class="text-ink-light"><bdi>{row.label}</bdi></p>
              {#if row.status}<p class="text-sm text-ink-light">{row.status}</p
                >{/if}
            {/if}
            {#if row.note}<p class="text-ink-light">{row.note}</p>{/if}
          </li>
        {:else}
          <li><p role="status">{m.selector_no_results()}</p></li>
        {/each}
      </ul>
    {/if}
  </div>
  {#snippet footer()}
    <Button variant="solid" size="control" onclick={() => (open = false)}>
      {m.help_dialog_done()}
    </Button>
  {/snippet}
</Dialog>
