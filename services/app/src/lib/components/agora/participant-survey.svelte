<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { surveyAnswerIssue } from "$logic/agora/participant-survey-answer.js";
  import {
    type PracticeVerificationMethod,
    practiceVerificationMethods,
  } from "$logic/agora/participant-verification.js";
  import type { ParticipantOnboardingStep } from "$state/agora/participant-onboarding.js";
  import type {
    ParticipantSurveyFlow,
    ParticipantSurveyScope,
  } from "$state/agora/participant-surveys.svelte.js";
  import ParticipantEmailUpdateActions from "$ui/agora/participant-email-update-actions.svelte";
  import { emailUpdateDescription } from "$ui/agora/participant-email-update-description.js";
  import Button from "$ui/shared/button.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import { showStatusToast, showSuccessToast } from "$ui/shared/toast.js";
  import type { DialogProps } from "$ui/shared/view-types.js";

  import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
  import type { ChoiceDisplays } from "./activity-survey-config.js";
  import ParticipantOnboardingVerification from "./participant-onboarding-verification.svelte";
  import ParticipantSurveyActions from "./participant-survey-actions.svelte";
  import { participantSurveyHeading } from "./participant-survey-heading.js";
  import type { ParticipantSurveyNavigation } from "./participant-survey-navigation.js";
  import ParticipantSurveySummary from "./participant-survey-summary.svelte";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import ProjectSurveyProgress from "./project-survey-progress.svelte";
  import type { BeginParticipantSurvey } from "./view-types.js";

  let {
    flow,
    navigation,
    dir = getTextDirection(),
    activityOpen,
    activitySurveyDisplays,
    step,
    onverified,
    focusAfterFinish,
  }: {
    flow: ParticipantSurveyFlow;
    navigation: ParticipantSurveyNavigation;
    dir?: "ltr" | "rtl";
    activityOpen: boolean;
    activitySurveyDisplays?: ChoiceDisplays;
    step: ParticipantOnboardingStep;
    onverified: (method: PracticeVerificationMethod) => void;
    focusAfterFinish: () => HTMLElement | null | undefined;
  } = $props();
  const id = $props.id();
  const entry = $derived(navigation.entry);
  const report = $derived(
    flow.summaryVisit !== undefined && entry?.token === flow.summaryVisit,
  );
  const ownsAction = $derived(
    flow.visit !== undefined && (entry?.action ?? entry?.token) === flow.visit,
  );
  const stage = $derived(ownsAction && activityOpen ? flow.current : undefined);
  const withdrawalScope = $derived(
    report && ownsAction ? flow.withdrawalScope : undefined,
  );
  const summary = $derived(report && !stage && !withdrawalScope);
  const sections = $derived(summary ? flow.sections : []);
  const open = $derived(
    report || !!stage || (activityOpen && ownsAction && flow.withoutQuestions),
  );
  const verification = $derived(
    open && step.kind === "verification" ? step.requirement : undefined,
  );
  // Reading/reviewing answers never asks for email updates.
  const emailUpdates = $derived(
    open &&
      (!report || (stage && !flow.editingQuestion)) &&
      step.kind === "email_updates"
      ? step
      : undefined,
  );
  let choice = $state.raw<{
    requirement: Exclude<ParticipationMode, "guest">;
    method: PracticeVerificationMethod;
    step: "contact" | "code";
  }>();
  const verificationStep = $derived.by(() => {
    if (!verification) return undefined;
    if (choice?.requirement === verification) return choice;
    const methods = practiceVerificationMethods[verification];
    if (methods.length === 1)
      return {
        requirement: verification,
        method: methods[0],
        step: "contact" as const,
      };
    return undefined;
  });
  let navigating = false;
  // A traversal is asynchronous. Ignore repeated Back, Close, and edits
  // until Kit publishes the destination, without locking a future Forward.
  let leavingEntry: typeof entry;
  const busy = () =>
    navigating || (entry !== undefined && entry === leavingEntry);
  let lastMethod: PracticeVerificationMethod | undefined;
  let opener: HTMLElement | undefined;
  let intent:
    | {
        owner: ParticipantSurveyFlow;
        resume: () => void;
        completed: boolean;
      }
    | undefined;
  let summaryFocus: { id: string; fallback?: string } | undefined;

  type SurveyScreen = Pick<
    DialogProps,
    "title" | "description" | "headingRole" | "progress" | "children" | "footer"
  > & {
    variant?: "survey-question";
    back?: { label: string; onclick: () => void };
    focus: () => boolean;
  };

  const summaryBack = $derived({
    label: m.participant_survey_my_answers(),
    onclick: returnToSummary,
  });
  function verificationHeading(): Pick<SurveyScreen, "title" | "back"> {
    if (verificationStep?.step === "code")
      return {
        title: m.auth_code_label(),
        back: {
          label:
            verificationStep.method === "phone"
              ? m.auth_change_phone()
              : m.auth_change_email(),
          onclick: editContact,
        },
      };
    if (
      verificationStep &&
      practiceVerificationMethods[verificationStep.requirement].length > 1
    )
      return {
        title:
          verificationStep.method === "phone"
            ? m.participant_verification_phone()
            : m.participant_verification_email(),
        back: {
          label: m.participant_verification_title(),
          onclick: () => {
            if (!busy()) choice = undefined;
          },
        },
      };
    return { title: m.participant_verification_title() };
  }

  const screen = $derived.by((): SurveyScreen | undefined => {
    if (verification)
      return {
        ...verificationHeading(),
        children: verificationBody,
        footer: verificationActions,
        focus: () =>
          focusFirst([
            `${id}-code`,
            `${id}-contact`,
            lastMethod && `${id}-${lastMethod}`,
            `${id}-email`,
            `${id}-phone`,
          ]),
      };
    if (emailUpdates)
      return {
        title: m.participant_email_updates_title(),
        description: emailUpdateDescription(emailUpdates.scope),
        footer: emailUpdateActions,
        focus: () => focusFirst([`${id}-decline-email-updates`]),
      };
    if (summary)
      return {
        title: m.participant_survey_my_answers(),
        description: flow.required
          ? m.participant_survey_in_progress()
          : m.participant_survey_saved(),
        children: summaryBody,
        footer: summaryActions,
        focus: () =>
          focusFirst([
            summaryFocus?.id,
            summaryFocus?.fallback,
            `${id}-${sections[0]?.scope}`,
          ]),
      };
    if (withdrawalScope)
      return {
        title: m.participant_survey_withdraw(),
        description:
          withdrawalScope === "project"
            ? m.participant_survey_withdraw_project_help()
            : m.participant_survey_withdraw_activity_help(),
        headingRole: "confirmation",
        back: summaryBack,
        footer: withdrawalActions,
        focus: () => focusFirst([`${id}-cancel`]),
      };
    if (stage) {
      const editing = flow.editingQuestion;
      return {
        ...participantSurveyHeading({
          number: stage.pageOffset + stage.page + 1,
          isFirstQuestion: stage.isFirstQuestion && !editing,
        }),
        variant: "survey-question",
        progress: editing ? undefined : questionProgress,
        back: report ? summaryBack : undefined,
        children: questionBody,
        footer: questionActions,
        focus: () => focusFirst([`${id}-page-${stage.page}`]),
      };
    }
    return undefined;
  });

  async function enter({
    marker,
    replace,
  }: {
    marker: NonNullable<ParticipantSurveyNavigation["entry"]>;
    replace: boolean;
  }) {
    const owner = flow;
    navigating = true;
    try {
      await navigation.enter({ marker, replace });
    } catch {
      if (owner.visit !== (marker.action ?? marker.token)) return;
      if (marker.action) owner.returnToSummary();
      else owner.forgetVisit(marker.token);
      if (flow !== owner) return;
      showStatusToast({
        id: "participant-survey-open",
        message: m.authoring_action_failed(),
      });
    } finally {
      navigating = false;
    }
  }
  async function openVisit({
    trigger,
    resume,
    start,
  }: {
    trigger: HTMLElement | undefined;
    resume?: () => void;
    start: () => string | undefined;
  }) {
    if (busy() || open) return;
    const token = start();
    if (!token) return;
    opener = trigger;
    choice = undefined;
    lastMethod = undefined;
    intent = resume && { owner: flow, resume, completed: false };
    summaryFocus = undefined;
    await enter({ marker: { token }, replace: !!entry });
  }
  export const begin: BeginParticipantSurvey = async ({ trigger, resume }) => {
    if (activityOpen)
      await openVisit({
        trigger,
        resume,
        start: () =>
          flow.beginVisit() ??
          (step.kind !== "ready" ? flow.beginWithoutQuestions() : undefined),
      });
  };
  export async function beginSummary({ trigger }: { trigger: HTMLElement }) {
    await openVisit({ trigger, start: () => flow.beginSummary() });
  }

  async function drillDown({
    start,
    trigger,
    fallback,
  }: {
    start: () => string | undefined;
    trigger: HTMLElement;
    fallback?: string;
  }) {
    if (!summary || !entry || busy()) return;
    const action = start();
    if (!action) return;
    summaryFocus = { id: trigger.id, fallback };
    await enter({
      marker: { token: entry.token, action },
      replace: !!entry.action,
    });
  }
  function editQuestion({
    scope,
    questionId,
    trigger,
  }: {
    scope: ParticipantSurveyScope;
    questionId: string;
    trigger: HTMLElement;
  }) {
    if (activityOpen)
      void drillDown({
        trigger,
        start: () => flow.beginQuestion({ scope, questionId }),
      });
  }
  function requestWithdrawal({
    scope,
    trigger,
  }: {
    scope: ParticipantSurveyScope;
    trigger: HTMLElement;
  }) {
    void drillDown({
      trigger,
      fallback: `${id}-${scope}`,
      start: () => flow.beginWithdrawal(scope),
    });
  }
  function close() {
    if (!open || busy()) return;
    leavingEntry = entry;
    // Close dismisses the whole sheet, including the underlying summary.
    navigation.back(report && entry?.action ? 2 : 1);
    if (report) flow.forgetVisit(flow.visit);
  }
  function returnToSummary() {
    if (!report || !entry?.action || busy()) return;
    leavingEntry = entry;
    navigation.back(1);
    flow.returnToSummary();
  }
  function withdraw() {
    if (!withdrawalScope || busy()) return;
    leavingEntry = entry;
    navigation.back(1);
    flow.withdrawReviewedResponse();
  }
  function focusOpener(target: HTMLElement | null | undefined) {
    if (!target?.isConnected || target === document.body) return false;
    target.focus({ preventScroll: true });
    return document.activeElement === target;
  }
  function focusFirst(ids: (string | undefined)[]) {
    for (const targetId of ids) {
      const target = targetId && document.getElementById(targetId);
      if (!target) continue;
      target.focus();
      if (document.activeElement === target) return true;
    }
    return false;
  }
  // The dialog stays mounted across screen changes, including browser
  // Back/Forward. Its open autofocus only runs for the first screen.
  function focusOnMount() {
    void focusAfterRender();
  }
  async function focusAfterRender() {
    await tick();
    screen?.focus();
  }
  function finish() {
    close();
    flow.forgetVisit(flow.visit);
    if (intent) intent.completed = true;
    else
      showSuccessToast({
        id: "participant-onboarding-ready",
        message: m.participant_onboarding_ready_notice(),
      });
  }
  function verified(value: PracticeVerificationMethod) {
    if (
      verificationStep?.step !== "code" ||
      value !== verificationStep.method ||
      busy()
    )
      return;
    onverified(value);
    if (flow.withoutQuestions && step.kind === "ready") finish();
  }
  function chooseEmailUpdates(enabled: boolean) {
    if (!emailUpdates || busy()) return;
    emailUpdates.choose(enabled);
    if (flow.withoutQuestions && step.kind === "ready") finish();
  }
  function chooseMethod(method: PracticeVerificationMethod) {
    if (!verification || busy()) return;
    lastMethod = method;
    choice = { requirement: verification, method, step: "contact" };
  }
  function requestCode() {
    if (verificationStep?.step !== "contact" || busy()) return;
    choice = { ...verificationStep, step: "code" };
    void focusAfterRender();
  }
  function editContact() {
    if (verificationStep?.step !== "code" || busy()) return;
    choice = { ...verificationStep, step: "contact" };
    void focusAfterRender();
  }
  async function navigate(action: "back" | "next") {
    if (verification || emailUpdates || !stage || busy()) return;
    const outcome = action === "back" ? flow.back() : flow.next();
    if (outcome === "question") {
      await focusAfterRender();
      return;
    }
    if (outcome === "complete" && !flow.editingQuestion) finish();
    else if (report) returnToSummary();
    else close();
  }
