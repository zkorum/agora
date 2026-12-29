<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { ApiRequestError } from "#lib/api/api-request-error.js";
  import { publishedSurveyOptions } from "#lib/api/published-activity-survey.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import {
    activitySurveyFromConfig,
    type ChoiceDisplays,
  } from "./activity-survey-config.js";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { changedSurvey } from "./published-activity-survey-review.js";
  import {
    getPublishedPreviewSettings,
    getPublishedSettingsOpening,
  } from "./published-preview-settings.svelte.js";
  import {
    hasSurveyQuestionBookmark,
    pinnedQuestion,
    surveyQuestionBookmark,
  } from "./ranking-source-navigation.js";
  import SurveyEditorDialog from "./survey-editor-dialog.svelte";

  let {
    userId,
    conversationSlugId,
  }: { userId: string; conversationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const liveRefresh = getLiveRefresh();
  const kept = getPublishedPreviewSettings().survey;
  const opening = getPublishedSettingsOpening();
  let edit = $state.raw(kept.current);
  const options = $derived(
    publishedSurveyOptions({
      client: session.client,
      userId,
      conversationSlugId,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
      onDenied: () => {
        kept.set(undefined);
        edit = undefined;
      },
    }),
  );
  const query = createQuery(() => options);
  const saved = $derived(
    session.userId === userId &&
      query.data !== "unavailable" &&
      (!query.isError ||
        isTransientReadFailure(query.error) ||
        (query.error instanceof ApiRequestError &&
          query.error.failure.kind === "invalid-response"))
      ? query.data
      : undefined,
  );
  function observe() {
    const queryKey = options.queryKey;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "survey-settings",
      async refresh() {
        await cache.invalidateQueries({ queryKey, exact: true });
      },
    });
  }
  $effect(observe);

  const current = $derived(
    saved &&
      activitySurveyFromConfig({
        source: saved.surveyConfig,
        semanticVersions: saved.semanticVersions,
      }),
  );
  const pin = $derived(surveyQuestionBookmark(page.url));
  const invalidPin = $derived(
    hasSurveyQuestionBookmark(page.url) &&
      !pinnedQuestion({
        survey: current?.survey,
        pin,
        questionSlugIds: current?.questionSlugIds,
      }),
  );
  const readOnly = $derived(saved?.access !== "edit");
  const lockMessage = $derived(
    saved?.access === "closed"
      ? m.participant_activity_closed()
      : saved?.access === "locked"
        ? m.activity_survey_locked()
        : undefined,
  );
  onDestroy(
    opening.register({
      dirty: () => edit !== kept.current,
      busy: () => false,
      canKeep: () => !edit || !readOnly || edit === kept.current,
      keep() {
        kept.set(edit);
      },
    }),
  );

  // Capture the definition when the nested dialog opens. A live read while
  // typing must never remap local UUIDs onto another writer's choices.
  const field = $derived.by(() => {
    if (!current || !saved) return;
    const original = edit?.original ?? current;
    const version = edit?.version ?? saved.version;
    return {
      survey: edit ? edit.survey : current.survey,
      confirmedSurvey: original.survey,
      questionSlugIds: original.questionSlugIds,
      displays: edit?.displays ?? original.displays,
      apply: (
        survey: ProjectSurvey | undefined,
        displays: ChoiceDisplays = {},
      ) => {
        edit = changedSurvey({ original, version, survey, displays });
      },
    };
  });
</script>

<ActivityReadFeedback {query} message={m.conversation_settings_load_error()} />
{#if saved && field}
  <section class="grid min-w-0 gap-2" aria-label={m.project_survey_heading()}>
    <h3 class="font-semibold">{m.project_survey_heading()}</h3>
    <SurveyEditorDialog
      editor={{
        action: "link",
        scope: "project",
        survey: saved.projectSurvey,
        href: `${managementProjectSlugHref(saved.projectSlugId)}#project-survey`,
      }}
      dir={getTextDirection()}
      disabled={opening.busy}
    />
  </section>
  <section class="grid min-w-0 gap-2" aria-label={m.activity_survey_title()}>
    <h3 class="font-semibold">{m.activity_survey_title()}</h3>
    <p class="text-sm">{m.activity_survey_walkthrough()}</p>
    {#if invalidPin}
      <p role="status">{m.plural_source_unavailable()}</p>
    {/if}
    {#if lockMessage}<p role="status">{lockMessage}</p>{/if}
    <SurveyEditorDialog
      editor={readOnly
        ? {
            action: "view",
            scope: "conversation",
            survey: field.survey,
            displays: field.displays,
          }
        : {
            action: "edit",
            scope: "conversation",
            displays: field.displays,
            saveLabel: m.project_survey_outer_save(),
            survey: field.survey,
            confirmedSurvey: field.confirmedSurvey,
            apply: field.apply,
          }}
      questionSlugIds={field.questionSlugIds}
      {lockMessage}
      initialQuestion={invalidPin ? undefined : pin}
      dir={getTextDirection()}
      disabled={opening.busy}
    >
      {#snippet readFeedback()}
        <ActivityReadFeedback
          {query}
          message={m.conversation_settings_load_error()}
        />
      {/snippet}
    </SurveyEditorDialog>
    {#if saved.counts}
      <p class="text-sm"
        >{m.activity_survey_counts({
          complete: formatExactAmount(saved.counts.completeValid),
          progress: formatExactAmount(saved.counts.inProgress),
          update: formatExactAmount(saved.counts.needsUpdate),
          missing: formatExactAmount(saved.counts.notStarted),
        })}</p
      >
    {/if}
    {#if edit && edit.version !== saved.version}
      <p role="alert">{m.activity_survey_conflict()}</p>
      {#if current?.survey}
        <SurveyEditorDialog
          editor={{
            action: "view",
            scope: "conversation",
            survey: current.survey,
            displays: current.displays,
          }}
          dir={getTextDirection()}
          disabled={opening.busy}
        />
      {/if}
    {/if}
    {#if edit}
      <Button
        variant="neutral"
        disabled={opening.busy}
        onclick={() => (edit = undefined)}>{m.mapping_draft_use_saved()}</Button
      >
    {/if}
  </section>
{:else if query.data === "unavailable"}
  <p role="status">{m.participant_conversation_not_found()}</p>
{/if}
