<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import type { QvRankingOptions } from "$logic/agora/prioritization-analysis.js";
  import {
    type QvAllocationRow,
    restoreQvRows,
    type SubmittedQvBallot,
    submittedQvBallot,
  } from "$logic/agora/qv-allocation.js";
  import type {
    StatementIdentity,
    StatementParticipant,
  } from "$logic/agora/statement-identity.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";

  import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import type { NormalizedUserRichText } from "../../../../../shared/src/richText.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import { prioritizationReport } from "./participant-activity-report.js";
  import ParticipantActivityReport from "./participant-activity-report.svelte";
  import ParticipantActivityTabs from "./participant-activity-tabs.svelte";
  import ParticipantComparisonVoting from "./participant-comparison-voting.svelte";
  import ParticipantMappingOpinions from "./participant-mapping-opinions.svelte";
  import type { EditLocalStatement } from "./participant-opinion-action.js";
  import ParticipantQv from "./participant-qv.svelte";
  import ParticipantStatementComposer from "./participant-statement-composer.svelte";
  import type {
    ComparisonVotingHandle,
    LocalStatementSubmission,
    ParticipantBallotFilters,
    StatementComposerHandle,
  } from "./view-types.js";

  let {
    participation,
    rankingOptions,
    participationMode,
    statements,
    manualStatementCount,
    closed,
    linkedGathering,
    allowParticipation,
    onboardingRequired,
    activityId,
    projectSurvey,
    activitySurvey,
    surveyActions,
  }: {
    participation: Exclude<ParticipationSettings, { kind: "gathering" }>;
    rankingOptions: QvRankingOptions | undefined;
    participationMode: ParticipationMode;
    statements: AuthoringContent["statements"];
    manualStatementCount: number | undefined;
    closed: boolean;
    linkedGathering: boolean;
    allowParticipation: (
      trigger?: HTMLElement | null,
      resume?: () => void,
    ) => boolean;
    onboardingRequired: boolean;
    activityId: string;
    projectSurvey: ProjectSurvey | undefined;
    activitySurvey: ProjectSurvey | undefined;
    surveyActions: Snippet<[string]> | undefined;
  } = $props();
  let view = $state<"participate" | "analysis" | "personalRanking">(
    "participate",
  );
  const tab = $derived(view === "personalRanking" ? "analysis" : view);
  let submissions = $state.raw<readonly LocalStatementSubmission[]>([]);
  let ballot = $state.raw<SubmittedQvBallot>();
  const ballotRows = $derived(restoreQvRows({ items: statements, ballot }));
  const published = $derived(
    statements.map((item, index) => ({
      ...item,
      identity: {
        kind:
          manualStatementCount === undefined
            ? "configured"
            : index >= statements.length - manualStatementCount
              ? "seed"
              : "linked",
      } satisfies StatementIdentity,
    })),
  );
  const report = $derived(
    participation.kind === "polis"
      ? { kind: "polis" as const, data: undefined }
      : prioritizationReport({
          method: participation.method,
          allowOpposition: participation.allowOpposition,
          rankingOptions,
        }),
  );
  let comparisonVoting = $state.raw<ComparisonVotingHandle>();
  const composerMethod = $derived.by(() => {
    if (closed) return undefined;
    if (participation.kind === "polis")
      return participation.allowNewOpinions ? "polis" : undefined;
    if (
      (participation.method === "bws" || participation.method === "pairwise") &&
      participation.allowParticipantStatements &&
      !linkedGathering
    )
      return "comparisons";
    return undefined;
  });
  let filterOpen = $state(false);
  let composer = $state.raw<StatementComposerHandle>();
  let trigger = $state.raw<HTMLElement | null>(null);
  const paused = $derived(
    closed || tab !== "participate" || !!composer?.isOpen() || filterOpen,
  );
  function openComposer(trigger: HTMLButtonElement) {
    const begin = () => composer?.begin();
    if (allowParticipation(trigger, begin)) begin();
  }
  function submit(content: NormalizedUserRichText) {
    if (!composerMethod || onboardingRequired) return false;
    const participant: StatementParticipant =
      participationMode === "guest"
        ? { label: "guest" }
        : { username: "preview_participant" };
    submissions = [
      ...submissions,
      {
        ...content,
        id: crypto.randomUUID(),
        identity: { kind: "submitted", participant, createdAt: Date.now() },
      },
    ];
    return true;
  }
  const editSubmission: EditLocalStatement = ({ id, html, content }) => {
    if (
      closed ||
      onboardingRequired ||
      !submissions.some((row) => row.id === id && row.html === html)
    )
      return false;
    submissions = submissions.map((row) =>
      row.id === id ? { ...row, ...content, edited: true } : row,
    );
    return true;
  };
  function remove(id: string) {
    if (closed || !submissions.some((row) => row.id === id)) return false;
    submissions = submissions.filter((row) => row.id !== id);
    return true;
  }
  function focusFallback() {
    return document
      .getElementById(activityId)
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  }
</script>

