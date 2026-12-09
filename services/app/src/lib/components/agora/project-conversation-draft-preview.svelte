<script lang="ts">
  import { replaceEqualDeep } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import type {
    GatheringAnalysisResponse,
    GatheringParticipantResponse,
  } from "#lib/api/gathering-analysis.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { rankingEditSummary } from "$components/agora/activity-edit-summary.js";
  import PolisAnalysis from "$components/agora/polis-analysis/polis-analysis.svelte";
  import {
    type ConversationEditorSettings,
    linkedParticipationSettings,
  } from "$logic/agora/conversation-settings.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import {
    type LinkedContributionReviewChange,
    linkedContributionReviews,
    type LinkedConversation,
    type LinkedConversationSource,
    type MappingGenerationStatus,
    selectedLinkedContributions,
    updateMappingStatementReview,
  } from "$logic/agora/linked-conversation.js";
  import {
    type RankingConfig,
    rankingConfigSchema,
    rankingSourceChoices,
    rawRankingConfig,
  } from "$logic/agora/plural-voting.js";
  import type { PolisAnalysis as PolisAnalysisData } from "$logic/agora/polis-analysis.js";
  import type { PrioritizationAnalysis } from "$logic/agora/prioritization-analysis.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import ConversationMethodPanel from "$ui/agora/conversation-method-panel.svelte";
  import ConversationSummaryPanel from "$ui/agora/conversation-summary-panel.svelte";
  import GatheringResponseFormatSummary from "$ui/agora/gathering-response-format-summary.svelte";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";
  import type { LinkedConversationCreditView } from "$ui/agora/view-types.js";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import Metrics from "$ui/shared/metrics.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import ActivityChangeReview from "./activity-change-review.svelte";
  import {
    type ActivityChangeReviewHandle,
    changedPluralVotingMappings,
  } from "./close-activity-selection.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import ConversationMethodGuide from "./conversation-method-guide.svelte";
  import type {
    ConversationSettingsTarget,
    SettingsField,
    WorkspaceTab,
  } from "./conversation-settings.js";
  import GatheringAnalysisReport from "./gathering-analysis-report.svelte";
  import GatheringResponseFormatEditor from "./gathering-response-format-editor.svelte";
  import GatheringResponseList from "./gathering-response-list.svelte";
  import LinkedContributionList from "./linked-contribution-list.svelte";
  import LinkedConversationPicker from "./linked-conversation-picker.svelte";
  import OpinionModerationFeed from "./opinion-moderation-feed.svelte";
  import PluralVotingEditor from "./plural-voting-editor.svelte";
  import PrioritizationAnalysisView from "./prioritization-analysis-view.svelte";
  import PrioritizationHelp from "./prioritization-help.svelte";
  import PrioritizationMethodGuide from "./prioritization-method-guide.svelte";
  import type { ResolveRankingSource } from "./ranking-source-navigation.js";
  import type { SampleOpinionReview } from "./sample-moderation-opinions.js";
  import SeedContentPanel from "./seed-content-panel.svelte";
  import SurveyResultsUnavailable from "./survey-results-unavailable.svelte";
  import { getWorkspaceTitleObserver } from "./workspace-page-header.js";

  let {
    settings,
    projectSurvey,
    resolveSource,
    dirty,
    onparticipation,
    onedit,
    section,
    polisAnalysis,
    exportAction,
    prioritizationAnalysis,
    gatheringParticipantResponses,
    linkedSources,
    projectSources,
    mappingGenerationStatus,
    publishedCredit,
    onlinkedconversation,
    getSampleOpinionReview,
    pending,
    status,
    content,
    onchange,
    nextActivity,
  }: {
    settings: ConversationEditorSettings;
    projectSurvey: ProjectSurvey | undefined;
    resolveSource?: ResolveRankingSource;
    dirty: boolean;
    onparticipation: (
      value: ConversationEditorSettings["participation"],
      closeMappingIds?: string[],
    ) => boolean;
    onedit: (target: ConversationSettingsTarget) => void;
    section: WorkspaceTab;
    polisAnalysis: PolisAnalysisData | undefined;
    exportAction: Snippet;
    prioritizationAnalysis: PrioritizationAnalysis | undefined;
    gatheringParticipantResponses: readonly GatheringParticipantResponse[];
    linkedSources: readonly LinkedConversationSource[];
    projectSources: readonly LinkedConversationSource[];
    mappingGenerationStatus: MappingGenerationStatus;
    publishedCredit: LinkedConversationCreditView | undefined;
    onlinkedconversation: (input: {
      link: LinkedConversation | undefined;
      participation: ConversationEditorSettings["participation"];
    }) => boolean;
    getSampleOpinionReview: () => SampleOpinionReview;
    pending: boolean;
    status: "draft" | "open" | "closed";
    content: AuthoringContent;
    onchange: (content: AuthoringContent) => boolean;
    nextActivity: Snippet;
  } = $props();
  const created = $derived(status !== "draft");
  const observeTitle = getWorkspaceTitleObserver();
  const configuredSurveyQuestions = $derived([
    ...(projectSurvey?.questions ?? []),
    ...(settings.settings?.activitySurvey?.questions ?? []),
  ]);
  const hasConfiguredSurvey = $derived(configuredSurveyQuestions.length > 0);
  const configLocked = $derived(created || pending);
  let failed = $state(false);
  let saveReview = $state.raw<ActivityChangeReviewHandle>();
  async function changeRanking(rankingConfig: RankingConfig) {
    const opening = settings;
    const participation = opening.participation;
    if (participation.kind !== "prioritizing" || participation.method !== "qv")
      return false;
    if (created) return stageParticipation({ ...participation, rankingConfig });
    const parsed = rankingConfigSchema.safeParse(rankingConfig);
    if (!parsed.success) {
      failed = true;
      return false;
    }
    const next = { ...participation, rankingConfig: parsed.data };
    const previous = participation.rankingConfig ?? rawRankingConfig();
    if (replaceEqualDeep(previous, next.rankingConfig) === previous)
      return true;
    const rows = rankingEditSummary({
      previous,
      next: next.rankingConfig,
      sourceChoices: rankingSourceChoices({
        projectSurvey,
        activitySurvey: settings.settings?.activitySurvey,
        projectSources,
        linkedSourceId: settings.linkedConversation?.sourceId,
      }),
    });
    if (!rows.length) {
      failed = true;
      return false;
    }
    const sources = changedPluralVotingMappings({
      linkedSourceId: settings.linkedConversation?.sourceId,
      previous,
      next: next.rankingConfig,
      sources: projectSources,
    });
    const closeMappingIds = await saveReview?.choose({ rows, sources });
    if (!closeMappingIds) return undefined;
    if (opening !== settings || pending) {
      failed = true;
      return false;
    }
    const saved = onparticipation(next, closeMappingIds);
    failed = !saved;
    return saved;
  }
  function stageParticipation(
    value: ConversationEditorSettings["participation"],
  ) {
    const saved = onparticipation(value);
    failed = !saved;
    return saved;
  }
  const kind = $derived(settings.participation.kind);
  function edit({ field, event }: { field: SettingsField; event: MouseEvent }) {
    onedit({
      field,
      opener:
        event.currentTarget instanceof HTMLElement
          ? event.currentTarget
          : undefined,
    });
  }
  type Display = "feed" | "deck";
  function selectDisplay(display: Display) {
    if (pending || settings.participation.kind !== "polis") return;
    stageParticipation({ ...settings.participation, display });
  }
  function selectMethod(method: PrioritizationMethod) {
    if (configLocked || settings.participation.kind !== "prioritizing") return;
    if (method === settings.participation.method) {
      failed = false;
      return;
    }
    stageParticipation({
      ...settings.participation,
      method,
      rankingConfig:
        method === "qv" ? settings.participation.rankingConfig : undefined,
    });
  }
  const amending = $derived(
    settings.participation.kind === "gathering" &&
      settings.participation.gatheringMode === "amend",
  );
  const gatheringItems = $derived([
    {
      value: "new",
      label: m.authoring_gather_new(),
      description: m.authoring_new_format_help(),
      icon: "message",
      disabled: configLocked,
    },
    {
      value: "amend",
      label: m.gather_amend(),
      description: m.gather_amend_help(),
      icon: "gathering",
      disabled: configLocked,
    },
  ] as const);
  const link = $derived(settings.linkedConversation);
  const source = $derived(
    link ? linkedSources.find((item) => item.id === link.sourceId) : undefined,
  );
  const fields = $derived(
    !created && amending ? (source?.responseFormat ?? []) : content.format,
  );
  const amendmentInputs = $derived(
    amending && !created && link && source
      ? selectedLinkedContributions({ source, link, targetType: "gathering" })
      : [],
  );
  const reviews = $derived(
    kind !== "gathering" &&
      !created &&
      link &&
      (mappingGenerationStatus !== "unprepared" || link.mappingGeneration) &&
      source
      ? linkedContributionReviews({
          selected: selectedLinkedContributions({
            source,
            link,
            targetType: kind,
          }),
          targetType: kind,
          previous: link,
        })
      : [],
  );
  const linkedItems = $derived(
    kind !== "gathering" && !created && link && source
      ? {
          sourceId: source.id,
          rows: reviews.filter((row) => row.accepted),
          onchange: changeLinkedItem,
        }
      : undefined,
  );
  function changeLinkedItem(review: LinkedContributionReviewChange) {
    if (!link || kind === "gathering" || configLocked) return false;
    const current = reviews.find((row) => row.id === review.id);
    if (!current) return false;
    if (kind === "polis")
      return setLink(updateMappingStatementReview({ link, review, current }));
    const otherReviews = link.reviews.filter((row) => row.id !== review.id);
    return setLink({
      ...link,
      reviews:
        review.accepted &&
        review.content === current.latestContent &&
        review.originalContent === current.latestContent &&
        review.originalContent === current.originalContent
          ? otherReviews
          : [...otherReviews, review],
    });
  }
  const seedGatheringResponses = $derived(
    content.responses.map(({ id, answers }): GatheringAnalysisResponse => ({
      responseSlugId: id,
      answers,
      isSeed: true,
    })),
  );
  function setLink(next: LinkedConversation | undefined) {
    if (configLocked) return false;
    const participation = settings.participation;
    const newSource =
      next && next.sourceId !== link?.sourceId
        ? linkedSources.find((item) => item.id === next.sourceId)
        : undefined;
    return onlinkedconversation({
      link: next,
      participation: newSource
        ? linkedParticipationSettings({ participation, source: newSource })
        : participation,
    });
  }
  const gatheringResponses = $derived([
    ...seedGatheringResponses,
    ...gatheringParticipantResponses,
  ]);
  function setFormat(format: GatheringResponseFormat) {
    if (configLocked) return false;
    const kept = new Set(format.map((f) => f.fieldId));
    return onchange({
      ...content,
      format,
      responses: content.responses.map((r) => ({
        ...r,
        answers: r.answers.filter((a) => kept.has(a.fieldId)),
      })),
    });
  }
  const qv = $derived(
    settings.participation.kind === "prioritizing" &&
      settings.participation.method === "qv",
  );
  const showModerationExample = $derived(
    settings.participation.kind === "polis" ||
      (settings.participation.kind === "prioritizing" &&
        !!settings.participation.method &&
        !qv &&
        settings.participation.allowParticipantStatements),
  );
  const dir = $derived(getTextDirection());
  const displayItems = $derived([
    {
      value: "feed",
      label: m.draft_preview_feed(),
      description: m.draft_preview_feed_help(),
      icon: "list",
    },
    {
      value: "deck",
      label: m.draft_preview_deck(),
      description: m.draft_preview_deck_help(),
      icon: "panel",
    },
  ] as const);
  const methodItems = $derived(prioritizationMethodChoices());
