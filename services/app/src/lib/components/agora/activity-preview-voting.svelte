<script lang="ts">
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import {
    personalQvRanking,
    type QvRankingOptions,
  } from "$logic/agora/prioritization-analysis.js";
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
  import { showSuccessToast } from "$ui/shared/toast.js";

  import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import type { NormalizedUserRichText } from "../../../../../shared/src/richText.js";
  import type {
    ActivityPreviewInput,
    PreviewStatement,
  } from "./activity-preview-input.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import { prioritizationReport } from "./participant-activity-report.js";
  import ParticipantActivityReport from "./participant-activity-report.svelte";
  import ParticipantActivityTabs from "./participant-activity-tabs.svelte";
  import ParticipantComparisonVoting from "./participant-comparison-voting.svelte";
  import {
    type ParticipantCounts,
    type ParticipantReportHandle,
    reportStatementCount,
  } from "./participant-count-details.js";
  import ParticipantMappingOpinions from "./participant-mapping-opinions.svelte";
  import type { EditLocalStatement } from "./participant-opinion-action.js";
  import ParticipantQv from "./participant-qv.svelte";
  import ParticipantStatementComposer from "./participant-statement-composer.svelte";
  import PreviewAnalysisRead from "./preview-analysis-read.svelte";
  import { createPreviewAnalysisReads } from "./preview-analysis-reads.js";
  import {
    previewReportFrame,
    type ReadPreviewAnalysis,
  } from "./preview-report-input.js";
  import PublishedPreviewReport from "./published-preview-report.svelte";
  import type {
    ComparisonVotingHandle,
    LocalStatementSubmission,
    ParticipantBallotFilters,
    StatementComposerHandle,
  } from "./view-types.js";

  let {
    participation,
    readAnalysis,
    restriction,
    preferredOpinionGroupCount,
    preModerationEnabled,
    rankingOptions,
    showQvCreditBalance,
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
    exportAction,
  }: {
    participation: Exclude<ParticipationSettings, { kind: "gathering" }>;
    preModerationEnabled: boolean;
    readAnalysis?: ReadPreviewAnalysis;
    restriction: Extract<
      ActivityPreviewInput["activity"],
      { kind: "voting" }
    >["restriction"];
    preferredOpinionGroupCount: number | undefined;
    rankingOptions: QvRankingOptions | undefined;
    showQvCreditBalance: boolean;
    participationMode: ParticipationMode;
    statements: PreviewStatement[];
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
    exportAction?: Snippet;
  } = $props();
  let view = $state<"participate" | "analysis" | "personalRanking">(
    "participate",
  );
  const tab = $derived(view === "personalRanking" ? "analysis" : view);
  const reads = $derived(
    readAnalysis && createPreviewAnalysisReads(readAnalysis),
  );
  const previewAnalysis = $derived(
    reads?.voting ??
      (restriction && { kind: "restricted" as const, reason: restriction }),
  );
  let submissions = $state.raw<readonly LocalStatementSubmission[]>([]);
  let ballot = $state.raw<SubmittedQvBallot>();
  const ballotRows = $derived(restoreQvRows({ items: statements, ballot }));
  const published = $derived(
    statements.map((item, index) => ({
      ...item,
      identity:
        item.identity ??
        ({
          // Published comparisons can append participant statements to the
          // staged items. Their position is not evidence of seed or linked origin.
          kind:
            manualStatementCount === undefined ||
            (participation.kind === "prioritizing" && readAnalysis)
              ? "configured"
              : index >= statements.length - manualStatementCount
                ? "seed"
                : "linked",
        } satisfies StatementIdentity),
    })),
  );
  const report = $derived(
    participation.kind === "polis"
      ? { kind: "polis" as const, data: undefined, preferredOpinionGroupCount }
      : prioritizationReport({
          method: participation.method,
          allowOpposition: participation.allowOpposition,
          rankingOptions,
        }),
  );
  let comparisonVoting = $state.raw<ComparisonVotingHandle>();
  let publishedReport = $state.raw<ParticipantReportHandle>();
  const counts = $derived.by((): ParticipantCounts => {
    if (reads) {
      if (!previewAnalysis) return { kind: "unavailable" };
      const displayed =
        tab === "analysis"
          ? publishedReport?.displayedCounts()
          : previewReportFrame({ analysis: previewAnalysis }).counts;
      return displayed ?? { kind: "unavailable" };
    }
    if (
      !closed &&
      participation.kind === "prioritizing" &&
      participation.method === "qv"
    )
      return {
        kind: "qv",
        open: true,
        participantCount: Number(ballot !== undefined),
      };
    return { kind: "unavailable" };
  });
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
        : composerMethod === "comparisons"
          ? { label: "you" }
          : { username: "preview_participant" };
    submissions = [
      ...submissions,
      {
        ...content,
        id: crypto.randomUUID(),
        pendingReview: preModerationEnabled,
        identity: { kind: "submitted", participant, createdAt: Date.now() },
      },
    ];
    if (preModerationEnabled)
      showSuccessToast({
        id: `${activityId}-review`,
        message: m.submission_sent(),
      });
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
  function changeView(next: typeof view) {
    if (tab === "participate" && next !== "participate") reads?.reopen();
    view = next;
  }
</script>

<ParticipantActivityTabs
  {tab}
  mapping={participation.kind === "polis"
    ? {
        showPersonalFilters: statements.length > 0 || submissions.length > 0,
        moderatedCount: 0,
      }
    : undefined}
  statementCount={tab === "participate"
    ? statements.length +
      submissions.filter(({ pendingReview }) => !pendingReview).length
    : (reportStatementCount(counts) ?? statements.length)}
  {counts}
  ontab={(next: typeof tab) => {
    if (next === tab) return;
    if (composer?.isOpen())
      composer.requestClose(() => {
        changeView(next);
      });
    else changeView(next);
  }}
  bind:filterOpen
  bind:composerTrigger={trigger}
  add={composerMethod ? { open: openComposer } : undefined}
>
  {#snippet analysis()}
    {#if previewAnalysis}
      <PublishedPreviewReport
        bind:this={publishedReport}
        {reads}
        analysis={previewAnalysis}
        method={participation.kind === "polis"
          ? "mapping"
          : participation.method === "qv"
            ? "qv"
            : "comparisons"}
        {closed}
        personal={participation.kind === "prioritizing" &&
        participation.method === "qv"
          ? personalQvRanking(ballot ? ballotRows : [])
          : (comparisonVoting?.getPersonalRanking() ?? [])}
        showPersonal={view === "personalRanking"}
        {surveyActions}
        {exportAction}
      />
    {:else if reads}
      <PreviewAnalysisRead {reads} />
    {:else}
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
        {exportAction}
      />
    {/if}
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
        votingPresentation={participation.votingPresentation}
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
        showCreditBalance={showQvCreditBalance}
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
            onclick: () => {
              changeView("personalRanking");
            },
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
    approvalRequired={preModerationEnabled}
    onsubmit={submit}
    focusTarget={() => trigger ?? undefined}
  />
{/if}
