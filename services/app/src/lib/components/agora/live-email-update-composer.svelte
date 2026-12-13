<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import {
    ApiRequestError,
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    projectEmailEstimateOptions,
    projectEmailHistoryDetailOptions,
    projectEmailTestStatusOptions,
    projectEmailUpdateActions,
    projectEmailUpdateKey,
    type ProjectEmailUpdateReview,
    type ProjectEmailUpdateScope,
    type ProjectEmailUpdateWorkspace,
  } from "#lib/api/project-email-update.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    EMAIL_UPDATE_SUBJECT_LIMIT,
    validateEmailUpdateBody,
    validateEmailUpdateSubject,
  } from "$logic/agora/email-update.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Field from "$ui/shared/field.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { MAX_LENGTH_CONVERSATION_EMAIL_UPDATE } from "../../../../../shared/src/shared.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import EmailUpdateConversationPicker from "./email-update-conversation-picker.svelte";
  import {
    emailUpdateHref,
    isPreviousEmailUpdatePage,
  } from "./email-update-navigation.js";
  import EmailUpdateRenderedPreview from "./email-update-rendered-preview.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    scope,
    workspace,
    initialConversationSlugId,
  }: {
    scope: ProjectEmailUpdateScope;
    workspace: ProjectEmailUpdateWorkspace;
    initialConversationSlugId: string | undefined;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const register = getEditorRegistration();
  const locale = $derived(getDisplayLocale());
  const id = $props.id();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  let subject = $state("");
  let body = $state("");
  let chosen = $derived<readonly string[]>(
    initialConversationSlugId ? [initialConversationSlugId] : [],
  );
  let attempted = $state(false);
  let acknowledged = $state(false);
  let review = $state.raw<ProjectEmailUpdateReview>();
  let testAttemptId = $state<string>();
  let busy = $state<"prepare" | "test" | "send" | "check" | "cancel">();
  let issue = $state("");
  let sendOutcome = $state<"unconfirmed" | "accepted">();
  let navigationFailed = $state(false);
  let cancellationFailed = $state(false);
  let decision = $state.raw<{ resume: () => void }>();
  let previousFocus: HTMLElement | undefined;
  const fixed = $derived(
    workspace.conversations.find(
      ({ conversationSlugId }) =>
        conversationSlugId === scope.conversationSlugId,
    ),
  );
  const activities = $derived(
    workspace.conversations
      .filter(
        ({ sendingEnabled, conversationSlugId }) =>
          sendingEnabled &&
          (!scope.conversationSlugId ||
            conversationSlugId === scope.conversationSlugId),
      )
      .map(({ conversationSlugId, title }) => ({
        id: conversationSlugId,
        title,
      })),
  );
  const selected = $derived(
    activities.filter(({ id }) =>
      scope.conversationSlugId
        ? id === scope.conversationSlugId
        : chosen.includes(id),
    ),
  );
  const selection = $derived(selected.map(({ id }) => id));
  const selectionInvalid = $derived(
    !selection.length || selection.length > workspace.maxSelection,
  );
  const subjectText = $derived(subject.trim());
  const bodyText = $derived(body.trim());
  const subjectValidity = $derived(validateEmailUpdateSubject(subjectText));
  const bodyValidity = $derived(validateEmailUpdateBody(bodyText));
  const subjectMessages = {
    "too-long": m.email_update_compose_subject_limit,
    controls: m.email_update_compose_subject_controls,
    required: m.email_update_compose_subject_required,
  };
  const bodyMessages = {
    "too-long": m.email_update_compose_body_limit,
    required: m.email_update_compose_body_required,
  };
  const subjectError = $derived(
    subjectValidity.issue && subjectMessages[subjectValidity.issue](),
  );
  const bodyError = $derived(
    bodyValidity.issue && bodyMessages[bodyValidity.issue](),
  );
  const dirty = $derived(
    sendOutcome !== "accepted" &&
      (subject !== "" ||
        body !== "" ||
        chosen.length !== (initialConversationSlugId ? 1 : 0) ||
        (chosen.length > 0 && chosen[0] !== initialConversationSlugId)),
  );

  function guardEdits() {
    return register?.({
      needsDecision: () =>
        dirty || busy !== undefined || decision !== undefined,
      requestClose(resume) {
        if (!resume || busy || decision) return;
        const element = document.activeElement;
        previousFocus = element instanceof HTMLElement ? element : undefined;
        decision = { resume };
      },
    });
  }
  async function discard() {
    const request = decision;
    if (!request || busy) return;
    if (review && !sendOutcome && !(await cancelReview())) return;
    decision = undefined;
    review = undefined;
    testAttemptId = undefined;
    acknowledged = false;
    subject = "";
    body = "";
    chosen = initialConversationSlugId ? [initialConversationSlugId] : [];
    request.resume();
  }
  const estimate = createQuery(() =>
    projectEmailEstimateOptions({
      session,
      scope,
      locale,
      conversationSlugIds: !review && !selectionInvalid ? selection : undefined,
    }),
  );
  const estimateData = $derived(
    !estimate.isError || isTransientReadFailure(estimate.error)
      ? estimate.data
      : undefined,
  );
  const test = createQuery(() => {
    return {
      ...projectEmailTestStatusOptions({
        session,
        scope,
        locale,
        testAttemptId,
      }),
      staleTime: 0,
      refetchInterval: (query) => {
        const result = query.state.data;
        return query.state.status === "success" &&
          result?.success &&
          ["pending", "claimed", "attempting"].includes(result.status.state)
          ? 2000
          : false;
      },
    };
  });
  const testState = $derived(
    !test.isError && test.data?.success ? test.data.status.state : undefined,
  );
  const canSend = $derived(
    !!review &&
      !!testAttemptId &&
      testState === "provider_accepted" &&
      acknowledged &&
      !busy &&
      !cancellationFailed &&
      !sendOutcome &&
      !decision,
  );
  function current(userId: string) {
    return mounted && session.userId === userId;
  }
  async function focus(field: string) {
    await tick();
    if (mounted) document.getElementById(`${id}-${field}`)?.focus();
  }
  function describeError({
    reason,
    retryAt,
  }: {
    reason: string;
    retryAt?: string;
  }) {
    if (retryAt)
      return m.email_update_live_retry_at({
        time: new Intl.DateTimeFormat(locale, {
          dateStyle: "short",
          timeStyle: "short",
        }).format(new Date(retryAt)),
      });
    switch (reason) {
      case "missing_participant_contact_email":
        return m.email_update_live_contact_required();
      case "no_verified_test_email":
        return m.email_update_live_no_test_address();
      case "no_eligible_participants":
        return m.email_update_live_no_recipients();
      case "sending_disabled":
        return m.email_update_live_sending_disabled();
      case "delivery_already_active":
        return m.email_update_live_other_delivery();
      case "review_not_found":
      case "review_expired":
      case "review_required":
      case "review_cancelled":
        return m.email_update_live_review_expired();
      case "scope_not_found":
      case "conversation_not_in_scope":
        return m.email_update_compose_review_stale();
      case "content_invalid":
        return m.email_update_compose_record_failed();
      default:
        return m.authoring_action_failed();
    }
  }
  async function prepare(event: SubmitEvent) {
    event.preventDefault();
    if (busy || review || decision) return;
    issue = "";
    attempted = true;
    if (subjectError || bodyError || selectionInvalid) {
      await focus(subjectError ? "subject" : bodyError ? "body" : "scope");
      return;
    }
    const { client, userId } = session;
    if (!client || !userId) return;
    busy = "prepare";
    try {
      const data = await projectEmailUpdateActions({
        client,
        scope,
        locale,
      }).prepare({
        conversationSlugIds: selection,
        subject: subjectText,
        body: bodyText,
      });
      if (!current(userId)) return;
      if (data.success) {
        review = data.review;
        await focus("review");
      } else {
        issue = describeError(data.error);
      }
    } catch (error) {
      if (!current(userId)) return;
      session.reportSessionError(error);
      issue = m.email_update_compose_record_failed();
    } finally {
      busy = undefined;
    }
  }
  async function requestTest() {
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      !review ||
      cancellationFailed ||
      busy ||
      decision ||
      (testAttemptId && testState !== "failed")
    )
      return;
    const requestId = crypto.randomUUID();
    busy = "test";
    issue = "";
    acknowledged = false;
    try {
      const data = await projectEmailUpdateActions({
        client,
        scope,
        locale,
      }).test({
        updateSlugId: review.updateSlugId,
        requestId,
      });
      if (!current(userId)) return;
      if (data.success) testAttemptId = data.testAttemptId;
      else issue = describeError(data.error);
    } catch (error) {
      if (!current(userId)) return;
      session.reportSessionError(error);
      if (isUncertainWrite(error) || !(error instanceof ApiRequestError)) {
        // The server uses this request ID as the public test attempt ID.
        // Read it back instead of submitting another test.
        testAttemptId = requestId;
      } else issue = m.authoring_action_failed();
    } finally {
      busy = undefined;
    }
  }
  async function cancelReview() {
    const { client, userId } = session;
    if (!client || !userId || !review) return false;
    busy = "cancel";
    try {
      const result = await projectEmailUpdateActions({
        client,
        scope,
        locale,
      }).cancel(review.updateSlugId);
      if (!current(userId)) return false;
      if (!result.success && result.reason === "delivery_already_accepted") {
        decision = undefined;
        await showAccepted(userId);
        return false;
      }
      cancellationFailed = false;
      return true;
    } catch (error) {
      if (current(userId)) {
        session.reportSessionError(error);
        cancellationFailed = true;
        issue = m.email_update_live_cancel_unknown();
      }
      return false;
    } finally {
      busy = undefined;
    }
  }
  async function edit() {
    if (busy || sendOutcome || decision) return;
    if (!(await cancelReview())) return;
    review = undefined;
    testAttemptId = undefined;
    acknowledged = false;
    issue = "";
    await focus("subject");
  }
  async function showAccepted(userId: string) {
    if (!current(userId)) return;
    sendOutcome = "accepted";
    busy = undefined;
    void cache.invalidateQueries({
      queryKey: [projectEmailUpdateKey, userId, scope.projectManagementSlugId],
    });
    showSuccessToast({
      id: "email-update-accepted",
      message: m.email_update_live_accepted(),
    });
    const href = emailUpdateHref(scope);
    try {
      if (isPreviousEmailUpdatePage(href)) history.back();
      else await goto(href, { replace: true, state: page.state });
    } catch {
      if (current(userId)) navigationFailed = true;
    }
  }
  async function checkSend() {
    if (!review || sendOutcome !== "unconfirmed" || busy) return;
    const { userId } = session;
    if (!userId) return;
    busy = "check";
    try {
      const data = await cache.query(
        projectEmailHistoryDetailOptions({
          session,
          scope,
          locale,
          updateSlugId: review.updateSlugId,
          reconcile: true,
        }),
      );
      if (current(userId) && data.success) await showAccepted(userId);
      // Not found cannot prove the original write never committed.
    } catch (error) {
      if (current(userId)) session.reportSessionError(error);
    } finally {
      busy = undefined;
    }
  }
  async function send() {
    const { client, userId } = session;
    if (!canSend || !review || !testAttemptId || !client || !userId) return;
    busy = "send";
    issue = "";
    try {
      const data = await projectEmailUpdateActions({
        client,
        scope,
        locale,
      }).send({
        updateSlugId: review.updateSlugId,
        testAttemptId,
        displayedParticipantEstimate: review.estimatedEligibleRecipientCount,
      });
      if (!current(userId)) return;
      if (data.success) await showAccepted(userId);
      else if (data.reason === "test_used") sendOutcome = "unconfirmed";
      else {
        issue = describeError({ reason: data.reason });
        acknowledged = false;
        if (
          data.reason === "test_not_found" ||
          data.reason === "test_not_accepted"
        )
          void test.refetch();
      }
    } catch (error) {
      if (!current(userId)) return;
      session.reportSessionError(error);
      if (
        isUncertainWrite(error) ||
        !(error instanceof ApiRequestError) ||
        hasHttpStatus(error, 409)
      )
        sendOutcome = "unconfirmed";
      else {
        issue = m.authoring_action_failed();
        acknowledged = false;
      }
    } finally {
      busy = undefined;
    }
    if (sendOutcome === "unconfirmed") await checkSend();
  }
