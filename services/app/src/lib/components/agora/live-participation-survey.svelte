<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { getAbortSignal, type Snippet, tick } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import { postApiV1ConversationParticipantOnboardingSurveySave } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ConversationParticipantOnboardingSurveySaveResponse } from "#lib/api/generated/types.gen.js";
  import {
    forgetParticipationStatus,
    type ParticipationStatus,
    participationSurveyOptions,
    readParticipationSurvey,
  } from "#lib/api/participation-onboarding.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    getTextDirection,
    type Locale,
    localizeHref,
  } from "#lib/paraglide/runtime.js";
  import {
    matchesSurveyAnswer,
    type ParticipantSurveyAnswer,
    savedSurveyAnswer,
    surveyAnswerDraft,
    surveyAnswerIssue,
    surveyOptionText,
  } from "$logic/agora/participant-survey-answer.js";
  import { surveyAnswerEditor } from "$state/agora/survey-answer-editor.js";
  import ActivitySkeleton from "$ui/agora/activity-skeleton.svelte";
  import type { SurveyQuestionLabels } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import type { ProjectSurveyQuestion } from "../../../../../shared/src/projectSurvey.js";
  import ParticipantSurveyActions from "./participant-survey-actions.svelte";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import { needsSurveyAnswerConfirmation } from "./survey-answer-confirmation.js";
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
    isGathering,
    disabled,
    reviewing = false,
    resolution,
    forwardToQuestion,
    onprevious,
    onstatus,
    onrecheck,
    onrecovered,
  }: {
    client: Client;
    conversationSlugId: string;
    locale: Locale;
    viewerId: string | undefined;
    isGathering: boolean;
    disabled: boolean;
    reviewing?: boolean;
    resolution: Resolution;
    forwardToQuestion?: (questionIds: readonly string[]) => boolean;
    onprevious: () => void;
    onstatus: (
      result: PostApiV1ConversationParticipantOnboardingSurveySaveResponse,
    ) => Promise<void>;
    onrecheck: () => Promise<unknown>;
    onrecovered: () => Promise<void>;
  } = $props();
  const cache = useQueryClient();
  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const fieldId = $props.id();
  const query = createQuery(() =>
    participationSurveyOptions({
      client,
      conversationSlugId,
      locale,
      viewerId,
    }),
  );
  const form = $derived(
    query.data?.success &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const questionId = $derived(
    resolution.kind === "question" ? resolution.questionSlugId : undefined,
  );
  interface Submission {
    questionId: string;
    version: number;
    answer: ParticipantSurveyAnswer | null;
  }
  const owner = $derived(viewerId);
  const activity = $derived(conversationSlugId);
  const visit = $derived.by(() => {
    const state = $state<{
      displayedPrompt?: string;
      draft?: {
        version: number;
        reviewToken: string;
        baseline: SavedAnswer;
        answer: ParticipantSurveyAnswer;
      };
      operation?: "check" | "save" | "retry";
      uncertain?: Submission;
      failed: boolean;
      changed: boolean;
    }>({ failed: false, changed: false });
    return {
      viewerId: owner,
      conversationSlugId: activity,
      questionId,
      signal: getAbortSignal(),
      state,
    };
  });
  const state = $derived(visit.state);
  const working = $derived(state.operation !== undefined);
  const pending = $derived(
    working || disabled || !form?.canEdit || !access.canAnswerSurvey,
  );
  const readFailed = $derived(
    showReadRetry(query) || query.data?.success === false,
  );
  const page = $derived(
    form?.questions.findIndex((item) => item.questionSlugId === questionId) ??
      -1,
  );
  const question = $derived(form?.questions[page]);
  type SavedAnswer = ParticipantSurveyAnswer | "skipped" | "unanswered";
  const savedAnswer = $derived.by((): SavedAnswer => {
    if (question?.currentAnswer) {
      return {
        selected: question.currentAnswer.optionSlugIds,
        optionTextValues: question.currentAnswer.optionTextValues ?? {},
      };
    }
    return question &&
      (question.isPassed || needsSurveyAnswerConfirmation(question))
      ? "skipped"
      : "unanswered";
  });
  const draft = $derived(
    state.draft?.version === question?.currentSemanticVersion
      ? state.draft
      : undefined,
  );
  const field = $derived.by((): ProjectSurveyQuestion | undefined => {
    if (!question) return;
    const base = {
      id: question.questionSlugId,
      geography: question.constraints.geography,
      prompt: question.questionText,
      required: question.isRequired,
      isPublicAggregateSuppressionEnabled:
        question.isPublicAggregateSuppressionEnabled,
      options: question.options.map(
        ({ optionSlugId, optionText, allowsText }) => ({
          id: optionSlugId,
          label: optionText,
          allowsText,
        }),
      ),
    };
    const { minSelections, maxSelections } = question.constraints;
    return base.geography || maxSelections === 1
      ? { ...base, multiple: false, minSelections: 1, maxSelections: 1 }
      : { ...base, multiple: true, minSelections, maxSelections };
  });
  const answer = $derived.by(() => {
    if (!question || !field) return;
    const current = draft?.answer;
    const canPrefill = question.isStale
      ? needsSurveyAnswerConfirmation(question)
      : question.isCurrentAnswerValid;
    const saved = canPrefill ? question.currentAnswer : undefined;
    return surveyAnswerDraft({
      question: field,
      selected: current?.selected ?? saved?.optionSlugIds ?? [],
      geographicLabel: current?.geographicLabel,
      optionTextValues: current?.optionTextValues ?? saved?.optionTextValues,
    });
  });
  function retireDisabledText() {
    if (!draft || !answer) return;
    if (
      Object.keys(answer.optionTextValues).length <
      Object.keys(draft.answer.optionTextValues).length
    )
      draft.answer.optionTextValues = answer.optionTextValues;
  }
  $effect(retireDisabledText);

  const intended = $derived(
    answer?.selected.length ? savedSurveyAnswer(answer) : null,
  );
  const conflict = $derived.by(() => {
    if (!draft || !question || !answer) return false;
    const { baseline } = draft;
    const unchanged =
      typeof baseline === "string"
        ? baseline === savedAnswer
        : matchesSurveyAnswer({
            expected: baseline,
            actual: question.currentAnswer,
          });
    return !unchanged && !matches({ expected: intended, saved: question });
  });
  const canSave = $derived(
    !conflict &&
      field &&
      answer &&
      surveyAnswerIssue({ question: field, answer }) === undefined,
  );
  const headingId = $derived(`${fieldId}-page-${page}`);
  export function screen() {
    if (
      !question ||
      !form?.canEdit ||
      state.uncertain ||
      access.restriction === "all"
    )
      return;
    return {
      title: state.displayedPrompt ?? question.questionText,
      questionHeading: {
        id: headingId,
        required: question.isRequired,
        describedBy:
          question.scope === "project" ? `${fieldId}-disclosure` : undefined,
      },
      footer: actions,
    };
  }
  const response = $derived.by(() => {
    const value = answer;
    if (!field || !value) return;
    return surveyAnswerEditor({
      question: field,
      read: () => value,
      write: choose,
    });
  });
  function choose(answer: ParticipantSurveyAnswer) {
    if (!question || !form || pending || state.uncertain) return;
    state.failed = false;
    if (draft) {
      draft.answer = answer;
      return;
    }
    state.draft = {
      reviewToken: form.reviewToken,
      baseline: savedAnswer,
      version: question.currentSemanticVersion,
      answer,
    };
  }

  function keepEditing() {
    if (!draft || !form || pending || !conflict) return;
    draft.baseline = savedAnswer;
    draft.reviewToken = form.reviewToken;
    state.changed = false;
  }

  async function retryForm() {
    if (working || query.isFetching) return;
    const current = state;
    current.operation = "retry";
    try {
      if (!readFailed || hasHttpStatus(query.error, 404)) await onrecheck();
      else await query.refetch();
    } finally {
      current.operation = undefined;
    }
  }

  function focusQuestion(container: HTMLElement) {
    void focusHeading(container);
  }

  async function focusHeading(container: HTMLElement) {
    await tick();
    if (!container.isConnected) return;
    container.closest("[data-dialog-scroll-body]")?.scrollTo({ top: 0 });
    document.getElementById(headingId)?.focus({ preventScroll: true });
  }

  function matches({
    expected,
    saved,
  }: {
    expected: ParticipantSurveyAnswer | null;
    saved: NonNullable<typeof question>;
  }) {
    if (saved.isStale) return false;
    return expected === null
      ? saved.isPassed && !saved.isRequired && !saved.currentAnswer
      : saved.isCurrentAnswerValid &&
          matchesSurveyAnswer({ expected, actual: saved.currentAnswer });
  }

  async function reconcile() {
    const current = visit;
    current.state.changed = true;
    const refreshed = await query.refetch();
    if (current.signal.aborted || current !== visit) return;
    if (refreshed.isError && !hasHttpStatus(refreshed.error, 404)) return;
    if (!question || !form?.canEdit) await onrecheck();
  }

  async function submit({
    submission,
    write,
  }: {
    submission: Submission;
    write?: () => Promise<PostApiV1ConversationParticipantOnboardingSurveySaveResponse>;
  }) {
    const current = visit;
    const { signal, state } = current;
    if (state.operation) return;
    state.operation = write ? "save" : "check";
    state.failed = false;
    let reply:
      PostApiV1ConversationParticipantOnboardingSurveySaveResponse | undefined;
    try {
      const confirmed = await confirmWrite({
        signal,
        write:
          write &&
          (async () => {
            reply = await write();
          }),
        onReadError: session.reportSessionError,
        read: async () => {
          // A cached form or a refresh started before the write cannot confirm it.
          const data = await readParticipationSurvey({
            client,
            conversationSlugId: current.conversationSlugId,
            locale,
            signal,
          });
          if (!data.success) return false;
          const saved = data.questions.find(
            (item) => item.questionSlugId === submission.questionId,
          );
          return (
            saved?.answeredQuestionSemanticVersion === submission.version &&
            matches({ expected: submission.answer, saved })
          );
        },
      });
      if (signal.aborted || current !== visit) return;
      if (!confirmed) {
        state.uncertain = submission;
        return;
      }
      if (
        reply &&
        !reply.saved &&
        reply.participationStatus.status === "onboarding_required" &&
        reply.participationStatus.nextStep.kind === "survey"
      ) {
        await reconcile();
        return;
      }
      // My answers owns the summary refresh. Never refetch a new guest's
      // private answers under the anonymous key during the handoff.
      if (!reviewing && current.viewerId) {
        void cache.invalidateQueries({
          queryKey: [
            "participation-survey",
            current.conversationSlugId,
            current.viewerId,
          ],
        });
      }
      if (reply) await onstatus(reply);
      else await onrecovered();
      if (reply?.saved !== false) {
        state.uncertain = undefined;
        state.draft = undefined;
        state.changed = false;
      }
    } catch (error) {
      if (signal.aborted || current !== visit) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, [400, 409])) await reconcile();
      else if (!access.reportRestriction(error)) state.failed = true;
    } finally {
      state.operation = undefined;
    }
  }

  async function save() {
    if (!form || !question || !answer || pending || state.uncertain || !canSave)
      return;
    if (!reviewing && matches({ expected: intended, saved: question })) {
      if (!forwardToQuestion?.(form.questions.map((q) => q.questionSlugId))) {
        const current = state;
        current.operation = "save";
        try {
          await onrecheck();
        } finally {
          current.operation = undefined;
        }
      }
      return;
    }
    const submission = {
      questionId: question.questionSlugId,
      version: question.currentSemanticVersion,
      answer: intended,
    };
    const { reviewToken, currentRevision } = form;
    forgetParticipationStatus({ cache, conversationSlugId });
    await submit({
      submission,
      write: async () => {
        const { data } = await boundedBallotRequest({
          signal: visit.signal,
          request: (signal) =>
            postApiV1ConversationParticipantOnboardingSurveySave({
              client,
              body: {
                conversationSlugId,
                reviewToken: viewerId ? reviewToken : undefined,
                questionSlugId: submission.questionId,
                expectedQuestionSemanticVersion: submission.version,
                knownSurveyRevision: currentRevision,
                answer:
                  submission.answer === null
                    ? null
                    : {
                        questionType: "choice",
                        optionSlugIds: submission.answer.selected,
                        optionTextValues: submission.answer.optionTextValues,
                      },
              },
              headers: apiLanguageHeaders(locale),
              signal,
              throwOnError: true,
            }),
        });
        return data;
      },
    });
  }