<ParticipantActivityTabs
  {tab}
  mapping={participation.kind === "polis"
    ? { showPersonalFilters: true, moderatedCount: 0 }
    : undefined}
  statementCount={statements.length +
    (tab === "participate" ? submissions.length : 0)}
  destination={undefined}
  counts={{ kind: "unavailable" }}
  ontab={(next: typeof tab) => {
    if (next === tab) return;
    if (composer?.isOpen()) composer.requestClose(() => (view = next));
    else view = next;
  }}
  bind:filterOpen
  bind:composerTrigger={trigger}
  add={composerMethod ? { open: openComposer } : undefined}
>
  {#snippet analysis()}
    <ParticipantActivityReport
      allowExternalLinks={false}
      {report}
      {projectSurvey}
      {activitySurvey}
      status={closed ? "closed" : "open"}
      personalRanking={comparisonVoting?.getPersonalRanking() ?? []}
      personalQvAllocation={ballot ? ballotRows : []}
      openPersonalRanking={view === "personalRanking"}
      {surveyActions}
    />
  {/snippet}
  {#snippet participate(filters: ParticipantBallotFilters)}
    {#if participation.kind === "polis"}
      <ParticipantMappingOpinions
        {published}
        localSubmissions={submissions}
        {editSubmission}
        deleteOpinion={remove}
        activityOpen={!closed}
        {focusFallback}
        filter={filters.opinion}
        display={participation.display}
        {paused}
        {onboardingRequired}
        {allowParticipation}
      />
    {:else if !participation.method}
      <p class="text-sm text-ink-light"
        >{m.prioritization_analysis_choose_method()}</p
      >
    {:else if participation.method === "qv" && !statements.length}
      <p class="text-sm text-ink-light">{m.authoring_no_content()}</p>
    {:else if participation.method === "qv"}
      <ParticipantQv
        rows={ballotRows}
        submitted={ballot !== undefined}
        onsave={(rows: readonly QvAllocationRow[]) =>
          (ballot = submittedQvBallot(rows))}
        onwithdraw={() => (ballot = undefined)}
        linkedResponses={linkedGathering}
        open={!closed}
        {allowParticipation}
        allowOpposition={participation.allowOpposition}
      />
    {:else}
      <ParticipantComparisonVoting
        allowExternalLinks={false}
        bind:this={comparisonVoting}
        method={participation.method}
        items={published}
        {paused}
        completion={{
          title: m.participant_comparison_complete(),
          description: m.participant_comparison_review_hint(),
          action: {
            label: m.participant_comparison_view_my_ranking(),
            onclick: () => (view = "personalRanking"),
          },
        }}
        participation={{
          kind: "participant",
          filter: filters.comparison,
          submissions,
          editSubmission,
          deleteStatement: remove,
          activityOpen: !closed,
          focusFallback,
          linkedResponses: linkedGathering,
          onboardingRequired,
          allowParticipation,
        }}
      >
        {#snippet emptyBallot()}
          {#if statements[0]}
            <PrioritizationItemContent
              content={statements[0].content}
              ballotPreview={participation.method}
            />
          {/if}
          <p class="text-sm text-ink-light">
            {statements.length
              ? m.authoring_preview_comparison_min()
              : m.authoring_no_content()}
          </p>
        {/snippet}
      </ParticipantComparisonVoting>
    {/if}
  {/snippet}
</ParticipantActivityTabs>

{#if composerMethod}
  <ParticipantStatementComposer
    bind:this={composer}
    method={composerMethod}
    draftScope="preview"
    onsubmit={submit}
    focusTarget={() => trigger ?? undefined}
  />
{/if}
