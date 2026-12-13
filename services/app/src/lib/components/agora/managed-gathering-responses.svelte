<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { refreshLiveReportQueries } from "#lib/api/activity-report-cache.js";
  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import { publicGatheringResponsesKey } from "#lib/api/gathering-participant-read.js";
  import {
    managedGatheringHistoryOptions,
    type ManagedGatheringResponse as Response,
    managedGatheringResponsesKey,
    managedGatheringResponsesOptions,
    moderateGatheringResponse,
    publishedGatheringSetupOptions,
  } from "#lib/api/published-gathering.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { afterNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { getGatheringResponseFields } from "$logic/agora/gathering-format.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import InfiniteScroll from "$ui/shared/infinite-scroll.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import ActivitySurveyReport from "./activity-survey-report.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import FacilitatorReports from "./facilitator-reports.svelte";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import {
    activitySettingsHref,
    manageHref,
    managementConversationHref,
  } from "./management-navigation.js";
  import { createModerationFeed } from "./moderation-feed.svelte.js";
  import ModerationFeedControls from "./moderation-feed-controls.svelte";
  import {
    isSameTabClick,
    previousScreenState,
  } from "./organization-navigation.js";
  import ParticipantActionBar from "./participant-action-bar.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedParticipationSettings from "./published-participation-settings.svelte";
  import ResultsVisibilitySettings from "./results-visibility-settings.svelte";
  import RoutedAnalysisTabs from "./routed-analysis-tabs.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    conversationSlugId,
    section,
    settingsOpen = false,
  }: {
    conversationSlugId: string;
    section: "analysis" | "moderation";
    settingsOpen?: boolean;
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
  const settingsProject = createQuery(() => ({
    ...publishedGatheringSetupOptions(scope),
    enabled: settingsOpen && !!rows && !!session.userId,
  }));
  const settingsHref = $derived(
    activitySettingsHref({
      conversationSlugId,
      analysisSearch: page.url.search,
    }),
  );
  let settingsOpener = $state<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  const survey = $derived(page.url.searchParams.get("view") === "survey");
  const sectionId = $props.id();
  const navigationId = `${sectionId}-nav`;
  const reportHeadingId = `${sectionId}-report`;
  const sections = $derived([
    { value: "responses", label: m.authoring_responses() },
    { value: "survey", label: m.polis_analysis_survey() },
  ] as const);
  afterNavigate(({ from, to }) => {
    if (
      from?.params?.section === "settings" &&
      to?.params?.section === "analysis" &&
      from.params.conversationSlugId === conversationSlugId
    )
      settingsOpener?.focus({ preventScroll: true });
  });
  function openSettings(event: MouseEvent) {
    if (!isSameTabClick(event)) return;
    event.preventDefault();
    void goto(settingsHref, {
      reset: false,
      state: previousScreenState(page.route.id),
    });
  }
  let selected = $state.raw<Response>();
  let versionCursors = $state<string[]>([]);
  const historyQuery = createQuery(() =>
    managedGatheringHistoryOptions({
      ...scope,
      client: selected && rows ? scope.client : undefined,
      responseSlugId: selected?.responseSlugId ?? "",
      beforeSourceVersion: versionCursors.at(-1),
      scope: section,
    }),
  );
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
    const active = () =>
      mounted && session.userId === userId && selected === response;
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
      session.reportSessionError(error);
      stage = checkOnly ? "unknown" : "failed";
      if (!checkOnly) void query.refetch();
    }
  }
</script>

<section
  class="
    mx-auto grid max-w-3xl gap-5 p-4
    md:p-10
  "
>
  {#if query.isError && (section === "analysis" || (!feed.query.isFetchNextPageError && !feed.denied))}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      class="justify-self-start"
      variant="neutral"
      onclick={() => void query.refetch()}
    >
      {m.project_create_retry()}
    </Button>
  {/if}
  {#if rows}
    <Button
      class="justify-self-start"
      variant="quiet"
      href={section === "analysis"
        ? managementConversationHref(conversationSlugId)
        : manageHref()}
      >{section === "analysis"
        ? m.draft_preview_setup()
        : m.project_create_back()}</Button
    >
    <WorkspacePageHeading title={rows.conversationTitle} />
    <h2 class="text-title-sm font-semibold">
      {section === "moderation"
        ? m.opinion_feed_title()
        : m.draft_preview_analysis()}
    </h2>
  {/if}
  {#if section === "moderation" && session.userId && !feed.denied && (!feed.result || rows)}
    <ModerationFeedControls {feed} {conversationSlugId} gatheringMode />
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
      <ResultsVisibilitySettings {conversationSlugId} method="gathering" />
      <Button
        class="justify-self-start"
        variant="neutral"
        bind:ref={settingsOpener}
        href={settingsHref}
        onclick={openSettings}>{m.conversation_settings_title()}</Button
      >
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
          class="text-title-sm font-semibold">{m.authoring_responses()}</h3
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
    <p role="status">{m.participant_conversation_not_found()}</p>
  {:else if !query.isError}
    <Skeleton class="h-24 w-full rounded-xl" />
  {/if}
</section>

{#if settingsOpen && rows && session.userId}
  {#key `${session.userId}:${conversationSlugId}`}
    <PublishedParticipationSettings
      {conversationSlugId}
      projectManagementSlugId={settingsProject.data?.kind === "gathering"
        ? settingsProject.data.projectManagementSlugId
        : undefined}
      userId={session.userId}
    />
  {/key}
{/if}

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
      {#if historyQuery.isError}
        <Button variant="neutral" onclick={() => void historyQuery.refetch()}
          >{m.project_create_retry()}</Button
        >
      {/if}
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
      {:else if !historyQuery.isError}
        <Skeleton class="h-24 w-full rounded-xl" />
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
  {#if action && (stage === "review" || stage === "saving")}
    <Button
      variant="solid"
      loading={stage === "saving"}
      disabled={!reason.trim()}
      onclick={() => void moderate(false)}
    >
      {actionLabel(action)}
    </Button>
  {:else if action && (stage === "checking" || stage === "unknown")}
    <Button
      variant="solid"
      loading={stage === "checking"}
      onclick={() => void moderate(true)}
      >{m.project_create_check_again()}</Button
    >
  {/if}
{/snippet}
