<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    postApiV1ConversationParticipantSurveyWithdraw,
    postApiV1ConversationParticipantSurveyWithdrawStatus,
  } from "#lib/api/generated/sdk.gen.js";
  import {
    forgetParticipationStatus,
    participationSurveyOptions,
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
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { surveyOptionText } from "$logic/agora/participant-survey-answer.js";
  import type { ParticipantSurveyScope } from "$state/agora/participant-surveys.svelte.js";
  import type { SurveyQuestionBody } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";

  import LiveParticipationSurvey from "./live-participation-survey.svelte";
  import ParticipantReportSurveyActions from "./participant-report-survey-actions.svelte";
  import ParticipantSurveySummary from "./participant-survey-summary.svelte";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { needsSurveyAnswerConfirmation } from "./survey-answer-confirmation.js";
  import { getSurveyEntry } from "./survey-entry.js";
  import SurveyQuestionTranslation from "./survey-question-translation.svelte";
  import type { LiveSurveyQuestion } from "./view-types.js";

  let {
    client,
    conversationSlugId,
    locale,
    viewerId,
    isGathering,
    resultsHeadingId,
  }: {
    client: Client;
    conversationSlugId: string;
    locale: Locale;
    viewerId: string | undefined;
    isGathering: boolean;
    resultsHeadingId: string;
  } = $props();
  const entry = getSurveyEntry();
  const access = getParticipationAccess();
  const session = getProjectManagementSession();
  const id = $derived(`${resultsHeadingId}-my-answers`);
  const cache = useQueryClient();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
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
  const readFailed = $derived(
    showReadRetry(query) || query.data?.success === false,
  );
  function selectedOptions({
    isPassed,
    currentAnswer,
    options,
  }: NonNullable<typeof form>["questions"][number]) {
    if (isPassed) return [];
    if (!currentAnswer) return undefined;
    const selected = new Set(currentAnswer.optionSlugIds);
    return options
      .filter(({ optionSlugId }) => selected.has(optionSlugId))
      .map(({ optionSlugId: id, optionText: label, allowsText }) => ({
        id,
        label,
        text: allowsText
          ? surveyOptionText({ id, values: currentAnswer.optionTextValues })
          : undefined,
      }));
  }
  const scopes: ParticipantSurveyScope[] = ["project", "activity"];
  const byId = $derived(
    new Map(form?.questions.map((q) => [q.questionSlugId, q])),
  );
  const sections = $derived(
    scopes
      .map((scope) => {
        const questions = (form?.questions ?? []).filter(
          (q) => (q.scope ?? "activity") === scope,
        );
        const savedQuestionId = questions.find(
          (q) => q.answeredQuestionSemanticVersion !== undefined || q.isStale,
        )?.questionSlugId;
        return {
          scope,
          savedQuestionId,
          canWithdraw: savedQuestionId !== undefined,
          questions: questions.map((q) => {
            const needsConfirmation = needsSurveyAnswerConfirmation(q);
            return {
              id: q.questionSlugId,
              prompt: q.questionText,
              required: q.isRequired,
              needsConfirmation,
              stale:
                !needsConfirmation &&
                (q.isStale || (!!q.currentAnswer && !q.isCurrentAnswerValid)),
              selectedOptions:
                needsConfirmation && !q.currentAnswer ? [] : selectedOptions(q),
            };
          }),
        };
      })
      .filter((section) => section.questions.length),
  );
  const started = $derived(sections.some((section) => section.canWithdraw));
  const incomplete = $derived(form?.surveyGate.canParticipate === false);
  type Action =
    | { kind: "edit"; questionId: string }
    | {
        kind: "withdraw";
        target:
          { scope: "activity" } | { scope: "project"; questionId: string };
        reviewToken: string;
      };
  let summary = $state<string>();
  let child = $state.raw<{
    visit: string;
    action: Action;
    focus: string;
    finished?: boolean;
  }>();
  const action = $derived(
    child && page.state.surveyVisit === child.visit ? child.action : undefined,
  );
  const open = $derived(
    !!summary && (summary === page.state.surveyVisit || !!action),
  );
  let survey = $state.raw<LiveSurveyQuestion>();
  const editScreen = $derived(
    action?.kind === "edit" ? survey?.screen() : undefined,
  );
  let busy = $state(false);
  let uncertain = $state(false);
  let notice = $state("");
  async function visit(surveyVisit: string) {
    try {
      await goto((page.shallow?.url ?? page.url).href, {
        shallow: true,
        state: { ...page.state, surveyVisit },
      });
    } catch {
      notice = m.authoring_action_failed();
    }
  }
  function review() {
    notice = "";
    child = undefined;
    summary = crypto.randomUUID();
    return visit(summary);
  }
  function returnToSummary() {
    if (action && !busy) history.back();
  }
  function begin(next: Action, trigger: HTMLElement) {
    if (next.kind === "edit" && !access.canAnswerSurvey) return;
    notice = "";
    uncertain = false;
    child = { visit: crypto.randomUUID(), action: next, focus: trigger.id };
    void visit(child.visit);
  }
  function withdraw({
    scope,
    trigger,
  }: {
    scope: ParticipantSurveyScope;
    trigger: HTMLElement;
  }) {
    const savedQuestionId = sections.find(
      (section) => section.scope === scope,
    )?.savedQuestionId;
    if (savedQuestionId === undefined || !form || readFailed || busy) return;
    begin(
      {
        kind: "withdraw",
        reviewToken: form.reviewToken,
        target:
          scope === "project"
            ? { scope, questionId: savedQuestionId }
            : { scope },
      },
      trigger,
    );
  }
  function focusSummary() {
    if (!open || action || !child) return;
    const focus = child.focus;
    if (child.finished) child = undefined;
    void restoreFocus(focus);
  }
  async function restoreFocus(focus: string) {
    await tick();
    if (open && !action)
      (
        document.getElementById(focus) ??
        document.getElementById(`${id}-retry`) ??
        document.getElementById(`${id}-summary`)
      )?.focus();
  }
  $effect(focusSummary);
  async function finish(changed = false) {
    const current = action;
    if (!current || !child || child.finished) return;
    // Back during the refresh must not leave a completed edit in Forward.
    child = { ...child, finished: true };
    busy = true;
    try {
      forgetParticipationStatus({ cache, conversationSlugId });
      void cache.invalidateQueries({ queryKey: ["activity-survey-report"] });
      await cache.invalidateQueries({ queryKey: ["participation-survey"] });
      if (controller.signal.aborted || action !== current) return;
      notice = changed ? m.participant_survey_changed() : "";
      history.back();
    } finally {
      busy = false;
    }
  }
  async function remove() {
    if (action?.kind !== "withdraw" || busy || !viewerId) return;
    const expectedViewerId = viewerId;
    const current = action;
    const { target, reviewToken } = current;
    const request = {
      client,
      signal: controller.signal,
      throwOnError: true,
    } as const;
    busy = true;
    try {
      forgetParticipationStatus({ cache, conversationSlugId });
      const confirmed = await confirmWrite({
        signal: controller.signal,
        write: uncertain
          ? undefined
          : () =>
              boundedBallotRequest({
                signal: controller.signal,
                request: (signal) =>
                  postApiV1ConversationParticipantSurveyWithdraw({
                    ...request,
                    signal,
                    body: {
                      conversationSlugId,
                      scope: target.scope,
                      reviewToken,
                    },
                  }),
              }),
        read: async () =>
          (
            await boundedBallotRequest({
              signal: controller.signal,
              request: (signal) =>
                postApiV1ConversationParticipantSurveyWithdrawStatus({
                  ...request,
                  signal,
                  body: { conversationSlugId, target, expectedViewerId },
                  cache: "no-store",
                }),
            })
          ).data.withdrawn,
        onReadError: (error) => {
          session.reportSessionError(error);
          notice = m.settings_change_unconfirmed();
        },
      });
      if (action !== current || controller.signal.aborted) return;
      uncertain = !confirmed;
      if (confirmed) await finish();
      else notice = m.settings_change_unconfirmed();
    } catch (error) {
      if (controller.signal.aborted || action !== current) return;
      session.reportSessionError(error);
      if (hasHttpStatus(error, 409)) await finish(true);
      else notice = m.participant_conversation_load_error();
    } finally {
      busy = false;
    }
  }
  function focusTarget() {
    // Review is first when present. Withdrawing the last answer may leave
    // only Answer survey, or remove the entire row on a closed activity.
    return (
      document.getElementById(`${id}-actions`)?.querySelector("button") ??
      document.getElementById(resultsHeadingId)
    );
  }
  async function start({ trigger }: { trigger: HTMLElement }) {
    if (!access.canAnswerSurvey) return;
    await entry()?.requestParticipation({
      action: "survey",
      opener: trigger,
      focusFallback: focusTarget,
    });
    if (!controller.signal.aborted) await query.refetch();
  }
</script>

{#snippet reading(
  questionId: string,
  scope: ParticipantSurveyScope,
  render: SurveyQuestionBody,
)}
  {@const question = byId.get(questionId)}
  {#if question}
    <SurveyQuestionTranslation
      {conversationSlugId}
      {locale}
      {scope}
      questionSlugId={questionId}
      sourceContent={question}
      displayContent={question.displayContent}
      children={render}
    />
  {:else}
    {@render render()}
  {/if}
{/snippet}

{#snippet retry()}
  <Button
    id={`${id}-retry`}
    class="justify-self-start"
    variant="neutral"
    loading={query.isFetching}
    onclick={() => void query.refetch()}>{m.auth_retry()}</Button
  >
{/snippet}

{#if !open && readFailed && !hasHttpStatus(query.error, 404)}
  {@render retry()}
{/if}
{#if sections.length && (started || (incomplete && !form?.isClosed && access.canAnswerSurvey))}
  <ParticipantReportSurveyActions
    headingId={id}
    id={`${id}-actions`}
    required={incomplete}
    saved={started}
    {review}
    begin={form?.isClosed || readFailed || !access.canAnswerSurvey
      ? undefined
      : start}
  />
{/if}
{#if open}
  {#snippet summaryBack()}
    <DialogBackButton
      label={m.participant_survey_my_answers()}
      disabled={busy}
      onclick={returnToSummary}
    />
  {/snippet}
  <Dialog
    open
    variant={editScreen ? "survey-question" : "survey"}
    headingRole="compact"
    questionHeading={editScreen?.questionHeading}
    title={editScreen?.title ?? m.participant_survey_my_answers()}
    backAction={action?.kind === "edit" ? summaryBack : undefined}
    footer={editScreen?.footer}
    dir={getTextDirection()}
    closeLabel={m.workspace_dialog_close()}
    closeDisabled={busy}
    rootProps={{
      onOpenChange: (value) => {
        if (!value && !busy) history.go(action ? -2 : -1);
      },
    }}
    contentProps={{
      onEscapeKeydown(event: KeyboardEvent) {
        if (action?.kind !== "edit") return;
        event.preventDefault();
        returnToSummary();
      },
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        focusTarget()?.focus();
      },
    }}
  >
    <div class="grid gap-3">
      {#if notice}<p role="status">{notice}</p>{/if}
      {#if action?.kind === "withdraw"}
        {@const scope = action.target.scope}
        {@const stale = !uncertain && form?.reviewToken !== action.reviewToken}
        <Button variant="quiet" disabled={busy} onclick={returnToSummary}
          >{m.project_create_cancel()}</Button
        >
        {#if stale && !busy}
          <p role="status">{m.participant_survey_changed()}</p>
        {:else if !uncertain}
          <ParticipantSurveySummary
            {id}
            {reading}
            sections={sections.filter((section) => section.scope === scope)}
            activityOpen={false}
          />
        {/if}
        {#if isGathering && scope === "activity"}
          <p>{m.participant_survey_withdraw_gathering_help()}</p>
        {:else}
          <p>
            {scope === "project"
              ? m.participant_survey_withdraw_project_help()
              : m.participant_survey_withdraw_activity_help()}
          </p>
          <p class="text-sm/5 wrap-anywhere text-ink-light">
            {m.participant_survey_withdraw_exports()}
          </p>
        {/if}
        <Button
          variant="danger"
          loading={busy}
          disabled={stale}
          onclick={() => void remove()}
          >{uncertain
            ? m.org_check_again()
            : action.target.scope === "project"
              ? m.participant_survey_manage_withdraw_project()
              : m.participant_survey_manage_withdraw_activity()}</Button
        >
      {:else if action?.kind === "edit"}
        <LiveParticipationSurvey
          bind:this={survey}
          {isGathering}
          {client}
          {conversationSlugId}
          {locale}
          {viewerId}
          reviewing
          onprevious={returnToSummary}
          disabled={!form?.canEdit || !!child?.finished}
          resolution={{ kind: "question", questionSlugId: action.questionId }}
          onstatus={({ saved }) => finish(!saved)}
          onrecovered={() => finish()}
          onrecheck={() => finish(true)}
        />
      {:else}
        <div id={`${id}-summary`} tabindex="-1" class="grid gap-3">
          {#if readFailed}
            <p role="status">{m.participant_conversation_load_error()}</p>
            {@render retry()}
          {/if}
          <ParticipantSurveySummary
            {id}
            {reading}
            {sections}
            activityOpen={access.canAnswerSurvey &&
              !!form?.canEdit &&
              !readFailed &&
              !busy}
            onedit={({
              questionId,
              trigger,
            }: {
              questionId: string;
              trigger: HTMLElement;
            }) => {
              begin({ kind: "edit", questionId }, trigger);
            }}
            onwithdraw={readFailed || busy ? undefined : withdraw}
          />
        </div>
      {/if}
    </div>
  </Dialog>
{/if}
