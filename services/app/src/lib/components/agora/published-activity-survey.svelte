<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { publishedSurveyOptions } from "#lib/api/published-activity-survey.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import {
    activitySurveyFromConfig,
    type ChoiceDisplays,
  } from "./activity-survey-config.js";
  import { getLiveRefresh, subscribeToReport } from "./live-refresh.js";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectSurveyDialog from "./project-survey-dialog.svelte";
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
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  function observe() {
    const queryKey = options.queryKey;
    return subscribeToReport({
      liveRefresh,
      conversationSlugId,
      method: "survey",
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

{#if query.isError}
  <p role="status">{m.project_create_workspace_error()}</p>
  <Button
    variant="neutral"
    loading={query.isFetching}
    onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
  >
{/if}
{#if saved && field}
  <section class="grid min-w-0 gap-2" aria-label={m.project_survey_heading()}>
    <h3 class="font-semibold">{m.project_survey_heading()}</h3>
    <ProjectSurveyDialog
      editor={{
        action: "link",
        scope: "project",
        survey: saved.projectSurvey,
        href: `${managementProjectSlugHref(saved.projectManagementSlugId)}#project-survey`,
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
    {#if saved.access === "closed"}
      <p role="status">{m.participant_activity_closed()}</p>
    {:else if saved.access === "locked"}
      <p role="status">{m.activity_survey_locked()}</p>
    {/if}
    <ProjectSurveyDialog
      editor={readOnly
        ? { action: "view", scope: "activity", survey: field.survey }
        : {
            action: "edit",
            scope: "activity",
            survey: field.survey,
            confirmedSurvey: field.confirmedSurvey,
            apply: field.apply,
          }}
      questionSlugIds={field.questionSlugIds}
      displays={field.displays}
      activitySaveLabel={m.project_survey_outer_save()}
      initialQuestion={invalidPin ? undefined : pin}
      dir={getTextDirection()}
      disabled={opening.busy}
    />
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
        <ProjectSurveyDialog
          editor={{ action: "view", scope: "activity", survey: current.survey }}
          displays={current.displays}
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
{:else if query.isPending}
  <Skeleton class="h-36 w-full rounded-xl" />
{:else if query.data === "unavailable"}
  <p role="status">{m.participant_conversation_not_found()}</p>
{/if}
