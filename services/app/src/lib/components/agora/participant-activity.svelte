<script lang="ts">
  import { createQuery, skipToken } from "@tanstack/svelte-query";
  import { onMount } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import {
    type CreatedProjectConversation,
    selectPublicComparisonItemAuthors,
    setupPrioritizationMethod,
  } from "#lib/api/agora/conversation-setup.js";
  import { editorContent } from "#lib/api/agora/draft-authoring.js";
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import type { PrioritizationPreviewInput } from "#lib/api/agora/projects.js";
  import { safeReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import { participantConversationHref } from "$logic/agora/participant-paths.js";
  import {
    pluralVotingMappingIds,
    rankingSourceChoices,
  } from "$logic/agora/plural-voting.js";
  import {
    publishedMappingStatements,
    servedMappingSolution,
  } from "$logic/agora/polis-analysis.js";
  import { hasPrioritizationResultItems } from "$logic/agora/prioritization-analysis.js";
  import {
    type QvAllocationRow,
    restoreQvRows,
    submittedQvBallot,
  } from "$logic/agora/qv-allocation.js";
  import type {
    StatementIdentity,
    StatementParticipant,
  } from "$logic/agora/statement-identity.js";
  import { parseAuthorTimestamp } from "$logic/shared/relative-time.js";
  import { getStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import type { NormalizedUserRichText } from "../../../../../shared/src/richText.js";
  import { createParticipantActionTrigger } from "./participant-action-trigger.js";
  import ParticipantActivityLayout from "./participant-activity-layout.svelte";
  import { prioritizationReport } from "./participant-activity-report.js";
  import ParticipantActivityReport from "./participant-activity-report.svelte";
  import ParticipantActivityTabs from "./participant-activity-tabs.svelte";
  import ParticipantComparisonVoting from "./participant-comparison-voting.svelte";
  import type { ParticipantCounts } from "./participant-count-details.js";
  import ParticipantGathering from "./participant-gathering.svelte";
  import ParticipantMappingOpinions from "./participant-mapping-opinions.svelte";
  import ParticipantQv from "./participant-qv.svelte";
  import ParticipantReportSurveyActions from "./participant-report-survey-actions.svelte";
  import ParticipantStatementComposer from "./participant-statement-composer.svelte";
  import ParticipantSurvey from "./participant-survey.svelte";
  import type { ParticipantSurveyNavigation } from "./participant-survey-navigation.js";
  import {
    pinnedQuestion,
    type ResolveRankingSource,
  } from "./ranking-source-navigation.js";
  import type {
    BeginParticipantSurvey,
    ComparisonVotingHandle,
    LocalStatementSubmission,
    ObserveReportFrame,
    ParticipantActivityTab as Tab,
    ParticipantBallotFilters,
    ReadReportFrame,
    StatementComposerHandle,
  } from "./view-types.js";

  let {
    project,
    conversation,
  }: { project: ParticipantProject; conversation: CreatedProjectConversation } =
    $props();
  const context = getWorkspaceProjects();
  const workspace = context.projects;
  const uid = $props.id();
  const setup = $derived(conversation.setup);
  const method = $derived(setupPrioritizationMethod(setup));
  const open = $derived(conversation.status === "open");
  const statements = $derived(
    editorContent({ source: setup, seedIds: conversation.seedIds }).statements,
  );
  const linkedGathering = $derived(
    conversation.linkedSourceAtPublish?.conversationType === "gathering",
  );
  // The workspace keys this component by participant session. Keep its writes
  // bound to that owner rather than looking up a later account's ballot map.
  const { participantSession, participationHistory } = context;
  onMount(() => {
    participationHistory.record({
      projectSlug: project.projectSlug,
      conversationId: conversation.id,
    });
  });
  const { qvBallots } = participantSession;
  function recordParticipation(scope: "activity" | "project" = "activity") {
    participationHistory.record({
      projectSlug: project.projectSlug,
      ...(scope === "activity" ? { conversationId: conversation.id } : {}),
      participated: true,
    });
  }
  const ballotKey = $derived(`${conversation.projectSlug}/${conversation.id}`);
  const savedBallot = $derived(qvBallots.get(ballotKey));
  const ballotRows = $derived(
    restoreQvRows({ items: statements, ballot: savedBallot }),
  );
  function saveBallot(rows: readonly QvAllocationRow[]) {
    qvBallots.set(ballotKey, submittedQvBallot(rows));
    recordParticipation();
  }
  function withdrawBallot() {
    qvBallots.delete(ballotKey);
  }
  const composerMethod = $derived(
    !open
      ? undefined
      : setup.conversationType === "polis" && setup.allowNewOpinions
        ? "polis"
        : setup.conversationType === "prioritizing" &&
            setup.prioritizationType === "comparisons" &&
            !linkedGathering &&
            setup.allowParticipantStatements
          ? "comparisons"
          : undefined,
  );
  const draftSession = getStatementDraftSession();
  const draftIdentity = $derived(draftSession.identity);
  const composerIdentity = $derived(
    draftIdentity === "pending" || draftIdentity === "changed"
      ? undefined
      : draftIdentity,
  );
  let composer = $state.raw<StatementComposerHandle>();
  const composerOpen = $derived(composer?.isOpen() ?? false);
  let composerTrigger = $state.raw<HTMLElement | null>(null);
  function openComposer(trigger: HTMLButtonElement) {
    const resume = () => composer?.begin();
    if (allowParticipation(trigger, resume)) resume();
  }
  const isPolis = $derived(setup.conversationType === "polis");
  const polis = $derived(
    isPolis ? workspace.getParticipantPolisAnalysis(conversation) : undefined,
  );
  const sampleParticipation = $derived(
    workspace.getParticipantMappingSample({
      conversation,
      userId: participantSession.owner.userId,
    }),
  );
  const history = $derived(conversation.publicPolisModerationHistory ?? []);
  const isComparison = $derived(
    setup.conversationType === "prioritizing" &&
      setup.prioritizationType === "comparisons",
  );
  const comparisonAuthors = $derived(
    selectPublicComparisonItemAuthors({ conversation }),
  );
  const comparisonItems = $derived(
    statements.map((item) => {
      const author =
        comparisonAuthors && Object.hasOwn(comparisonAuthors, item.id)
          ? comparisonAuthors[item.id]
          : undefined;
      return {
        ...item,
        identity: {
          kind:
            conversation.linkedSourceAtPublish ||
            conversation.linkedConversation
              ? "configured"
              : "seed",
          credit: author && {
            username: author.username,
            timestamp: parseAuthorTimestamp(author.createdAt),
          },
        } satisfies StatementIdentity,
      };
    }),
  );
  let filterOpen = $state(false);
  const defaultView = $derived<Tab>(
    (open || setup.conversationType === "gathering") &&
      page.url.searchParams.get("tab") !== "analysis"
      ? "participate"
      : "analysis",
  );
  let view = $derived<Tab | "personalRanking">(defaultView);
  snapshot({
    id: "participant-activity-view",
    capture: () => view,
    restore: (saved: typeof view) => (view = saved),
    reset: () => {
      // The survey opens a shallow entry over the current tab.
      if (!page.shallow) view = defaultView;
    },
  });
  const tab = $derived(view === "personalRanking" ? "analysis" : view);
  let comparisonVoting = $state.raw<ComparisonVotingHandle>();
  const personalRanking = $derived(
    comparisonVoting?.getPersonalRanking() ?? [],
  );
  let readReportFrame = $state.raw<ReadReportFrame>();
  const observeReportFrame: ObserveReportFrame = (read) => {
    readReportFrame = read;
    return () => {
      if (readReportFrame === read) readReportFrame = undefined;
    };
  };
  const analysisSample = $derived.by(() => {
    if (
      setup.conversationType !== "prioritizing" ||
      workspace.status.kind !== "ready"
    )
      return undefined;
    const linkedSourceId = conversation.linkedConversation?.sourceId;
    const mappingIds = new Set(
      setup.prioritizationType === "qv"
        ? pluralVotingMappingIds({
            config: setup.rankingConfig,
            linkedSourceId,
          })
        : [],
    );
    const input: PrioritizationPreviewInput = {
      items: statements,
      audience: "participant",
      conversation,
      ...(setup.prioritizationType === "qv"
        ? {
            method: setup.prioritizationType,
            allowOpposition: setup.allowOpposition,
            rankingSources: rankingSourceChoices({
              linkedSourceId,
              projectSurvey: project.survey,
              activitySurvey: conversation.settings?.activitySurvey,
              projectSources: mappingIds.size
                ? workspace
                    .getParticipantConversations(project.projectSlug)
                    .filter(
                      (row) =>
                        row.setup.conversationType === "polis" &&
                        mappingIds.has(row.id.toLowerCase()),
                    )
                    .map((row) => {
                      const mappingSolution = servedMappingSolution({
                        analysis: workspace.getParticipantPolisAnalysis(row),
                        preferred:
                          "seedIds" in row
                            ? row.settings?.preferredOpinionGroupCount
                            : undefined,
                      });
                      return {
                        id: row.id,
                        title: row.setup.title,
                        hideSourceDetails: row.settings?.isIndexed === false,
                        conversationType: row.setup.conversationType,
                        mappingSolution,
                        activitySurvey:
                          "seedIds" in row
                            ? row.settings?.activitySurvey
                            : undefined,
                        noMappingGroups: mappingSolution ? undefined : true,
                      };
                    })
                : [],
            }),
          }
        : { method: setup.comparisonMethod }),
    };
    if (
      input.method !== "qv" &&
      !hasPrioritizationResultItems({
        method: input.method,
        itemCount: statements.length,
      })
    )
      return undefined;
    return workspace.status.api.previewPrioritizationAnalysis?.(input);
  });
  const report = $derived(
    isPolis
      ? {
          kind: "polis" as const,
          data: polis,
          preferredOpinionGroupCount:
            conversation.settings?.preferredOpinionGroupCount ?? undefined,
        }
      : prioritizationReport({
          method,
          allowOpposition:
            setup.conversationType === "prioritizing" &&
            setup.prioritizationType === "qv" &&
            setup.allowOpposition,
          data: analysisSample,
        }),
  );
  const comparison = $derived(
    report?.kind === "prioritizing" && "current" in report.data
      ? report.data
      : undefined,
  );
  const reportCounts = $derived.by(() => {
    const displayed = tab === "analysis" ? readReportFrame?.() : undefined;
    if (polis)
      return {
        kind: "mapping",
        displayed:
          displayed && "voteCount" in displayed ? displayed : polis.current,
        latest: polis.current,
      } satisfies ParticipantCounts;
    if (comparison)
      return {
        kind: "comparisons",
        displayed:
          displayed && "communityRanking" in displayed
            ? displayed
            : comparison.current,
        latest: comparison.current,
      } satisfies ParticipantCounts;
    return undefined;
  });
  const barCounts = $derived.by((): ParticipantCounts => {
    if (method === "qv") {
      if (open)
        return {
          kind: "qv",
          open,
          participantCount: Number(savedBallot !== undefined),
        };
      return report?.kind === "prioritizing" &&
        report.data.method === "qv" &&
        report.data.tally
        ? {
            kind: "qv",
            open,
            participantCount: report.data.tally.participantCount,
          }
        : { kind: "unavailable" };
    }
    return reportCounts ?? { kind: "unavailable" };
  });
  // Only the feed grows immediately. Adding a statement never rebuilds an
  // already offered deck, comparison set, or published analysis frame.
  let submissions = $state.raw<readonly LocalStatementSubmission[]>([]);
  const profile = createQuery(() => {
    const { userId, readUsername } = participantSession.owner;
    return {
      queryKey: ["participant-username", userId],
      enabled:
        !!readUsername &&
        (isPolis || isComparison) &&
        (composerOpen || submissions.length > 0),
      queryFn: readUsername ? ({ signal }) => readUsername(signal) : skipToken,
      ...safeReadRetry,
      staleTime: 30_000,
      gcTime: 0,
    };
  });
  const submissionUsername = $derived(
    participantSession.owner.userId !== undefined
      ? profile.data
      : workspace.mockParticipantUsername,
  );
  const submissionAuthor = $derived<StatementParticipant>(
    submissionUsername?.trim()
      ? { username: submissionUsername }
      : {
          label:
            participantSession.owner.accountStatus === "guest"
              ? "guest"
              : participantSession.owner.accountStatus === "signed-in"
                ? "you"
                : "anonymous",
        },
  );
  // A slow profile read must not delay submission. If a public username
  // arrives later, enrich this session's own fallback bylines, not other rows.
  const displayedSubmissions = $derived.by(() => {
    const participant = submissionAuthor;
    if (!("username" in participant)) return submissions;
    return submissions.map((item) =>
      "username" in item.identity.participant
        ? item
        : { ...item, identity: { ...item.identity, participant } },
    );
  });
  // The participant's sample changes never rewrite a published analysis frame.
  const removedSampleOpinions = new SvelteSet<string>();
  const publishedOpinions = $derived(
    publishedMappingStatements({
      statements,
      opinions: polis?.current.opinions,
      // Mapping can only link to Gathering; older publications may have
      // the link but no captured source snapshot.
      linkedGathering:
        linkedGathering || conversation.linkedConversation !== undefined,
    }).filter((item) => !removedSampleOpinions.has(item.id)),
  );
  const opinionCount = $derived(
    tab === "participate"
      ? (isPolis ? publishedOpinions.length : statements.length) +
          submissions.length
      : reportCounts?.kind === "mapping"
        ? reportCounts.displayed.opinions.length
        : (reportCounts?.displayed.statementCount ?? statements.length),
  );

  // Shallow survey navigation can refresh the public project projection. The
  // same surveys must keep their flow identity so completion resumes its opener.
  const projectSlug = $derived(project.projectSlug);
  const conversationId = $derived(conversation.id);
  const projectSurvey = $derived(project.survey);
  const activitySurvey = $derived(conversation.settings?.activitySurvey);
  const resolveSource: ResolveRankingSource = (source) => {
    const origin =
      "conversationId" in source
        ? workspace.getParticipantConversation({
            projectSlug,
            conversationId: source.conversationId,
          })
        : conversation;
    if (
      !origin ||
      ("conversationId" in source &&
        (origin.setup.conversationType !== "polis" ||
          origin.settings?.isIndexed === false))
    )
      return undefined;
    if (source.kind === "mapping") {
      if (!workspace.getParticipantPolisAnalysis(origin)) return undefined;
      return {
        kind: "link",
        href: `${participantConversationHref({ projectSlug, conversationId: origin.id })}?tab=analysis`,
      };
    }
    if (
      source.kind === "linkedMappingSurvey" &&
      origin.id !== conversation.linkedConversation?.sourceId
    )
      return undefined;
    const question = pinnedQuestion({
      survey:
        source.kind === "projectSurvey"
          ? projectSurvey
          : origin.settings?.activitySurvey,
      pin: source,
    });
    if (!question) return undefined;
    return {
      kind: "answer",
      get selected() {
        // The list needs only to know that the source is readable. Resolve
        // the private response only after the viewer opens that question.
        const ids = surveyFlow.savedChoice({
          scope: source.kind === "projectSurvey" ? "project" : "activity",
          originId: origin.id,
          questionId: source.questionId,
          version: source.version,
        });
        if (!ids?.length) return ids;
        const option = question.options.find((o) => o.id === ids[0]);
        return option ? [option.label] : undefined;
      },
    };
  };
  const surveyFlow = $derived(
    participantSession.surveys({
      project: { projectSlug, survey: projectSurvey },
      conversation: { id: conversationId, settings: { activitySurvey } },
      onAnswerSaved: recordParticipation,
    }),
  );
  const surveyRequired = $derived(open && surveyFlow.required);
  const step = $derived(
    participantSession.nextStep({
      mode: conversation.settings?.authentication ?? project.authentication,
      projectSlug,
      conversationId,
      projectEmailUpdates: project.emailUpdates,
      activityEmailUpdates: conversation.settings?.emailUpdates,
      surveyRequired,
    }),
  );
  const onboardingRequired = $derived(open && step.kind !== "ready");
  const participantSurveyRoute: ParticipantSurveyNavigation = {
    get entry() {
      return page.state.participantSurveyVisit;
    },
    async enter({ marker, replace }) {
      await goto((page.shallow?.url ?? page.url).href, {
        state: { ...page.state, participantSurveyVisit: marker },
        shallow: true,
        replace,
      });
    },
    back(steps) {
      window.history.go(-steps);
    },
  };
  const composerDisabled = $derived(
    !onboardingRequired && composerIdentity === undefined,
  );
  const hasSavedAnswers = $derived(surveyFlow.hasSavedAnswers);
  const showSurveyActions = $derived(surveyRequired || hasSavedAnswers);
  let surveyDialog = $state.raw<{
    begin: BeginParticipantSurvey;
    beginSummary: (options: { trigger: HTMLElement }) => Promise<void>;
  }>();
  const actionTrigger = createParticipantActionTrigger();
  function allowParticipation(
    trigger?: HTMLElement | null,
    resume?: () => void,
  ) {
    if (!open) return false;
    if (!onboardingRequired) return true;
    void surveyDialog?.begin({
      resume,
      trigger: actionTrigger.take(trigger),
    });
    return false;
  }
  function focusAfterSurvey() {
    return document
      .getElementById(uid)
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  }

  function submit(content: NormalizedUserRichText) {
    if (!composerMethod || onboardingRequired || !composerIdentity)
      return false;
    const id = crypto.randomUUID();
    submissions = [
      ...submissions,
      {
        id,
        identity: {
          kind: "submitted",
          participant: submissionAuthor,
          createdAt: Date.now(),
        },
        ...content,
      },
    ];
    recordParticipation();
    showSuccessToast({
      id: `statement-added-${id}`,
      message: m.participant_statement_submitted(),
    });
    return true;
  }
  function editSubmission({
    id,
    html,
    content,
  }: {
    id: string;
    html: string;
    content: NormalizedUserRichText;
  }) {
    if (
      !open ||
      onboardingRequired ||
      !submissions.some((item) => item.id === id && item.html === html)
    )
      return false;
    submissions = submissions.map((item) =>
      item.id === id ? { ...item, ...content, edited: true } : item,
    );
    recordParticipation();
    return true;
  }
  function deleteStatement(id: string) {
    if (submissions.some((item) => item.id === id)) {
      submissions = submissions.filter((item) => item.id !== id);
      return true;
    }
    if (
      !isPolis ||
      !sampleParticipation?.authoredOpinionIds.has(id) ||
      !publishedOpinions.some(
        (item) => item.id === id && item.identity.kind === "submitted",
      )
    )
      return false;
    removedSampleOpinions.add(id);
    return true;
  }
  const shareActivityHref = $derived(
    setup.conversationType === "polis" && setup.display === "feed" && open
      ? workspace.participantShareHref({
          projectSlug: project.projectSlug,
          conversationId: conversation.id,
          source: "participant",
        })
      : undefined,
  );
  // The resolver shares the immutable public example, not tab-local changes.
  // Only link IDs whose wording and identity match its published sample.
  const shareableOpinions = $derived(
    new Map(polis?.current.opinions.map((item) => [item.id, item.text])),
  );
  const votingPaused = $derived(
    tab !== "participate" || (composerMethod !== undefined && composerOpen),
  );
</script>

<svelte:head><title>{setup.title} · Agora</title></svelte:head>

{#snippet surveyActions(headingId: string)}
  <ParticipantReportSurveyActions
    {headingId}
    id={`${uid}-survey-actions`}
    required={surveyRequired}
    saved={hasSavedAnswers}
    review={surveyDialog?.beginSummary}
    begin={surveyDialog?.begin}
  />
{/snippet}

<ParticipantActivityLayout
  id={uid}
  {project}
  emailPreferences={participantSession.emailPreferences}
  {conversationId}
  title={setup.title}
  description={setup.description}
  status={conversation.status}
  activity={setup.conversationType === "prioritizing"
    ? { kind: setup.conversationType, method }
    : { kind: setup.conversationType }}
  creditsSource="participant-header"
  capture={(event: MouseEvent) => {
    actionTrigger.capture(onboardingRequired ? event : undefined);
  }}
>
  <ParticipantSurvey
    bind:this={surveyDialog}
    navigation={participantSurveyRoute}
    flow={surveyFlow}
    activityOpen={open}
    {step}
    onverified={participantSession.confirmMockVerification}
    focusAfterFinish={() =>
      document
        .getElementById(`${uid}-survey-actions`)
        ?.querySelector("button") ?? focusAfterSurvey()}
  />
  {#if setup.conversationType === "gathering"}
    <section aria-label={m.app_nav_participate()} class="min-w-0">
      <ParticipantGathering
        bind:tab={() => tab, (next: Tab) => (view = next)}
        {conversation}
        {allowParticipation}
        onResponseSaved={recordParticipation}
        hasConfiguredSurvey={(projectSurvey?.questions.length ?? 0) +
          (activitySurvey?.questions.length ?? 0) >
          0}
        surveyActions={showSurveyActions ? surveyActions : undefined}
        participantResponses={workspace.getPublicGatheringParticipantResponses(
          conversation,
        )}
        gathering={participantSession.gathering}
      />
    </section>
  {:else}
    <ParticipantActivityTabs
      {tab}
      mapping={isPolis
        ? {
            showPersonalFilters:
              participantSession.owner.userId !== undefined ||
              sampleParticipation !== undefined,
            moderatedCount: history.length,
          }
        : undefined}
      statementCount={opinionCount}
      ontab={(next: Tab) => {
        if (next === tab) return;
        if (composerOpen) composer?.requestClose(() => (view = next));
        else view = next;
      }}
      destination={{ projectSlug, conversationId }}
      counts={barCounts}
      bind:filterOpen
      bind:composerTrigger
      add={composerMethod
        ? {
            open: openComposer,
            disabled: composerDisabled,
            busy: composerDisabled && draftIdentity === "pending",
          }
        : undefined}
    >
      {#snippet participate(filters: ParticipantBallotFilters)}
        {#if setup.conversationType === "prioritizing" && setup.prioritizationType === "qv"}
          {#key open}
            <ParticipantQv
              rows={ballotRows}
              submitted={savedBallot !== undefined}
              onsave={saveBallot}
              onwithdraw={withdrawBallot}
              linkedResponses={linkedGathering}
              {open}
              {allowParticipation}
              allowOpposition={setup.allowOpposition}
            />
          {/key}
        {:else if setup.conversationType === "polis"}
          <ParticipantMappingOpinions
            published={publishedOpinions}
            localSubmissions={displayedSubmissions}
            {editSubmission}
            deleteOpinion={deleteStatement}
            focusFallback={focusAfterSurvey}
            activityOpen={open}
            reportTarget={(id: string) =>
              context.getOpinionReportTarget({
                conversationId: conversation.id,
                opinionId: id,
              })}
            shareHref={(item: { id: string; content: string }) =>
              shareActivityHref &&
              shareableOpinions.get(item.id) === item.content
                ? shareActivityHref
                : undefined}
            {sampleParticipation}
            {history}
            filter={filters.opinion}
            display={setup.display}
            {allowParticipation}
            onVoteSaved={recordParticipation}
            {onboardingRequired}
            paused={!open || votingPaused}
          />
        {:else}
          <ParticipantComparisonVoting
            bind:this={comparisonVoting}
            completion={{
              title: m.participant_comparison_complete(),
              description: m.participant_comparison_review_hint(),
              action: comparison
                ? {
                    label: m.participant_comparison_view_my_ranking(),
                    onclick: () => (view = "personalRanking"),
                  }
                : undefined,
            }}
            method={setup.comparisonMethod}
            items={comparisonItems}
            paused={!open || votingPaused || filterOpen}
            participation={{
              kind: "participant",
              filter: filters.comparison,
              submissions: displayedSubmissions,
              editSubmission,
              deleteStatement,
              activityOpen: open,
              reportTarget: (id: string) =>
                workspace.status.kind === "ready"
                  ? workspace.status.api.getComparisonReportTarget?.({
                      conversationId: conversation.id,
                      itemId: id,
                    })
                  : undefined,
              focusFallback: focusAfterSurvey,
              linkedResponses: linkedGathering,
              onboardingRequired,
              allowParticipation,
              onRoundSaved: recordParticipation,
            }}
          />
        {/if}
      {/snippet}
      {#snippet analysis()}
        <ParticipantActivityReport
          {resolveSource}
          openPersonalRanking={view === "personalRanking"}
          {projectSurvey}
          exportConversation={conversation}
          {activitySurvey}
          status={conversation.status}
          {report}
          {personalRanking}
          personalQvAllocation={savedBallot ? ballotRows : []}
          {observeReportFrame}
          surveyActions={showSurveyActions ? surveyActions : undefined}
        />
      {/snippet}
    </ParticipantActivityTabs>
    {#if composerMethod && composerIdentity}
      <!-- Keep the draft with this activity, not the selected tab. -->
      <ParticipantStatementComposer
        method={composerMethod}
        bind:this={composer}
        draftScope={typeof composerIdentity === "object"
          ? { owner: composerIdentity, conversationId }
          : composerIdentity}
        focusTarget={() => composerTrigger ?? undefined}
        onsubmit={submit}
      />
    {/if}
  {/if}
</ParticipantActivityLayout>
