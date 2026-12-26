<script lang="ts">
  import type { Snippet } from "svelte";

  import type { MappingReport } from "#lib/api/mapping-report.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
  import { reorderResult, revealResult } from "$ui/agora/analysis-motion.js";
  import AnalysisReportSection from "$ui/agora/analysis-report-section.svelte";
  import StatementCardHeader from "$ui/agora/statement-card-header.svelte";
  import Button from "$ui/shared/button.svelte";

  import type { ReportSelection } from "./abuse-report.js";
  import AbuseReportDialog from "./abuse-report-dialog.svelte";
  import { mappingOpinionList } from "./analysis-list.js";
  import MappingOpinionList from "./mapping-opinion-list.svelte";
  import type {
    mappingFramePresentation,
    MappingReportSection,
  } from "./mapping-report-presentation.js";
  import OpinionGroups from "./polis-analysis/opinion-groups.svelte";
  import OpinionResult from "./polis-analysis/opinion-result.svelte";
  import OpinionResultDialog from "./polis-analysis/opinion-result-dialog.svelte";
  import OutcomeResults from "./polis-analysis/outcome-results.svelte";
  import SectionHelp from "./polis-analysis/section-help.svelte";
  import VoteLegend from "./polis-analysis/vote-legend.svelte";
  import type {
    AnalysisOpinionSelection,
    ReadAnalysisOpinion,
  } from "./view-types.js";

  type Detail = Exclude<MappingReportSection, "summary" | "survey">;
  let {
    headingId,
    descriptions,
    section,
    participant,
    voteHref,
    groupCountUnavailable = false,
    counters,
    presentation,
    opinions,
    readOpinion,
    onview,
  }: {
    headingId: string;
    descriptions?: Snippet<[boolean]>;
    section: "summary" | Detail;
    participant: boolean;
    voteHref: string | undefined;
    groupCountUnavailable?: boolean;
    counters: MappingReport["counters"];
    presentation: Pick<
      ReturnType<typeof mappingFramePresentation>,
      "candidate" | "statements"
    > & { readings?: ReturnType<typeof mappingFramePresentation>["readings"] };
    opinions: readonly PolisOpinion[];
    readOpinion: ReadAnalysisOpinion;
    onview: (section: Detail) => void;
  } = $props();

  const uid = $props.id();
  let selection = $state.raw<AnalysisOpinionSelection | ReportSelection>();
  function openOpinion(reading: AnalysisOpinionSelection) {
    selection = reading;
  }
  const summary = $derived(section === "summary");
  const candidate = $derived(presentation.candidate);
  const groups = $derived(candidate.groups);
  const personal = $derived(participant && groups.length > 0);
  const summaryStart = $derived(
    personal ? "me" : groups.length ? "groups" : "statements",
  );
  function sectionHeading(detail: Detail) {
    return detail === (summary ? summaryStart : section)
      ? headingId
      : `${uid}-${detail}`;
  }
  const myGroup = $derived(groups.find(({ id }) => id === candidate.myGroupId));
  let selectedId = $state<string>();
  const selected = $derived(
    section !== "me" && groups.some(({ id }) => id === selectedId)
      ? selectedId
      : (myGroup?.id ?? groups[0]?.id),
  );
  const outcomes = [
    {
      value: "approved",
      label: m.polis_analysis_approved,
      summaryTitle: m.polis_analysis_approved_summary,
      title: m.polis_analysis_approved_heading,
      emphasis: "text-primary-base",
    },
    {
      value: "rejected",
      label: m.polis_analysis_rejected,
      summaryTitle: m.polis_analysis_rejected_summary,
      title: m.polis_analysis_rejected_heading,
      emphasis: "text-sentiment-negative-text",
    },
    {
      value: "divisive",
      label: m.polis_analysis_divisive,
      summaryTitle: m.polis_analysis_divisive_summary,
      title: m.polis_analysis_divisive_heading,
      emphasis:
        "bg-linear-to-r from-primary-base to-sentiment-negative-text bg-clip-text text-transparent",
    },
  ] as const;
  const voteTotals = $derived(
    counters && counters.voteCount > 0 ? counters : undefined,
  );
  const summaryOpinions = $derived(
    mappingOpinionList({
      opinions,
      sort: "most",
      votes: "all",
      origin: "all",
    }).slice(0, 5),
  );
</script>

