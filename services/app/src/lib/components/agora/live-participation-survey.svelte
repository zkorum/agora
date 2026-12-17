<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1ConversationParticipantOnboardingSurveySave } from "#lib/api/generated/sdk.gen.js";
  import {
    type ParticipationStatus,
    participationSurveyOptions,
  } from "#lib/api/participation-onboarding.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import { boundedBallotRequest } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { isProjectSurveyAnswerComplete } from "$logic/agora/project-survey.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import type { SurveyQuestionLabels } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import ProgressBar from "$ui/shared/progress-bar.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import SurveyQuestionTranslation from "./survey-question-translation.svelte";

  type Resolution = Extract<
    Extract<ParticipationStatus, { status: "onboarding_required" }>["nextStep"],
    { kind: "survey" }
  >["routeResolution"];
  let {
    client,
    conversationSlugId,
    locale,
    viewerId,
    disabled,
    reviewing = false,
    resolution,
    forwardToQuestion,
    onstatus,
    onrecheck,
    onrecovered,
  }: {
    client: Client;
    conversationSlugId: string;
    locale: Locale;
    viewerId: string | undefined;
    disabled: boolean;
    reviewing?: boolean;
    resolution: Resolution;
    forwardToQuestion?: (questionIds: readonly string[]) => boolean;
    onstatus: (result: {
      saved: boolean;
      participationStatus: ParticipationStatus;
    }) => Promise<void>;
    onrecheck: () => Promise<unknown>;
    onrecovered: () => Promise<void>;
  } = $props();
  const cache = useQueryClient();
  const fieldId = $props.id();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  const options = $derived(
    participationSurveyOptions({
      client,
      conversationSlugId,
      locale,
      viewerId,
    }),
  );
  const query = createQuery(() => options);
  const form = $derived(
    query.data?.success &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const questionId = $derived(
    resolution.kind === "question" ? resolution.questionSlugId : undefined,
  );
  const page = $derived(
    form?.questions.findIndex((item) => item.questionSlugId === questionId) ??
      -1,
  );
  const question = $derived(form?.questions[page]);
  // Use the same controls as Preview, with the live option IDs for submission.
  const field = $derived.by((): ProjectSurveyQuestion | undefined => {
    if (!question) return;
    const base = {
      id: question.questionSlugId,
      prompt: question.questionText,
      required: question.isRequired,
      isPublicAggregateSuppressionEnabled:
        question.isPublicAggregateSuppressionEnabled,
      options: question.options.map(({ optionSlugId, optionText }) => ({
        id: optionSlugId,
        label: optionText,
      })),
    };
    const { minSelections, maxSelections } = question.constraints;
    return maxSelections === 1
      ? { ...base, multiple: false, minSelections: 1, maxSelections }
      : { ...base, multiple: true, minSelections, maxSelections };
  });
  let draft = $state.raw<{
    questionId: string;
    reviewToken: string;
    choices: string[];
  }>();
  const choices = $derived(
    draft && draft.questionId === question?.questionSlugId
      ? draft.choices.filter((id) =>
          question.options.some((option) => option.optionSlugId === id),
        )
      : question?.isCurrentAnswerValid
        ? (question.currentAnswer?.optionSlugIds ?? [])
        : [],
  );
  let operation = $state<"check" | "save" | "skip">();
  const working = $derived(operation !== undefined);
  let failed = $state(false);
  let changed = $state(false);
  let uncertain = $state.raw<{
    questionId: string;
    version: number;
    choices: string[] | null;
  }>();

  function choose(selection: string[]) {
    if (!question || !form || disabled || working) return;
    draft = {
      reviewToken: form.reviewToken,
      questionId: question.questionSlugId,
      choices: selection,
    };
  }

  function retryForm() {
    if (hasHttpStatus(query.error, 404)) void onrecheck();
    else void query.refetch();
  }

  function focusQuestion(container: HTMLElement) {
    container.querySelector("legend")?.focus({ preventScroll: true });
  }

  async function recover() {
    const pending = uncertain;
    if (!pending || working) return;
    operation = "check";
    const scope = options;
    try {
      // A background refresh started before the write cannot confirm it.
      await cache.cancelQueries({ queryKey: scope.queryKey, exact: true });
      throwIfAborted(controller.signal);
      if (scope !== options) return;
      const snapshot = await cache.query(scope);
      if (controller.signal.aborted || scope !== options || !snapshot.success)
        return;
      const saved = snapshot.questions.find(
        ({ questionSlugId }) => questionSlugId === pending.questionId,
      );
      const actual = saved?.currentAnswer?.optionSlugIds;
      const confirmed =
        saved?.answeredQuestionSemanticVersion === pending.version &&
        (pending.choices === null
          ? saved.isPassed && !saved.isRequired && actual === undefined
          : actual?.length === pending.choices.length &&
            pending.choices.every((id) => actual.includes(id)));
      if (confirmed) {
        await onrecovered();
        uncertain = undefined;
      }
    } catch {
      // Keep the intended answer and offer another read.
    } finally {
      operation = undefined;
    }
  }

  async function reconcile() {
    changed = true;
    const refreshed = await query.refetch();
    if (controller.signal.aborted) return;
    if (refreshed.isError && !hasHttpStatus(refreshed.error, 404)) return;
    if (!question || !form?.canEdit) await onrecheck();
  }

  async function save(skip = false) {
    if (!form || !question || working || uncertain || disabled) return;
    if (skip && question.isRequired) return;
    // The server may have skipped already answered questions. Follow the
    // actual visit, or recheck admission if that step is no longer available.
    const saved = question.currentAnswer?.optionSlugIds;
    const unchanged = skip
      ? question.isPassed
      : question.isCurrentAnswerValid &&
        saved?.length === choices.length &&
        choices.every((id) => saved.includes(id));
    if (unchanged && !reviewing) {
      if (!forwardToQuestion?.(form.questions.map((q) => q.questionSlugId)))
        await onrecheck();
      return;
    }
    const pending = {
      questionId: question.questionSlugId,
      version: question.currentSemanticVersion,
      choices: skip ? null : choices,
    };
    const scope = options;
    operation = skip ? "skip" : "save";
    failed = false;
    try {
      const { data } = await boundedBallotRequest({
        signal: controller.signal,
        request: (signal) =>
          postApiV1ConversationParticipantOnboardingSurveySave({
            client,
            body: {
              conversationSlugId,
              reviewToken: viewerId ? form.reviewToken : undefined,
              questionSlugId: pending.questionId,
              expectedQuestionSemanticVersion: pending.version,
              knownSurveyRevision: form.currentRevision,
              answer:
                pending.choices === null
                  ? null
                  : { questionType: "choice", optionSlugIds: pending.choices },
            },
            headers: apiLanguageHeaders(locale),
            signal,
            throwOnError: true,
          }),
      });
      if (controller.signal.aborted || scope !== options) return;
      if (
        !data.saved &&
        data.participationStatus.status === "onboarding_required" &&
        data.participationStatus.nextStep.kind === "survey"
      ) {
        await reconcile();
        return;
      }
      await onstatus(data);
      await cache.invalidateQueries({ queryKey: scope.queryKey });
      if (data.saved) {
        draft = undefined;
        changed = false;
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (isUncertainWrite(error)) uncertain = pending;
      else if (hasHttpStatus(error, 409) || hasHttpStatus(error, 400))
        await reconcile();
      else failed = true;
    } finally {
      operation = undefined;
    }
    if (uncertain) await recover();
  }
</script>

{#if uncertain}
  <p role="status">{m.settings_change_unconfirmed()}</p>
  <Button variant="neutral" loading={working} onclick={() => void recover()}
    >{m.org_check_again()}</Button
  >
{:else}
  {#if changed || (draft && draft.reviewToken !== form?.reviewToken)}
    <p role="status">{m.participant_survey_changed()}</p>
  {/if}
  {#if query.isError || query.data?.success === false}
    <p role="status">{m.participant_conversation_load_error()}</p>
    <Button variant="neutral" loading={query.isFetching} onclick={retryForm}
      >{m.auth_retry()}</Button
    >
  {/if}
  {#if question && field}
    {@const valid =
      choices.length > 0 &&
      isProjectSurveyAnswerComplete({
        question: field,
        selectedOptionIds: choices,
      })}
    <p>
      {question.scope === "project"
        ? m.participant_survey_project_questions()
        : m.participant_survey_activity_questions()}
    </p>
    {#if !reviewing && form && form.questions.length > 1}
      <ProgressBar
        compact
        label={m.participant_survey_complete()}
        max={form.questions.length}
        value={form.questions.filter(
          (q) => q.isCurrentAnswerValid || q.isPassed,
        ).length}
      />
    {/if}
    <div class="grid min-w-0 gap-3">
      {#key field.id}
        <div class="min-w-0" {@attach focusQuestion}>
          <SurveyQuestionTranslation
            {conversationSlugId}
            {locale}
            scope={question.scope ?? "activity"}
            questionSlugId={question.questionSlugId}
            sourceContent={question}
            displayContent={question.displayContent}
          >
            {#snippet children(labels: SurveyQuestionLabels, control?: Snippet)}
              <ProjectSurveyPreview
                id={fieldId}
                dir={getTextDirection()}
                question={{
                  ...field,
                  prompt: labels.prompt,
                  options: field.options.map(({ id, label }) => ({
                    id,
                    label: labels.options.get(id) ?? label,
                  })),
                }}
                translation={control}
                displays={{ [field.id]: question.choiceDisplay }}
                {page}
                response={{ selected: choices, select: choose }}
                pending={working || disabled}
                onadvance={() => {
                  if (valid) void save();
                }}
              />
            {/snippet}
          </SurveyQuestionTranslation>
        </div>
      {/key}
      {#if failed}<p role="status">{m.participant_conversation_load_error()}</p
        >{/if}
      <Button
        type="submit"
        form={`${fieldId}-preview-form`}
        variant="solid"
        loading={operation === "save"}
        disabled={disabled || working || !valid}
        >{reviewing ? m.authoring_done() : m.auth_continue()}</Button
      >
      {#if !question.isRequired}
        <Button
          type="button"
          variant="neutral"
          loading={operation === "skip"}
          disabled={disabled || working}
          onclick={() => void save(true)}>{m.auth_skip()}</Button
        >
      {/if}
    </div>
  {:else if query.isPending || query.isFetching}
    <ActivitySkeleton view="form" />
  {:else if !query.isError && query.data.success}
    <Button variant="neutral" onclick={() => void onrecheck()}
      >{m.auth_retry()}</Button
    >
  {/if}
{/if}