</script>

{#snippet counts(participants: number, owners: number)}
  <p class="text-sm text-ink-light"
    >{m.email_update_live_counts({
      participants: formatExactAmount(participants),
      owners: formatExactAmount(owners),
    })}</p
  >
{/snippet}

<div {@attach guardEdits} class="min-w-0">
  <Panel>
    {#if review}
      <div class="grid min-w-0 gap-5">
        <div class="grid gap-1">
          <h2
            tabindex="-1"
            id={`${id}-review`}
            class="text-title-sm font-semibold"
            >{m.email_update_compose_review()}</h2
          >
          <p class="text-sm text-ink-light"
            >{m.email_update_compose_test_result()}</p
          >
          <p class="text-sm text-ink-light"
            >{m.email_update_live_test_to({
              email: review.testDestinationEmail,
            })}</p
          >
          {@render counts(
            review.estimatedEligibleRecipientCount,
            review.requiredOwnerCopyCount,
          )}
        </div>
        <EmailUpdateRenderedPreview html={review.preview.html} />
        {#if sendOutcome === "accepted"}
          <p role="status">{m.email_update_live_accepted()}</p>
          {#if navigationFailed}
            <Button
              class="justify-self-start"
              variant="neutral"
              href={emailUpdateHref(scope)}>{m.email_update_sent()}</Button
            >
          {/if}
        {:else if sendOutcome === "unconfirmed"}
          <p role="alert">{m.email_update_live_send_unknown()}</p>
          <Button
            class="justify-self-start"
            variant="neutral"
            loading={busy === "check"}
            disabled={!!busy}
            onclick={checkSend}
          >
            {m.email_update_live_check_send()}
          </Button>
        {:else}
          <div class="grid justify-items-start gap-2">
            {#if !testAttemptId || testState === "failed"}
              {#if testState === "failed"}<p role="status"
                  >{m.email_update_live_test_failed()}</p
                >{/if}
              <Button
                variant="neutral"
                loading={busy === "test"}
                disabled={!!busy || !!decision || cancellationFailed}
                onclick={requestTest}
              >
                {m.email_update_live_test()}
              </Button>
            {:else if testState === "provider_accepted"}
              <p role="status">{m.email_update_live_test_accepted()}</p>
            {:else}
              <p role="status"
                >{test.isError || test.data?.success === false
                  ? m.email_update_live_test_unknown()
                  : m.email_update_live_test_pending()}</p
              >
              <Button
                variant="neutral"
                loading={test.isFetching}
                disabled={!!busy || test.isFetching}
                onclick={() => void test.refetch()}
              >
                {m.email_update_live_check_test()}
              </Button>
            {/if}
          </div>
          <div class="grid gap-2">
            <h3 class="font-semibold"
              >{m.email_update_compose_policy_title()}</h3
            >
            <p id={`${id}-policy`} class="text-sm text-ink-light"
              >{m.email_update_compose_policy()} {m.email_disclosure()}</p
            >
            <CheckboxField
              label={m.email_update_compose_acknowledge()}
              required
              aria-describedby={`${id}-policy`}
              bind:checked={acknowledged}
              disabled={testState !== "provider_accepted" ||
                !!busy ||
                cancellationFailed}
            />
          </div>
          {#if issue}<p role="alert" class="text-red-darkest">{issue}</p>{/if}
          <div class="flex flex-wrap justify-end gap-2">
            <Button
              variant="neutral"
              size="control"
              disabled={!!busy || !!decision}
              onclick={edit}>{m.email_update_compose_edit()}</Button
            >
            <Button
              variant="solid"
              size="control"
              disabled={!canSend}
              loading={busy === "send"}
              onclick={send}>{m.email_update_compose_confirm()}</Button
            >
          </div>
        {/if}
      </div>
    {:else}
      <form class="grid min-w-0 gap-5" novalidate onsubmit={prepare}>
        <fieldset disabled={!!busy} class="grid min-w-0 gap-5">
          <Field
            label={m.email_update_compose_subject()}
            bind:value={subject}
            inputProps={{ id: `${id}-subject`, dir: "auto", required: true }}
            hint={formatCharacterCount({
              count: subjectValidity.count,
              limit: EMAIL_UPDATE_SUBJECT_LIMIT,
            })}
            error={attempted || subjectText ? subjectError : undefined}
          />
          <Field
            label={m.email_update_compose_body()}
            bind:value={body}
            multiline
            textareaProps={{
              id: `${id}-body`,
              dir: "auto",
              required: true,
              rows: 8,
            }}
            placeholder={m.email_update_compose_body_hint()}
            hint={formatCharacterCount({
              count: bodyValidity.count,
              limit: MAX_LENGTH_CONVERSATION_EMAIL_UPDATE,
            })}
            error={attempted || bodyText ? bodyError : undefined}
          />
          <fieldset class="grid min-w-0 gap-1">
            <legend class="mb-1 font-semibold"
              >{m.email_update_compose_activities()}</legend
            >
            {#if fixed}
              <p class="text-sm text-ink-light"
                >{m.email_update_compose_fixed_activity()}</p
              >
            {:else if activities.length}
              <p
                id={`${id}-scope-hint`}
                class={[
                  "text-sm",
                  attempted && selectionInvalid
                    ? "text-red-darkest"
                    : "text-ink-light",
                ]}>{m.email_update_compose_choose_activities()}</p
              >
              <EmailUpdateConversationPicker
                {activities}
                {selected}
                triggerId={`${id}-scope`}
                hintId={`${id}-scope-hint`}
                maxSelection={workspace.maxSelection}
                onchange={(ids: readonly string[]) => {
                  if (!busy) chosen = ids;
                }}
              />
            {/if}
            {#if !activities.length}<p class="text-sm text-ink-light"
                >{m.email_update_compose_no_activities()}</p
              >{/if}
          </fieldset>
        </fieldset>
        {#if estimateData?.success}
          {@render counts(
            estimateData.estimatedEligibleRecipientCount,
            estimateData.requiredOwnerCopyCount,
          )}
        {:else if estimateData?.success === false}
          <p role="status">{describeError({ reason: estimateData.reason })}</p>
        {/if}
        {#if estimate.isError && !selectionInvalid}
          <div role="status" class="flex flex-wrap items-center gap-2">
            <p>{m.email_update_live_estimate_error()}</p>
            <Button
              variant="neutral"
              loading={estimate.isFetching}
              onclick={() => void estimate.refetch()}
              >{m.project_create_retry()}</Button
            >
          </div>
        {/if}
        {#if !workspace.testDestinationEmail}<p role="status"
            >{m.email_update_live_no_test_address()}</p
          >{/if}
        {#if issue}<p role="alert" class="text-red-darkest">{issue}</p>{/if}
        <div class="flex justify-end">
          <Button
            type="submit"
            variant="solid"
            size="control"
            disabled={!!busy ||
              !!decision ||
              !activities.length ||
              !workspace.testDestinationEmail}
            loading={busy === "prepare"}>{m.email_update_live_review()}</Button
          >
        </div>
      </form>
    {/if}
  </Panel>
  <EditorDecisionDialog
    mode={decision ? "discard" : undefined}
    pending={busy === "cancel"}
    errorMessage={cancellationFailed ? issue : undefined}
    dir={getTextDirection()}
    discardDescription={sendOutcome === "unconfirmed"
      ? m.email_update_live_send_unknown()
      : m.email_update_compose_discard()}
    oncancel={() => {
      decision = undefined;
    }}
    onresolve={discard}
    onclosefocus={(event: Event) => {
      if (!previousFocus?.isConnected) return;
      event.preventDefault();
      previousFocus.focus({ preventScroll: true });
      previousFocus = undefined;
    }}
  />
</div>