{#snippet voteMore()}
  {#if voteHref}
    <Button
      variant="tinted-outline"
      size="control"
      class="whitespace-normal"
      href={voteHref}
      trailingIcon="icon-[lucide--chevron-right] size-4 rtl:-scale-x-100"
    >
      {m.mapping_report_vote_more()}
    </Button>
  {/if}
{/snippet}

{#if section === "me" || (summary && personal)}
  {#snippet personalHelp()}<SectionHelp section="me" />{/snippet}
  <AnalysisReportSection
    headingId={sectionHeading("me")}
    title={m.polis_analysis_where_stand()}
    action={summary
      ? {
          kind: "view-more",
          sectionLabel: m.polis_analysis_me(),
          onselect: () => {
            onview("me");
          },
        }
      : { kind: "detail", controls: personalHelp }}
  >
    {#if myGroup}
      <p>{m.polis_analysis_my_group({ group: myGroup.name })}</p>
    {:else}
      <p>{m.polis_analysis_no_my_group()}</p>
      {#if !summary}{@render voteMore()}{/if}
    {/if}
  </AnalysisReportSection>
{/if}

{#if summary && !groups.length}
  <div
    class="
      flex flex-wrap items-center justify-between gap-3 rounded-lg
      bg-sky-lightest p-4
    "
  >
    {#if groupCountUnavailable}
      <p class="text-ink-base">{m.mapping_report_group_count_unavailable()}</p>
    {:else}
      <p class="text-ink-base">{m.mapping_report_groups_pending()}</p>
      {@render voteMore()}
    {/if}
  </div>
{/if}

{#if groups.length && counters}
  {#if summary || section === "groups" || (section === "me" && myGroup)}
    {#snippet groupHelp()}<SectionHelp section="groups" />{/snippet}
    <AnalysisReportSection
      headingId={sectionHeading("groups")}
      title={m.polis_analysis_opinion_groups()}
      action={summary
        ? {
            kind: "view-more",
            sectionLabel: m.polis_analysis_groups(),
            onselect: () => {
              onview("groups");
            },
          }
        : { kind: "detail", controls: groupHelp }}
    >
      {@render descriptions?.(true)}
      <OpinionGroups
        onopen={openOpinion}
        snapshot={counters}
        opinionsById={presentation.statements}
        {candidate}
        mode={summary ? "summary" : section === "me" ? "me" : "groups"}
        {selected}
        onselect={(id: string) => {
          selectedId = id;
          if (section === "me") onview("groups");
        }}
        onviewsurvey={undefined}
      />
    </AnalysisReportSection>
  {:else}
    {@render descriptions?.(false)}
  {/if}
  {#each outcomes as outcome (outcome.value)}
    {#if summary || section === outcome.value}
      {#snippet outcomeHelp()}<SectionHelp section={outcome.value} />{/snippet}
      <AnalysisReportSection
        headingId={sectionHeading(outcome.value)}
        action={summary
          ? {
              kind: "view-more",
              sectionLabel: outcome.label(),
              onselect: () => {
                onview(outcome.value);
              },
            }
          : { kind: "detail", controls: outcomeHelp }}
      >
        {#snippet title()}
          {#each (summary ? outcome.summaryTitle() : outcome.title()).split("**") as part, index (`${index}:${part}`)}
            {#if index % 2 === 1}<span class={outcome.emphasis}>{part}</span
              >{:else}{part}{/if}
          {/each}
        {/snippet}
        <OutcomeResults
          onopen={openOpinion}
          snapshot={counters}
          opinionsById={presentation.statements}
          {candidate}
          outcome={outcome.value}
          {summary}
        />
      </AnalysisReportSection>
    {/if}
  {/each}
{/if}

{#if section === "statements" || (summary && !groups.length)}
  {#snippet results(visible: readonly PolisOpinion[])}
    <div class="grid min-w-0 gap-2">
      {#if voteTotals}<VoteLegend />{/if}
      {#each visible as opinion (opinion.id)}
        <div class="min-w-0" animate:reorderResult in:revealResult>
          {#if voteTotals}
            <OpinionResult
              onopen={openOpinion}
              {opinion}
              {groups}
              total={voteTotals.participantCount}
              showCounts={!groups.length}
            />
          {:else}
            <article
              class="rounded-lg border border-sky-lighter bg-sky-white p-3"
            >
              {#snippet body(text: string, actions?: Snippet)}
                {#if opinion.identity.kind !== "redacted"}
                  <StatementCardHeader
                    identity={opinion.identity}
                    edited={opinion.edited}
                    {actions}
                  />
                {/if}
                <p class="text-statement text-ink-base">{text}</p>
              {/snippet}
              {@render readOpinion(
                opinion,
                body,
                (selected) => (selection = selected),
              )}
            </article>
          {/if}
        </div>
      {/each}
    </div>
  {/snippet}
  <AnalysisReportSection
    headingId={sectionHeading("statements")}
    title={summary && voteTotals
      ? m.mapping_report_voting_title()
      : m.prioritization_analysis_statements()}
    action={summary && opinions.length
      ? {
          kind: "view-more",
          sectionLabel: m.prioritization_analysis_statements(),
          onselect: () => {
            onview("statements");
          },
        }
      : undefined}
  >
    {#if !opinions.length}
      <p class="text-sm text-ink-base">{m.mapping_report_no_statements()}</p>
    {:else if summary}
      {@render results(summaryOpinions)}
    {:else}
      <MappingOpinionList
        {opinions}
        hasSnapshot={counters !== undefined}
        children={results}
      />
    {/if}
  </AnalysisReportSection>
{/if}

{#if selection && "target" in selection}
  <AbuseReportDialog
    {...selection}
    available={selection.target.kind === "opinion" &&
      presentation.readings?.has(selection.target.opinionSlugId) === true}
    fallbackId={headingId}
    onclose={() => (selection = undefined)}
  />
{:else if selection && counters}
  <OpinionResultDialog
    {selection}
    opinionsById={presentation.statements}
    {groups}
    total={counters.participantCount}
    {participant}
    {headingId}
    {readOpinion}
    reportAvailable={presentation.readings?.has(selection.id)}
    onclose={() => (selection = undefined)}
  />
{/if}