</script>

{#snippet projectReuse()}
  <p
    class="
      rounded-xl bg-sky-lightest px-3 py-2 text-sm/5 wrap-anywhere text-ink-dark
    "
  >
    <span class="font-medium">{m.participant_survey_manage_project_help()}</span
    >
  </p>
{/snippet}

{#snippet privacyDisclosure()}
  <p>
    {#if !isGathering || question?.scope === "project"}
      {m.participant_survey_export_notice()}
    {/if}
    <a
      class="font-medium text-primary-dark underline underline-offset-2"
      href={localizeHref("/legal/privacy")}
      target="_blank"
      rel="noopener noreferrer"
      >{m.settings_privacy_policy()}<span
        aria-hidden="true"
        class="
          ms-1 icon-[lucide--external-link] inline-block size-3.5
          align-text-bottom
        "
      ></span></a
    >
  </p>
{/snippet}

{#snippet actions()}
  {#if form}
    {#if state.failed}
      <p class="w-full" role="status">{m.participant_survey_save_error()}</p>
    {/if}
    <ParticipantSurveyActions
      form={`${fieldId}-preview-form`}
      editing={reviewing}
      current={page + 1}
      total={form.questions.length}
      pending={state.operation === "save"}
      disabled={pending || !canSave}
      {onprevious}
    />
  {/if}
{/snippet}

{#if state.uncertain}
  {@const submission = state.uncertain}
  <p role="status">{m.settings_change_unconfirmed()}</p>
  <Button
    variant="neutral"
    loading={working}
    onclick={() => void submit({ submission })}>{m.org_check_again()}</Button
  >
{:else if access.restriction === "all"}
  <p role="status">{access.notice}</p>
{:else}
  {#if !conflict && (state.changed || (!working && state.draft && form && state.draft.reviewToken !== form.reviewToken))}
    <p role="status">{m.participant_survey_changed()}</p>
  {/if}
  {#if readFailed}
    <ReadRetry
      message={m.participant_conversation_load_error()}
      loading={query.isFetching || state.operation === "retry"}
      disabled={working && state.operation !== "retry"}
      retry={() => void retryForm()}
    />
  {/if}
  {#if question && field && response && form?.canEdit}
    {#key `${viewerId ?? ""}:${conversationSlugId}:${field.id}:${question.currentSemanticVersion}`}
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
            {#if conflict}
              <div
                class="
                  mb-3 grid gap-2 rounded-xl bg-sky-lightest px-3 py-2 text-sm
                  wrap-anywhere
                "
              >
                <div role="status">
                  <p class="font-medium">{m.editor_conflict_current()}</p>
                  {#if typeof savedAnswer === "string"}
                    <p
                      >{savedAnswer === "skipped"
                        ? m.participant_survey_manage_skipped()
                        : m.participant_survey_manage_unanswered()}</p
                    >
                  {:else}
                    {#each savedAnswer.selected as id (id)}
                      {@const option = field.options.find(
                        (item) => item.id === id,
                      )}
                      {@const text =
                        option?.allowsText &&
                        surveyOptionText({
                          id,
                          values: savedAnswer.optionTextValues,
                        })}
                      <p dir="auto"
                        >{labels.options.get(id) ?? option?.label ?? id}</p
                      >
                      {#if text}
                        <p dir="auto" class="whitespace-pre-wrap">{text}</p>
                      {/if}
                    {/each}
                  {/if}
                </div>
                <Button
                  type="button"
                  class="justify-self-start"
                  variant="neutral"
                  size="control"
                  disabled={pending}
                  onclick={keepEditing}>{m.editor_keep_editing()}</Button
                >
              </div>
            {/if}
            <ProjectSurveyPreview
              onprompt={({ id, prompt }: { id: string; prompt: string }) => {
                if (id === questionId) state.displayedPrompt = prompt;
              }}
              id={fieldId}
              dir={getTextDirection()}
              question={{
                ...field,
                prompt: labels.prompt,
                options: field.options.map((option) => ({
                  ...option,
                  label: labels.options.get(option.id) ?? option.label,
                })),
              }}
              translation={control}
              disclosure={question.scope === "project"
                ? projectReuse
                : undefined}
              {privacyDisclosure}
              displays={{ [field.id]: question.choiceDisplay }}
              {page}
              {response}
              {pending}
              onadvance={() => void save()}
            />
          {/snippet}
        </SurveyQuestionTranslation>
      </div>
    {/key}
  {:else if !readFailed && (query.isPending || query.isFetching)}
    <ActivitySkeleton view="form" />
  {:else if !readFailed}
    <Button
      class="justify-self-start"
      variant="neutral"
      loading={state.operation === "retry"}
      disabled={working && state.operation !== "retry"}
      onclick={() => void retryForm()}>{m.auth_retry()}</Button
    >
  {/if}
{/if}
