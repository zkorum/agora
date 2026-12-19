<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";

  import { createPracticeConversationExports } from "#lib/api/agora/practice/conversation-exports.js";
  import * as m from "#lib/paraglide/messages.js";
  import { createParticipantOnboarding } from "$state/agora/participant-onboarding.js";

  import ActivityPreviewGathering from "./activity-preview-gathering.svelte";
  import type { ActivityPreviewInput } from "./activity-preview-input.js";
  import ActivityPreviewVoting from "./activity-preview-voting.svelte";
  import ConversationExportDialog from "./conversation-export-dialog.svelte";
  import { createParticipantActionTrigger } from "./participant-action-trigger.js";
  import ParticipantActivityLayout from "./participant-activity-layout.svelte";
  import ParticipantReportSurveyActions from "./participant-report-survey-actions.svelte";
  import ParticipantSurvey from "./participant-survey.svelte";
  import type {
    ParticipantSurveyNavigation,
    ParticipantSurveyVisitMarker,
  } from "./participant-survey-navigation.js";
  import type { ReadPreviewAnalysis } from "./preview-report-input.js";
  import type { BeginParticipantSurvey } from "./view-types.js";

  let {
    project,
    title,
    description,
    activity,
    participationMode,
    preModerationEnabled,
    activitySurvey,
    activitySurveyDisplays,
    activityEmailUpdates,
    closed,
    dir,
    readAnalysis,
  }: ActivityPreviewInput & { readAnalysis?: ReadPreviewAnalysis } = $props();
  const id = $props.id();
  const onboarding = createParticipantOnboarding();
  const flow = $derived(
    onboarding.surveys({
      project: { projectSlug: project.projectSlug, survey: project.survey },
      conversation: { id, settings: { activitySurvey } },
    }),
  );
  const step = $derived(
    onboarding.nextStep({
      mode: participationMode,
      projectSlug: project.projectSlug,
      conversationId: id,
      projectEmailUpdates: project.emailUpdates,
      activityEmailUpdates,
      surveyRequired: flow.required,
    }),
  );
  const hasConfiguredSurvey = $derived(
    (project.survey?.questions.length ?? 0) +
      (activitySurvey?.questions.length ?? 0) >
      0,
  );
  const onboardingRequired = $derived(!closed && step.kind !== "ready");
  const surveyRequired = $derived(!closed && flow.required);
  const showSurveyActions = $derived(surveyRequired || flow.hasSavedAnswers);
  let surveyDialog = $state.raw<{
    begin: BeginParticipantSurvey;
    beginSummary: (options: { trigger: HTMLElement }) => Promise<void>;
  }>();
  // Browsing the demo never pushes or traverses a browser history entry.
  let visits = $state.raw<ParticipantSurveyVisitMarker[]>([]);
  const navigation: ParticipantSurveyNavigation = {
    get entry() {
      return visits.at(-1);
    },
    enter({ marker, replace }) {
      visits = [...(replace ? visits.slice(0, -1) : visits), marker];
    },
    back(steps) {
      visits = visits.slice(0, -steps);
    },
  };
  const actionTrigger = createParticipantActionTrigger();
  const previewCache = new QueryClient();
  const practiceExports = $derived(
    activity.kind !== "gathering" && activity.participation.kind === "polis"
      ? createPracticeConversationExports({
          conversationId: id,
          hasOpinions: activity.statements.length > 0,
        })
      : undefined,
  );
  function allowParticipation(
    trigger?: HTMLElement | null,
    resume?: () => void,
  ) {
    if (closed) return false;
    if (!onboardingRequired) return true;
    void surveyDialog?.begin({ trigger: actionTrigger.take(trigger), resume });
    return false;
  }
</script>

{#snippet surveyActions(headingId: string)}
  <ParticipantReportSurveyActions
    {headingId}
    id={`${id}-survey-actions`}
    required={surveyRequired}
    saved={flow.hasSavedAnswers}
    review={surveyDialog?.beginSummary}
    begin={surveyDialog?.begin}
  />
{/snippet}

<ParticipantActivityLayout
  {id}
  {project}
  emailPreferences={onboarding.emailPreferences}
  conversationId={id}
  title={title.trim() || m.project_workspace_activity_untitled()}
  {description}
  status={closed ? "closed" : "open"}
  activity={activity.participation}
  capture={(event: MouseEvent) => {
    actionTrigger.capture(onboardingRequired ? event : undefined);
  }}
>
  {#if activity.kind === "gathering"}
    <section aria-label={m.app_nav_participate()} class="min-w-0">
      <ActivityPreviewGathering
        {preModerationEnabled}
        participation={activity.participation}
        format={activity.format}
        collection={activity.collection}
        {readAnalysis}
        {closed}
        {allowParticipation}
        {hasConfiguredSurvey}
        surveyActions={showSurveyActions ? surveyActions : undefined}
      />
    </section>
  {:else}
    <ActivityPreviewVoting
      {preModerationEnabled}
      {readAnalysis}
      restriction={activity.restriction}
      preferredOpinionGroupCount={activity.preferredOpinionGroupCount}
      rankingOptions={activity.rankingOptions}
      showQvCreditBalance={activity.showQvCreditBalance}
      participation={activity.participation}
      {participationMode}
      statements={activity.statements}
      {closed}
      linkedGathering={activity.linkedGathering}
      manualStatementCount={activity.manualStatementCount}
      activityId={id}
      {allowParticipation}
      projectSurvey={project.survey}
      {activitySurvey}
      surveyActions={showSurveyActions ? surveyActions : undefined}
      {onboardingRequired}
    >
      {#snippet exportAction()}
        {#if practiceExports}
          <QueryClientProvider client={previewCache}>
            <ConversationExportDialog
              source={practiceExports}
              activityTitle={title}
            />
          </QueryClientProvider>
        {/if}
      {/snippet}
    </ActivityPreviewVoting>
  {/if}
  <ParticipantSurvey
    {activitySurveyDisplays}
    bind:this={surveyDialog}
    {flow}
    {dir}
    {navigation}
    activityOpen={!closed}
    {step}
    onverified={onboarding.confirmVerification}
    focusAfterFinish={() =>
      document
        .getElementById(`${id}-survey-actions`)
        ?.querySelector("button") ??
      document
        .getElementById(id)
        ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')}
  />
</ParticipantActivityLayout>
