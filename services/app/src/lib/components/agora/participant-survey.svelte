<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    type MockVerificationMethod,
    mockVerificationMethods,
  } from "$logic/agora/participant-verification.js";
  import type { ParticipantOnboardingStep } from "$state/agora/participant-onboarding.js";
  import type {
    ParticipantSurveyFlow,
    ParticipantSurveyScope,
  } from "$state/agora/participant-surveys.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import ConfirmationActions from "$ui/shared/confirmation-actions.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import { showStatusToast, showSuccessToast } from "$ui/shared/toast.js";
  import type { DialogProps } from "$ui/shared/view-types.js";

  import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
  import ParticipantOnboardingVerification from "./participant-onboarding-verification.svelte";
  import { participantSurveyHeading } from "./participant-survey-heading.js";
  import type { ParticipantSurveyNavigation } from "./participant-survey-navigation.js";
  import ParticipantSurveySummary from "./participant-survey-summary.svelte";
  import ProjectSurveyNavigation from "./project-survey-navigation.svelte";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import type { BeginParticipantSurvey } from "./view-types.js";

  let {
    flow,
    navigation,
    dir = getTextDirection(),
    activityOpen,
    step,
    onverified,
    focusAfterFinish,
  }: {
    flow: ParticipantSurveyFlow;
    navigation: ParticipantSurveyNavigation;
    dir?: "ltr" | "rtl";
    activityOpen: boolean;
    step: ParticipantOnboardingStep;
    onverified: (method: MockVerificationMethod) => void;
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
    method: MockVerificationMethod;
    step: "contact" | "code";
  }>();
  const verificationStep = $derived.by(() => {
    if (!verification) return undefined;
    if (choice?.requirement === verification) return choice;
    const methods = mockVerificationMethods[verification];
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
  let lastMethod: MockVerificationMethod | undefined;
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
    | "title"
    | "description"
    | "headingRole"
    | "backAction"
    | "children"
    | "footer"
  > & { focus: () => boolean };

  const screen = $derived.by((): SurveyScreen | undefined => {
    if (verification)
      return {
        title: m.participant_verification_title(),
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
        description: [
          emailUpdates.scope === "project"
            ? m.participant_email_project()
            : m.participant_email_conversation(),
          m.participant_email_updates_optional(),
        ].join(" · "),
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
        backAction: summaryBack,
        footer: withdrawalActions,
        focus: () => focusFirst([`${id}-cancel`]),
      };
    if (stage) {
      const editing = flow.editingQuestion;
      const { title, intro } = participantSurveyHeading({
        scope: stage.scope,
        isFirstQuestion: stage.isFirstQuestion && !editing,
      });
      return {
        title,
        description: intro,
        backAction: editing ? summaryBack : undefined,
        children: questionBody,
        footer: editing ? editActions : questionNavigation,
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
    // Close/Escape dismiss the whole sheet; browser Back from its child
    // returns to the summary that opened that child.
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
  function verified(value: MockVerificationMethod) {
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
  function chooseMethod(method: MockVerificationMethod) {
    if (!verification || busy()) return;
    lastMethod = method;
    choice = { requirement: verification, method, step: "contact" };
  }
  function requestCode() {
    if (verificationStep?.step !== "contact" || busy()) return;
    choice = { ...verificationStep, step: "code" };
    void focusAfterRender();
  }
  async function verificationBack() {
    if (busy()) return;
    if (!verificationStep) {
      close();
      return;
    }
    if (verificationStep.step === "code") {
      choice = { ...verificationStep, step: "contact" };
      await focusAfterRender();
    } else if (mockVerificationMethods[verificationStep.requirement].length > 1)
      choice = undefined;
    else close();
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

{#snippet summaryBack()}
  <DialogBackButton
    iconOnly
    label={m.participant_activity_back()}
    onclick={returnToSummary}
  />
{/snippet}

{#snippet verificationBody()}
  {#if verification}
    {#key verificationStep?.method}
      <div {@attach focusOnMount}>
        <ParticipantOnboardingVerification
          {id}
          methods={mockVerificationMethods[verification]}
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
  <Button variant="neutral" size="control" onclick={verificationBack}
    >{m.participant_activity_back()}</Button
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
  <div class="contents" {@attach focusOnMount}>
    <Button
      id={`${id}-decline-email-updates`}
      variant="neutral"
      size="control"
      onclick={() => {
        chooseEmailUpdates(false);
      }}
    >
      {m.participant_email_updates_decline()}
    </Button>
    <Button
      variant="solid"
      size="control"
      onclick={() => {
        chooseEmailUpdates(true);
      }}
    >
      {m.participant_email_updates_accept()}
    </Button>
  </div>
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

{#snippet questionBody()}
  {#if stage}
    {#key stage.scope}
      <div {@attach focusOnMount}>
        <ProjectSurveyPreview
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

{#snippet editActions()}
  <Button variant="neutral" size="control" onclick={returnToSummary}
    >{m.project_create_cancel()}</Button
  >
  <Button
    type="submit"
    form={`${id}-preview-form`}
    variant="solid"
    size="control">{m.conversation_settings_save()}</Button
  >
{/snippet}

{#snippet questionNavigation()}
  {#if stage}
    <ProjectSurveyNavigation
      form={`${id}-preview-form`}
      page={stage.page}
      total={stage.total}
      backLabel={m.participant_activity_back()}
      allowFirstBack
      onprevious={() => void navigate("back")}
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
  variant="survey"
  backAction={screen?.backAction}
  children={screen?.children}
  footer={screen?.footer}
  headingRole={screen?.headingRole ?? "compact"}
  title={screen?.title ?? ""}
  description={screen?.description}
  closeLabel={m.participant_activity_close_survey()}
  {dir}
  contentProps={{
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
        previous.resume();
        return;
      }
      if (focusOpener(opener) || focusOpener(focusAfterFinish()))
        event.preventDefault();
    },
  }}
/>
