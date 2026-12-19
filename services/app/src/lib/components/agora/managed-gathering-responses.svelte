<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    refreshConversationView,
    refreshLiveReportQueries,
  } from "#lib/api/activity-report-cache.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { publicGatheringResponsesKey } from "#lib/api/gathering-participant-read.js";
  import {
    managedGatheringHistoryOptions,
    type ManagedGatheringResponse as Response,
    managedGatheringResponsesKey,
    managedGatheringResponsesOptions,
    moderateGatheringResponse,
  } from "#lib/api/published-gathering.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { getGatheringResponseFields } from "$logic/agora/gathering-format.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import FacilitatorReports from "./facilitator-reports.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import ManagementUnavailable from "./management-unavailable.svelte";
  import { createModerationFeed } from "./moderation-feed.svelte.js";
  import ModerationFeedControls from "./moderation-feed-controls.svelte";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    conversationSlugId,
    section,
  }: {
    conversationSlugId: string;
    section: "analysis" | "moderation";
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const liveRefresh = getLiveRefresh();
  const scope = $derived({
    client: session.client,
    getUserId: () => session.userId,
    conversationSlugId,
    locale: getDisplayLocale(),
    onSessionError: session.reportSessionError,
  });
  const feed = createModerationFeed(() =>
    section === "moderation" ? conversationSlugId : undefined,
  );
  let cursors = $state<string[]>([]);
  const analysis = createQuery(() =>
    managedGatheringResponsesOptions({
      ...scope,
      client: section === "analysis" ? scope.client : undefined,
      view: "analysis",
      beforeResponseSlugId: cursors.at(-1),
    }),
  );
  const query = $derived(section === "analysis" ? analysis : feed.query);
  function observeReport() {
    const userId = session.userId;
    if (section !== "analysis" || !userId || !scope.client) return;
    const slug = conversationSlugId;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId: slug,
      method: "gathering",
      async refresh() {
        if (slug !== conversationSlugId || userId !== session.userId) return;
        await refreshLiveReportQueries({
          cache,
          filters: {
            queryKey: [managedGatheringResponsesKey, userId, slug, "analysis"],
          },
        });
      },
    });
  }
  $effect(observeReport);
  const report = $derived(
    section === "analysis" &&
      session.userId &&
      (!analysis.isError || isTransientReadFailure(analysis.error))
      ? analysis.data
      : undefined,
  );
  const rows = $derived(
    section === "moderation"
      ? feed.result?.kind === "gathering"
        ? feed.result
        : undefined
      : report && !("kind" in report)
        ? report
        : undefined,
  );
  const survey = $derived(page.url.searchParams.get("view") === "survey");
  const sectionId = $props.id();
  const navigationId = `${sectionId}-nav`;
  const reportHeadingId = `${sectionId}-report`;
  const sections = $derived([
    { value: "responses", label: m.authoring_responses() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  let selected = $state.raw<Response>();
  let versionCursors = $state<string[]>([]);
  function reportResponseError(error: unknown) {
    if (section === "moderation" && hasHttpStatus(error, [401, 403])) {
      feed.reportError(error);
      open = false;
      selected = undefined;
      reason = "";
      return;
    }
    session.reportSessionError(error);
    // A 404 can mean a missing response or cursor, not just lost access.
    if (section === "moderation" && hasHttpStatus(error, 404))
      void feed.refresh();
  }
  const historyOptions = $derived(
    managedGatheringHistoryOptions({
      ...scope,
      onSessionError: reportResponseError,
      client: selected && rows ? scope.client : undefined,
      responseSlugId: selected?.responseSlugId ?? "",
      beforeSourceVersion: versionCursors.at(-1),
      scope: section,
    }),
  );
  const historyQuery = createQuery(() => historyOptions);
  const history = $derived(
    selected &&
      rows &&
      (!historyQuery.isError || isTransientReadFailure(historyQuery.error))
      ? historyQuery.data
      : undefined,
  );
  let action = $state<"move" | "hide" | "restore">();
  let reason = $state("");
  let stage = $state<"review" | "saving" | "checking" | "unknown" | "failed">(
    "review",
  );
  let open = $state(false);
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function show(response: Response, next?: typeof action) {
    if (stage === "unknown") {
      open = true;
      return;
    }
    selected = response;
    versionCursors = [];
    action = next;
    reason = "";
    stage = "review";
    open = true;
  }
  function actionLabel(value: NonNullable<typeof action>) {
    if (value === "restore") return m.moderation_undo();
    return value === "hide"
      ? m.gathering_moderation_hide()
      : m.moderation_moderate();
  }
  const dateFormatter = $derived(
    new Intl.DateTimeFormat(getDisplayLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
  async function moderate(checkOnly: boolean) {
    const { userId, client } = session;
    const response = selected;
    const next = action;
    const note = reason.trim();
    if (
      !userId ||
      !client ||
      !response ||
      !next ||
      !note ||
      section !== "moderation" ||
      (checkOnly ? stage !== "unknown" : stage !== "review")
    )
      return;
    const { queryKey } = historyOptions;
    const active = () =>
      mounted && session.userId === userId && selected === response && !!rows;
    stage = checkOnly ? "checking" : "saving";
    try {
      if (!checkOnly) {
        try {
          await moderateGatheringResponse({
            client,
            conversationSlugId,
            response,
            action: next,
            reason: note,
          });
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
          checkOnly = true;
        }
      }
      if (!active()) return;
      if (checkOnly) {
        stage = "checking";
        // The dialog may still be loading the first page from before the
        // write. Refetch alone can join that request when no data is cached.
        await cache.cancelQueries({ queryKey, exact: true });
        if (!active()) return;
        const { data } = await historyQuery.refetch({ throwOnError: true });
        if (!active()) return;
        const latest =
          data && !("kind" in data) ? data.moderation[0] : undefined;
        const observed =
          data && !("kind" in data) ? data.versions[0] : undefined;
        if (
          latest?.action !== next ||
          latest.reason !== note ||
          observed?.sourceVersion !== response.sourceVersion ||
          observed.moderation !== (next === "restore" ? undefined : next)
        ) {
          stage = "failed";
          return;
        }
      }
      open = false;
      void feed.refresh();
      void cache.invalidateQueries({
        queryKey: [managedGatheringResponsesKey, userId, conversationSlugId],
      });
      void cache.invalidateQueries({
        queryKey: [publicGatheringResponsesKey, conversationSlugId],
      });
    } catch (error) {
      if (!active()) return;
      if (!checkOnly) reportResponseError(error);
      if (feed.denied) return;
      stage = checkOnly ? "unknown" : "failed";
      if (!checkOnly && !hasHttpStatus(error, 404)) void query.refetch();
    }
  }
</script>

<section
  class="
    @container/report mx-auto grid w-full max-w-[1008px] min-w-0 gap-3 p-3
    md:gap-6 md:p-6
  "
>
  {#if rows}
    <WorkspacePageHeading
      title={rows.conversationTitle}
      onrefresh={section === "moderation"
        ? feed.showNew
        : () =>
            refreshConversationView({
              cache,
              conversationSlugId,
              audience: "management",
            })}
    />
  {/if}
  {#if section === "moderation" && session.userId && !feed.denied && (!feed.result || rows)}
    <ModerationFeedControls {feed} {conversationSlugId} gatheringMode />
  {/if}
  {#if section === "analysis"}
    <ActivityReadFeedback query={analysis} />
  {/if}
  {#if rows}
    {#if section === "moderation"}
      {#if rows.isClosed}
        <p>{m.moderation_submissions_closed()}</p>
      {:else if !rows.allowNewResponses}
        <p>{m.gathering_moderation_submissions_off()}</p>
      {/if}
    {:else if report && !("kind" in report)}
      {@const analysisReport = report}
      <ParticipantActionBar
        counts={{
          kind: "gathering",
          participantCount: analysisReport.participantCount,
        }}
      >
        {#snippet list()}
          <p>
            {m.authoring_responses()}:
            <bdi>{formatExactAmount(analysisReport.responseCount)}</bdi>
          </p>
        {/snippet}
      </ParticipantActionBar>
      {#if rows.hasConfiguredSurvey}
        <RoutedAnalysisTabs
          id={navigationId}
          {sections}
          value={survey ? "survey" : "responses"}
          defaultView="responses"
        />
      {/if}
    {/if}
    {#if section === "analysis" && survey && rows.hasConfiguredSurvey}
      <ActivitySurveyReport
        scope={{ ...scope, audience: "management" }}
        headingId={reportHeadingId}
      />
    {:else}
      {#if section === "analysis" && rows.hasConfiguredSurvey}
        <h3
          id={reportHeadingId}
          tabindex="-1"
          class="text-panel-title font-semibold">{m.authoring_responses()}</h3
        >
      {/if}
      {#each rows.responses as response (response.responseSlugId)}
        {@const display = response.displayContent}
        {@const review = feed.review(response.responseSlugId)}
        <article class="grid gap-3 rounded-xl border border-sky-lighter p-4">
          <strong dir="auto"
            >{response.authorUsername ??
              (response.isSeed
                ? m.gathering_analysis_seed()
                : m.gathering_analysis_anonymous())}</strong
          >
          <GatheringAnswerList
            search={section === "moderation" ? feed.search : undefined}
            fields={getGatheringResponseFields({
              responseFormat: rows.responseFormat,
              answers:
                section === "analysis" &&
                display.status === "available" &&
                display.sourceVersion === response.sourceVersion
                  ? display.content.answers
                  : response.answers,
            })}
          />
          <div class="flex flex-wrap gap-2">
            <Button
              variant="quiet"
              onclick={() => {
                show(response);
              }}>{m.gathering_response_versions()}</Button
            >
            {#if section === "moderation" && review?.hasHistory}<FacilitatorReports
                {review}
                {conversationSlugId}
                onError={feed.reportError}
                refresh={feed.refresh}
              />{/if}
            {#if section === "moderation" && review?.canModerate}
              {#if response.moderation}
                <Button
                  variant="neutral"
                  onclick={() => {
                    show(response, "restore");
                  }}>{m.moderation_undo()}</Button
                >
              {:else}
                <Button
                  variant="neutral"
                  onclick={() => {
                    show(response, "move");
                  }}>{m.moderation_moderate()}</Button
                >
                <Button
                  variant="neutral"
                  onclick={() => {
                    show(response, "hide");
                  }}>{m.gathering_moderation_hide()}</Button
                >
              {/if}
            {/if}
          </div>
        </article>
      {:else}
        {#if section === "analysis"}<p>{m.authoring_no_matching_responses()}</p
          >{/if}
      {/each}
      {#if section === "moderation"}
        <InfiniteScroll {...feed.pager} />
      {:else}
        <div class="flex gap-2">
          {#if cursors.length}
            <Button
              variant="neutral"
              onclick={() => {
                cursors = cursors.slice(0, -1);
              }}>{m.authoring_previous()}</Button
            >
          {/if}
          {#if "nextCursor" in rows && rows.nextCursor}
            {@const next = rows.nextCursor}
            <Button
              variant="neutral"
              onclick={() => {
                cursors = [...cursors, next];
              }}>{m.authoring_next()}</Button
            >
          {/if}
        </div>
      {/if}
    {/if}
  {:else if report !== undefined || feed.denied || feed.result}
    <ManagementUnavailable />
  {/if}
</section>

{#if rows && selected}
  <EditorDialog
    bind:open
    dirty={false}
    busy={stage === "saving" || stage === "checking"}
    guardNavigation={false}
    dir={getTextDirection()}
    title={action ? actionLabel(action) : m.gathering_response_versions()}
    closeLabel={m.workspace_dialog_close()}
    {footer}
  >
    {#if action}
      <GatheringAnswerList
        fields={getGatheringResponseFields({
          responseFormat: rows.responseFormat,
          answers: selected.answers,
        })}
      />
      <Field
        label={m.opinion_feed_reason()}
        bind:value={reason}
        readonly={stage !== "review"}
        inputProps={{ maxlength: 1000, required: true }}
      />
      {#if stage === "failed" || stage === "unknown"}
        <p role="status">{m.authoring_action_failed()}</p>
      {/if}
    {:else}
      <ActivityReadFeedback query={historyQuery} />
      {#if history && !("kind" in history)}
        {#if selected.baseline}
          <h3 class="font-semibold">{m.gather_original()}</h3>
          <GatheringAnswerList
            fields={getGatheringResponseFields({
              responseFormat: rows.responseFormat,
              answers: selected.baseline.answers,
            })}
          />
        {/if}
        {#each history.versions as version (version.sourceVersion)}
          <p class="font-semibold"
            >{dateFormatter.format(new Date(version.savedAt))}</p
          >
          <GatheringAnswerList
            fields={getGatheringResponseFields({
              responseFormat: rows.responseFormat,
              answers: version.answers,
            })}
          />
        {/each}
        {#each history.moderation as entry, index (`${entry.createdAt}:${index}`)}
          <p><strong>{actionLabel(entry.action)}</strong> · {entry.reason}</p>
        {/each}
        {#if versionCursors.length}
          <Button
            variant="neutral"
            onclick={() => {
              versionCursors = versionCursors.slice(0, -1);
            }}
          >
            {m.authoring_previous()}
          </Button>
        {/if}
        {#if history.nextCursor}
          {@const next = history.nextCursor}
          <Button
            variant="neutral"
            onclick={() => {
              versionCursors = [...versionCursors, next];
            }}
          >
            {m.authoring_next()}
          </Button>
        {/if}
      {:else if history}
        <p role="status">{m.participant_conversation_not_found()}</p>
      {/if}
    {/if}
  </EditorDialog>
{/if}

{#snippet footer(close: () => void)}
  <Button
    variant="neutral"
    disabled={stage === "saving" || stage === "checking"}
    onclick={close}
    >{action && (stage === "review" || stage === "saving")
      ? m.project_create_cancel()
      : m.participant_activity_close_survey()}</Button
  >
  {#if action && stage !== "failed"}
    <Button
      variant="solid"
      loading={stage === "saving" || stage === "checking"}
      disabled={stage === "review" && !reason.trim()}
      onclick={() => void moderate(stage === "unknown")}
    >
      {stage === "unknown" || stage === "checking"
        ? m.project_create_check_again()
        : actionLabel(action)}
    </Button>
  {/if}
{/snippet}
