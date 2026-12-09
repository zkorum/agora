<script lang="ts">
  import { tick } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import {
    EMAIL_UPDATE_ACTIVITY_LIMIT,
    EMAIL_UPDATE_SUBJECT_LIMIT,
    type EmailUpdateInput,
    validateEmailUpdateBody,
    validateEmailUpdateSubject,
  } from "$logic/agora/email-update.js";
  import type { WorkspaceProject } from "$logic/agora/project-creation.js";
  import { formatCharacterCount } from "$logic/shared/format-amount.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Field from "$ui/shared/field.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import { MAX_LENGTH_CONVERSATION_EMAIL_UPDATE } from "../../../../../shared/src/shared.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import type { EmailUpdateActivity } from "./email-update-activity.js";
  import EmailUpdateConversationPicker from "./email-update-conversation-picker.svelte";
  import {
    emailUpdateReplaceOptions,
    isPreviousEmailUpdatePage,
  } from "./email-update-navigation.js";
  import EmailUpdateRecipientPreview from "./email-update-recipient-preview.svelte";

  let {
    project,
    activities,
    fixedActivity,
    initialActivityId,
    sentHref,
    onrecord,
  }: {
    project: WorkspaceProject;
    activities: readonly EmailUpdateActivity[];
    fixedActivity: EmailUpdateActivity | undefined;
    initialActivityId?: string;
    sentHref: string;
    onrecord: (input: EmailUpdateInput) => void;
  } = $props();

  const uid = $props.id();
  const register = getEditorRegistration();
  let subject = $state("");
  let body = $state("");
  const initialIds = $derived(
    initialActivityId === undefined ? [] : [initialActivityId],
  );
  let chosen = $derived<ReadonlySet<string>>(new Set(initialIds));
  let attempted = $state(false);
  let acknowledged = $state(false);
  let sendStatus = $state<
    "ready" | "recorded" | "record-failed" | "navigation-failed"
  >("ready");
  let decision = $state.raw<{ afterClose?: () => void }>();
  let stayFocus: HTMLElement | undefined;
  const selected = $derived(
    fixedActivity
      ? [fixedActivity]
      : activities.filter(({ id }) => chosen.has(id)),
  );
  const subjectText = $derived(subject.trim());
  const bodyText = $derived(body.trim());
  const subjectValidation = $derived(validateEmailUpdateSubject(subjectText));
  const bodyValidation = $derived(validateEmailUpdateBody(bodyText));
  const subjectIssueMessages = {
    "too-long": m.email_update_compose_subject_limit,
    controls: m.email_update_compose_subject_controls,
    required: m.email_update_compose_subject_required,
  };
  const bodyIssueMessages = {
    "too-long": m.email_update_compose_body_limit,
    required: m.email_update_compose_body_required,
  };
  const subjectError = $derived(
    subjectValidation.issue && subjectIssueMessages[subjectValidation.issue](),
  );
  const bodyError = $derived(
    bodyValidation.issue && bodyIssueMessages[bodyValidation.issue](),
  );
  const scopeError = $derived(
    !selected.length || selected.length > EMAIL_UPDATE_ACTIVITY_LIMIT,
  );
  const version = $derived({
    projectSlug: project.projectSlug,
    activities: selected,
    subject: subjectText,
    body: bodyText,
    record: onrecord,
  });
  let review = $state.raw<typeof version>();
  const reviewCurrent = $derived(
    review?.projectSlug === project.projectSlug &&
      review.record === onrecord &&
      review.subject === subjectText &&
      review.body === bodyText &&
      review.activities.length === selected.length &&
      review.activities.every(
        (activity, index) =>
          activity.id === selected[index].id &&
          activity.title === selected[index].title &&
          activity.kind === selected[index].kind &&
          activity.method === selected[index].method,
      ),
  );
  const canConfirm = $derived(
    acknowledged && reviewCurrent && !decision && sendStatus === "ready",
  );
  const canEdit = $derived(
    sendStatus === "ready" || sendStatus === "record-failed",
  );
  const selectionChanged = $derived(
    chosen.size !== initialIds.length ||
      initialIds.some((id) => !chosen.has(id)),
  );
  const dirty = $derived(
    canEdit && (subject !== "" || body !== "" || selectionChanged),
  );

  function guardEdits() {
    if (!dirty) return;
    // Let the workspace replay the original destination (including history deltas)
    // after *all* open editor decisions have resolved. Do not start a second goto.
    return register?.({
      needsDecision: () => dirty,
      requestClose(afterClose) {
        if (decision) return;
        const active = document.activeElement;
        stayFocus = active instanceof HTMLElement ? active : undefined;
        decision = { afterClose };
      },
    });
  }
  function discard() {
    const next = decision?.afterClose;
    stayFocus = undefined;
    decision = undefined;
    subject = "";
    body = "";
    chosen = new Set(initialIds);
    attempted = false;
    acknowledged = false;
    review = undefined;
    sendStatus = "ready";
    next?.();
  }
  function choose(ids: readonly string[]) {
    if (
      fixedActivity ||
      review ||
      decision ||
      ids.length > EMAIL_UPDATE_ACTIVITY_LIMIT
    )
      return;
    chosen = new Set(ids);
  }
  async function simulateTest(event: SubmitEvent) {
    event.preventDefault();
    if (review || decision) return;
    attempted = true;
    if (subjectError || bodyError || scopeError) {
      await tick();
      const field = subjectError ? "subject" : bodyError ? "body" : "scope";
      document.getElementById(`${uid}-${field}`)?.focus();
      return;
    }
    review = version;
    acknowledged = false;
    await tick();
    document.getElementById(`${uid}-review`)?.focus();
  }
  async function returnToEdit() {
    if (!canEdit || decision) return;
    review = undefined;
    acknowledged = false;
    sendStatus = "ready";
    await tick();
    document.getElementById(`${uid}-subject`)?.focus();
  }
  async function confirmSend() {
    if (!canConfirm || !review) return;
    // Finalize synchronously before navigation. Losing the navigation result
    // must never turn a retry or double click into a second history record.
    sendStatus = "recorded";
    try {
      review.record({
        subject: review.subject,
        body: review.body,
        activityIds: review.activities.map(({ id }) => id),
      });
    } catch {
      sendStatus = "record-failed";
      return;
    }
    try {
      if (isPreviousEmailUpdatePage(sentHref)) window.history.back();
      else await goto(sentHref, emailUpdateReplaceOptions());
    } catch {
      sendStatus = "navigation-failed";
    }
  }