</script>

{#snippet backButton()}
  {#if screen?.back}
    <DialogBackButton {...screen.back} />
  {/if}
{/snippet}

{#snippet verificationBody()}
  {#if verification}
    {#key verificationStep?.method}
      <div {@attach focusOnMount}>
        <ParticipantOnboardingVerification
          {id}
          methods={practiceVerificationMethods[verification]}
          selection={verificationStep}
          onrequestcode={requestCode}
          onchoose={chooseMethod}
          onverified={verified}
        />
      </div>
    {/key}
  {/if}
{/snippet}

{#snippet verificationActions()}
  <Button variant="neutral" size="control" onclick={close}
    >{m.project_create_cancel()}</Button
  >
  {#if verificationStep}
    <Button
      type="submit"
      form={`${id}-verification-form`}
      variant="solid"
      size="control"
      >{verificationStep.step === "code"
        ? m.auth_confirm()
        : m.authoring_next()}</Button
    >
  {/if}
{/snippet}

{#snippet summaryBody()}
  <div {@attach focusOnMount}>
    <ParticipantSurveySummary
      {id}
      {sections}
      {activityOpen}
      onedit={editQuestion}
      onwithdraw={requestWithdrawal}
    />
  </div>
{/snippet}

{#snippet emailUpdateActions()}
  <ParticipantEmailUpdateActions
    declineId={`${id}-decline-email-updates`}
    onchoose={chooseEmailUpdates}
  />
{/snippet}

{#snippet summaryActions()}
  {#if activityOpen && flow.required}
    <Button
      id={`${id}-continue`}
      variant="solid"
      size="control"
      onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
        void drillDown({
          trigger: event.currentTarget,
          start: () => flow.continueSurvey(),
        })}
      >{flow.hasSavedAnswers
        ? m.participant_survey_manage_continue()
        : m.participant_survey_manage_start()}</Button
    >
  {:else}
    <Button variant="solid" size="control" onclick={close}
      >{m.authoring_done()}</Button
    >
  {/if}
{/snippet}

{#snippet withdrawalActions()}
  <div class="contents" {@attach focusOnMount}>
    <ConfirmationActions
      cancelId={`${id}-cancel`}
      cancelLabel={m.project_create_cancel()}
      confirmLabel={m.participant_survey_withdraw()}
      oncancel={returnToSummary}
      onconfirm={withdraw}
    />
  </div>
{/snippet}

{#snippet questionProgress()}
  {#if stage}
    <ProjectSurveyProgress completed={stage.page} total={stage.total} />
  {/if}
{/snippet}

{#snippet questionBody()}
  {#if stage}
    {#key stage.scope}
      <div {@attach focusOnMount}>
        <ProjectSurveyPreview
          displays={stage.scope === "activity"
            ? activitySurveyDisplays
            : undefined}
          {id}
          {dir}
          question={stage.question}
          page={stage.page}
          pageOffset={stage.pageOffset}
          response={stage}
          onadvance={() => void navigate("next")}
        />
      </div>
    {/key}
  {/if}
{/snippet}

{#snippet questionActions()}
  {#if stage}
    <ParticipantSurveyActions
      form={`${id}-preview-form`}
      editing={flow.editingQuestion}
      disabled={surveyAnswerIssue({
        question: stage.question,
        answer: stage,
      }) !== undefined}
      onprevious={flow.editingQuestion
        ? returnToSummary
        : () => void navigate("back")}
    />
  {/if}
{/snippet}

<Dialog
  bind:open={
    () => open,
    (next) => {
      if (!next) close();
    }
  }
  variant={screen?.variant ?? "survey"}
  backAction={screen?.back ? backButton : undefined}
  children={screen?.children}
  footer={screen?.footer}
  headingRole={screen?.headingRole ?? "compact"}
  title={screen?.title ?? ""}
  description={screen?.description}
  progress={screen?.progress}
  closeLabel={m.participant_activity_close_survey()}
  {dir}
  contentProps={{
    onEscapeKeydown(event: KeyboardEvent) {
      if (!screen?.back) return;
      event.preventDefault();
      screen.back.onclick();
    },
    onOpenAutoFocus(event: Event) {
      if (screen?.focus()) event.preventDefault();
    },
    onCloseAutoFocus(event: Event) {
      choice = undefined;
      // Forward may restore the question, not the action that opened it.
      const previous = intent;
      intent = undefined;
      if (
        previous?.completed &&
        previous.owner === flow &&
        activityOpen &&
        step.kind === "ready" &&
        !flow.required
      ) {
        event.preventDefault();
        focusOpener(opener);
        previous.resume();
        return;
      }
      if (focusOpener(opener) || focusOpener(focusAfterFinish()))
        event.preventDefault();
    },
  }}
/>