</script>

{#if section === "setup"}
  {#if failed}<p role="alert">{m.authoring_action_failed()}</p>{/if}
  <ConversationSummaryPanel
    titleRegionAttachment={observeTitle({ title: settings.title })}
    {dirty}
    {kind}
    method={settings.participation.kind === "prioritizing"
      ? settings.participation.method
      : undefined}
    {status}
    {nextActivity}
    title={settings.title}
    description={settings.description}
    oneditname={(event: MouseEvent) => {
      edit({ field: "name", event });
    }}
    oneditdescription={(event: MouseEvent) => {
      edit({ field: "description", event });
    }}
  />
  {#if settings.participation.kind === "polis"}
    <ConversationMethodPanel
      title={m.draft_preview_display()}
      items={displayItems.map((item) => ({ ...item, disabled: pending }))}
      selected={settings.participation.display}
      onselect={selectDisplay}
      >{#snippet actions()}<ConversationMethodGuide
          kind="polis"
          {dir}
        />{/snippet}</ConversationMethodPanel
    >
  {:else if settings.participation.kind === "prioritizing"}
    {@const participation = settings.participation}
    {@const selectedMethod = participation.method}
    <ConversationMethodPanel
      title={m.draft_preview_method()}
      description={m.project_detail_prioritization_description()}
      items={methodItems.map((item) => ({ ...item, disabled: configLocked }))}
      selected={selectedMethod}
      onselect={selectMethod}
      >{#snippet actions()}<PrioritizationMethodGuide
          {selectedMethod}
          {dir}
        />{/snippet}</ConversationMethodPanel
    >
    {#if selectedMethod === "qv"}
      <Panel appearance="activity">
        <PluralVotingEditor
          heading="h2"
          config={participation.rankingConfig}
          {projectSources}
          {projectSurvey}
          activitySurvey={settings.settings?.activitySurvey}
          linkedSourceId={link?.sourceId}
          disabled={pending}
          {dir}
          onchange={changeRanking}
        >
          {#snippet saveConfirmation()}
            {#if !created}<ActivityChangeReview
                bind:this={saveReview}
                {dir}
              />{/if}
          {/snippet}
        </PluralVotingEditor>
      </Panel>
    {/if}
  {:else}
    <ConversationMethodPanel
      title={m.authoring_gather_format()}
      description={m.gather_choose_formats()}
      items={gatheringItems}
      selected={settings.participation.gatheringMode}
      onselect={(gatheringMode: "new" | "amend") => {
        if (!configLocked && settings.participation.kind === "gathering") {
          const participation = { ...settings.participation, gatheringMode };
          if (gatheringMode === "new" && link)
            failed = !onlinkedconversation({ link: undefined, participation });
          else stageParticipation(participation);
        }
      }}
    >
      {#snippet actions()}<ConversationMethodGuide
          kind="gathering"
          {dir}
        />{/snippet}
    </ConversationMethodPanel>
    {#if !amending}
      <GatheringResponseFormatSummary {fields}>
        <GatheringResponseFormatEditor
          {fields}
          {dir}
          disabled={configLocked}
          onsave={setFormat}
        />
      </GatheringResponseFormatSummary>
    {/if}
  {/if}
  {#if (kind !== "gathering" || amending) && (!created || link)}
    {#key created}
      <LinkedConversationPicker
        sources={linkedSources}
        targetType={kind}
        preparingMappingStatements={mappingGenerationStatus === "preparing"}
        {link}
        {pending}
        mode={created
          ? {
              kind: "published",
              targetTitle: settings.title,
              credit: publishedCredit ?? { source: undefined },
            }
          : { kind: "draft", onchange: setLink }}
      />
    {/key}
  {/if}
  {#if amending && fields.length}
    <GatheringResponseFormatSummary {fields} />
  {/if}
  {#if !amending || fields.length}<SeedContentPanel
      content={amending && !created ? { ...content, format: fields } : content}
      activityTitle={settings.title}
      activityBody={settings.description}
      participation={settings.participation}
      comparisonSubmissionsLocked={source?.conversationType === "gathering"}
      linkedSourceId={link?.sourceId}
      {linkedItems}
      preparingMappingStatements={mappingGenerationStatus === "preparing"}
      {pending}
      {status}
      {dir}
      onchange={(next: AuthoringContent) =>
        onchange(
          amending && !created ? { ...next, format: content.format } : next,
        )}
      {onparticipation}
    />{/if}
{:else if section === "moderation"}
  {#if settings.participation.kind === "gathering"}
    <GatheringResponseList
      notice={status === "closed"
        ? m.moderation_submissions_closed()
        : settings.participation.allowNewResponses
          ? undefined
          : m.gathering_moderation_submissions_off()}
      responses={gatheringParticipantResponses}
      responseFormat={fields}
    />
  {:else if settings.participation.kind === "prioritizing"}
    <Panel
      title={m.prioritization_participant_statements()}
      appearance="activity"
    >
      {#if qv || status === "closed" || !settings.participation.method}
        <EmptyState
          icon="message"
          title={m.prioritization_moderation_empty()}
          description={qv
            ? m.qv_moderation_empty_help()
            : status === "closed"
              ? m.moderation_submissions_closed()
              : m.prioritization_analysis_choose_method()}
        />
      {:else if !settings.participation.allowParticipantStatements}
        <EmptyState
          icon="message"
          title={m.prioritization_submissions_off()}
          description={m.prioritization_enable_in_setup()}
        />
      {:else}
        <EmptyState
          icon="message"
          title={m.prioritization_no_submissions_yet()}
          description={m.prioritization_moderation_empty_help()}
        />
      {/if}
    </Panel>
  {/if}
  {#if showModerationExample}
    {@const review = getSampleOpinionReview()}
    {#key review}
      <OpinionModerationFeed
        {dir}
        comparisons={kind === "prioritizing"}
        heading={m.authoring_moderation_example()}
        opinions={review.opinions}
        onmove={review.move}
        onundo={review.undo}
      />
    {/key}
  {/if}
{:else if kind === "polis"}
  {#if created && polisAnalysis}
    <PolisAnalysis
      {configuredSurveyQuestions}
      data={polisAnalysis}
      access={{ audience: "facilitator" }}
      {exportAction}
      preferredOpinionGroupCount={settings.settings
        ?.preferredOpinionGroupCount ?? undefined}
      closed={status === "closed"}
    />
  {:else}
    <Panel appearance="activity">
      <p class="text-ink-light">
        {created
          ? m.authoring_no_results()
          : m.draft_preview_analysis_unavailable()}
      </p>
    </Panel>
    {@render exportAction()}
    {#if created && hasConfiguredSurvey}<SurveyResultsUnavailable />{/if}
  {/if}
{:else if amending && !created && source}
  <Panel title={m.linked_picker_scope()} appearance="activity">
    <LinkedContributionList {source} contributions={amendmentInputs} />
  </Panel>
{:else if kind === "gathering"}
  <GatheringAnalysisReport
    {hasConfiguredSurvey}
    responseFormat={fields}
    access={{ audience: "facilitator", responses: gatheringResponses }}
    emptyDescription={amending
      ? m.gather_amend_empty()
      : created
        ? m.authoring_no_results()
        : m.draft_preview_analysis_unavailable()}
  />
{:else if settings.participation.kind === "prioritizing"}
  {#if prioritizationAnalysis}
    {#key prioritizationAnalysis.method}
      <PrioritizationAnalysisView
        {resolveSource}
        {hasConfiguredSurvey}
        sample={prioritizationAnalysis}
        access={{ audience: "facilitator", status }}
      />
    {/key}
  {:else if qv}
    {@const allowOpposition = settings.participation.allowOpposition}
    <Panel title={m.comparison_analysis_community()} appearance="activity">
      {#snippet actions()}
        <PrioritizationHelp topic="community" method="qv" {allowOpposition} />
      {/snippet}
      <p
        >{status === "closed"
          ? m.authoring_no_results()
          : m.qv_analysis_open()}</p
      >
    </Panel>
    {#if hasConfiguredSurvey}<SurveyResultsUnavailable />{/if}
  {:else}
    {#if created}
      <Panel title={m.authoring_responses()} appearance="activity">
        <Metrics
          items={[
            { label: m.authoring_participants(), value: undefined },
            { label: m.authoring_responses(), value: undefined },
            {
              label: m.prioritization_analysis_statements(),
              value: content.statements.length,
            },
          ]}
        />
      </Panel>
    {/if}
    <Panel title={m.draft_preview_analysis()} appearance="activity">
      <p
        >{settings.participation.method
          ? m.authoring_no_results()
          : m.prioritization_analysis_choose_method()}</p
      >
    </Panel>
    {#if created && hasConfiguredSurvey}<SurveyResultsUnavailable />{/if}
  {/if}
{/if}