</script>

<div {@attach guardEdits} class="min-w-0">
  {#if review}
    <Panel>
      <div class="grid min-w-0 gap-5">
        <div>
          <h2
            tabindex="-1"
            id={`${uid}-review`}
            class="text-title-sm font-semibold"
            >{m.email_update_compose_review()}</h2
          >
          <p class="mt-1 text-sm text-ink-light"
            >{m.email_update_compose_test_result()}</p
          >
        </div>
        <EmailUpdateRecipientPreview
          {project}
          activities={review.activities}
          subject={review.subject}
          body={review.body}
        />
        <div class="grid gap-2">
          <h3 class="font-semibold">{m.email_update_compose_policy_title()}</h3>
          <p id={`${uid}-policy`} class="text-sm text-ink-light"
            >{m.email_update_compose_policy()}</p
          >
          <CheckboxField
            label={m.email_update_compose_acknowledge()}
            required
            aria-describedby={`${uid}-policy`}
            bind:checked={acknowledged}
            disabled={sendStatus !== "ready" || !reviewCurrent}
          />
        </div>
        {#if !reviewCurrent && sendStatus === "ready"}
          <p role="alert" class="text-red-darkest"
            >{m.email_update_compose_review_stale()}</p
          >
        {/if}
        {#if sendStatus === "record-failed" || sendStatus === "navigation-failed"}
          <p role="alert" class="text-red-darkest"
            >{sendStatus === "record-failed"
              ? m.email_update_compose_record_failed()
              : m.email_update_compose_navigation_failed()}</p
          >
        {/if}
        <div class="flex flex-wrap justify-end gap-2">
          <Button
            variant="neutral"
            size="control"
            disabled={!canEdit || decision !== undefined}
            onclick={returnToEdit}>{m.email_update_compose_edit()}</Button
          >
          <Button
            variant="solid"
            size="control"
            disabled={!canConfirm}
            onclick={confirmSend}>{m.email_update_compose_confirm()}</Button
          >
        </div>
      </div>
    </Panel>
  {:else}
    <Panel>
      <form class="grid min-w-0 gap-5" novalidate onsubmit={simulateTest}>
        <Field
          label={m.email_update_compose_subject()}
          bind:value={subject}
          inputProps={{ id: `${uid}-subject`, dir: "auto", required: true }}
          hint={formatCharacterCount({
            count: subjectValidation.count,
            limit: EMAIL_UPDATE_SUBJECT_LIMIT,
          })}
          error={attempted || subjectText ? subjectError : undefined}
        />
        <Field
          label={m.email_update_compose_body()}
          bind:value={body}
          multiline
          textareaProps={{
            id: `${uid}-body`,
            dir: "auto",
            required: true,
            rows: 8,
          }}
          placeholder={m.email_update_compose_body_hint()}
          hint={formatCharacterCount({
            count: bodyValidation.count,
            limit: MAX_LENGTH_CONVERSATION_EMAIL_UPDATE,
          })}
          error={attempted || bodyText ? bodyError : undefined}
        />
        <fieldset class="grid min-w-0 gap-1">
          <legend class="mb-1 font-semibold"
            >{m.email_update_compose_activities()}</legend
          >
          {#if fixedActivity}
            <p class="text-sm text-ink-light"
              >{m.email_update_compose_fixed_activity()}</p
            >
          {:else if activities.length}
            <p
              id={`${uid}-scope-hint`}
              class={[
                "text-sm",
                attempted && scopeError ? "text-red-darkest" : "text-ink-light",
              ]}>{m.email_update_compose_choose_activities()}</p
            >
            <EmailUpdateConversationPicker
              {activities}
              {selected}
              triggerId={`${uid}-scope`}
              hintId={`${uid}-scope-hint`}
              onchange={choose}
            />
          {/if}
          {#if !activities.length}
            <p class="text-sm text-ink-light"
              >{m.email_update_compose_no_activities()}</p
            >
          {/if}
        </fieldset>
        <div class="flex justify-end">
          <Button
            type="submit"
            variant="solid"
            size="control"
            disabled={!activities.length}
            >{m.email_update_compose_test()}</Button
          >
        </div>
      </form>
    </Panel>
  {/if}
  <EditorDecisionDialog
    mode={decision ? "discard" : undefined}
    dir={getTextDirection()}
    discardDescription={m.email_update_compose_discard()}
    oncancel={() => {
      decision = undefined;
    }}
    onresolve={discard}
    onclosefocus={(event: Event) => {
      if (!stayFocus?.isConnected) return;
      event.preventDefault();
      stayFocus.focus({ preventScroll: true });
      stayFocus = undefined;
    }}
  />
</div>
