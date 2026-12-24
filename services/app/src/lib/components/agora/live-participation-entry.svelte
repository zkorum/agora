<script lang="ts">
  import {
    CancelledError,
    createQuery,
    skipToken,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, onMount, tick, untrack } from "svelte";

  import {
    readSessionForLogin,
    refreshActiveSession,
  } from "#lib/api/active-session.js";
  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    postApiV1ConversationParticipantOnboardingConsentRead,
    postApiV1ConversationParticipantOnboardingConsentSave,
  } from "#lib/api/generated/sdk.gen.js";
  import {
    forgetParticipationStatus,
    type ParticipationEntry,
    type ParticipationResult,
    type ParticipationStatus,
    participationStatusOptions,
  } from "#lib/api/participation-onboarding.js";
  import { phonePolicyOptions } from "#lib/api/phone-sign-in.js";
  import { readUncachedOutcome } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection, type Locale } from "#lib/paraglide/runtime.js";
  import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import ParticipantEmailUpdateActions from "$ui/agora/participant-email-update-actions.svelte";
  import { emailUpdateDescription } from "$ui/agora/participant-email-update-description.js";
  import { signInEntry } from "$ui/agora/sign-in-entry.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import DialogBackButton from "$ui/shared/dialog-back-button.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import { dismissToast, showSuccessToast } from "$ui/shared/toast.js";

  import AccountCredentialForm from "./account-credential-form.svelte";
  import LiveParticipationSurvey from "./live-participation-survey.svelte";
  import { createOnboardingNavigation } from "./onboarding-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SignInDialog from "./sign-in-dialog.svelte";
  import type { LiveSurveyQuestion } from "./view-types.js";
  import { backThroughWorkspaceEntries } from "./workspace-history.js";

  let {
    conversationSlugId,
    continuationHref,
    locale,
    viewerId,
    isClosed,
    isGathering,
    confirmActivity,
    onBlocked,
  }: {
    conversationSlugId: string;
    continuationHref?: string;
    locale: Locale;
    viewerId: string | undefined;
    isClosed: boolean;
    isGathering: boolean;
    confirmActivity: () => Promise<boolean>;
    onBlocked: () => void;
  } = $props();

  type Step = Extract<
    ParticipationStatus,
    { status: "onboarding_required" }
  >["nextStep"];
  type ConsentScope = Extract<Step, { kind: "email_updates" }>["scope"];
  interface Visit {
    opener: HTMLElement;
    initialViewerId: string | undefined;
    viewerId: string | undefined;
    controller: AbortController;
    blocked?: boolean;
    resumesAction?: boolean;
    oncheckingchange?: (checking: boolean) => void;
    settle?: (result: ParticipationResult) => void;
    focusFallback?: () => HTMLElement | null;
  }
  const session = getProjectManagementSession();
  // An iframe shares its host's browser history. Keep the same question
  // trail and Back controls there, but move only the local cursor.
  let embeddedVisit = $state<string>();
  const visitToken = $derived(
    continuationHref ? embeddedVisit : page.state.participationVisit,
  );
  const navigation = createOnboardingNavigation({
    currentToken: () => visitToken,
    async push(participationVisit) {
      if (continuationHref) {
        embeddedVisit = participationVisit;
        return;
      }
      await goto(page.url.href, {
        shallow: true,
        persistState: true,
        state: {
          ...page.state,
          participationVisit,
          participationCode: undefined,
          accountPhoneCode: undefined,
        },
      });
    },
    move({ delta, token }) {
      if (continuationHref) {
        embeddedVisit = token;
        return;
      }
      // A credential form can own one extra shallow entry above the trail.
      const code = page.state.participationCode ?? page.state.accountPhoneCode;
      history.go(!token && code ? delta - 1 : delta);
    },
  });
  const loginLabel = $derived(signInEntry(session.isGuest).label);
  const cache = useQueryClient();
  let visit = $state.raw<Visit>();
  let firstEntry = $state<string>();
  let status = $state.raw<ParticipationStatus>();
  let working = $state(false);
  let slowCheck = $state(false);
  let showLogin = $state(false);
  let confirmingGuest = $state(false);
  let authenticatedUserId = $state<string>();
  const readyToastId = $props.id();
  let failure = $state<"request" | "guest">();
  let uncertainConsent = $state.raw<{
    scope: ConsentScope;
    enabled: boolean;
  }>();
  let step = $derived(
    status?.status === "onboarding_required" ? status.nextStep : undefined,
  );
  const consent = $derived(
    !isClosed && !failure && step?.kind === "email_updates" ? step : undefined,
  );
  const surveyFailure = $derived(
    !isClosed && step?.kind === "survey" && !!failure,
  );
  let survey = $state.raw<LiveSurveyQuestion>();
  const surveyScreen = $derived(
    step?.kind === "survey" ? survey?.screen() : undefined,
  );
  // The first question may follow a login or consent step on the same entry.
  // Only a distinct shallow entry has a previous question to return to.
  const hasPreviousQuestion = $derived(
    step?.kind === "survey" &&
      firstEntry !== undefined &&
      visitToken !== undefined &&
      visitToken !== firstEntry,
  );
  const title = $derived.by(() => {
    if (step?.kind === "survey")
      return surveyScreen?.title ?? m.polis_analysis_survey();
    if (step?.kind === "email_updates")
      return m.participant_email_updates_title();
    if (step?.kind === "account" && step.purpose === "login") return loginLabel;
    if (step && "purpose" in step) return m.participant_verification_title();
    return m.participant_survey_welcome_title();
  });
  const owned = $derived(
    visit !== undefined &&
      (showLogin
        ? authenticatedUserId === undefined || authenticatedUserId === viewerId
        : confirmingGuest || visit.viewerId === viewerId),
  );
  const phonePolicy = createQuery(() =>
    step?.kind === "identity" &&
    step.purpose === "credential" &&
    owned &&
    session.client
      ? phonePolicyOptions({ client: session.client })
      : { queryKey: ["participation-phone-policy"], queryFn: skipToken },
  );
  const dir = $derived(getTextDirection());
  let wasClosed = false;
  let observedViewer: string | undefined;

  function isCurrent(current: Visit) {
    return visit === current && current.viewerId === viewerId;
  }

  function reset(result: ParticipationResult = { kind: "interrupted" }) {
    navigation.reset();
    if (working && !status) visit?.oncheckingchange?.(false);
    visit?.settle?.(result);
    visit?.controller.abort();
    visit = undefined;
    embeddedVisit = undefined;
    firstEntry = undefined;
    working = false;
    slowCheck = false;
    showLogin = false;
    confirmingGuest = false;
    authenticatedUserId = undefined;
    status = undefined;
    failure = undefined;
    uncertainConsent = undefined;
  }
  onDestroy(() => {
    dismissToast(readyToastId);
    reset();
  });
  let reloadTarget: string | undefined;
  function unwindReload() {
    reloadTarget = undefined;
    if (continuationHref || visit || !visitToken || !("navigation" in window))
      return;
    const href = page.url.href;
    const current = window.navigation.currentEntry;
    if (!current || location.href !== href) return;
    const code = page.state.participationCode ?? page.state.accountPhoneCode;
    const path: [string, ...string[]] = code ? [href, href] : [href];
    const target = window.navigation.entries()[current.index - path.length];
    if (backThroughWorkspaceEntries(path)) reloadTarget = target.key;
  }
  function recoverInitialVisit() {
    if (!("navigation" in window) || navigating.from || !visitToken) return;
    const load = performance.getEntriesByType("navigation").at(0);
    const activation = window.navigation.activation;
    if (
      !(load instanceof PerformanceNavigationTiming) ||
      load.type !== "reload" ||
      load.name !== page.url.href ||
      (activation &&
        activation.entry.key !== window.navigation.currentEntry?.key)
    )
      return;
    unwindReload();
  }
  beforeNavigate(({ from, to, type }) => {
    if (type !== "popstate") reloadTarget = undefined;
    if (from && from.url.href !== to?.url.href) {
      reloadTarget = undefined;
      if (visit && !status && !showLogin) reset();
    }
  });
  afterNavigate(({ from, to }) => {
    if (from && from.url.href !== to?.url.href) {
      dismissToast(readyToastId);
      reset();
    }
  });

  function observeStep() {
    const token = visitToken;
    untrack(() => {
      if (reloadTarget) {
        if (window.navigation.currentEntry?.key === reloadTarget)
          unwindReload();
        else reloadTarget = undefined;
      }
      navigation.restore({
        token,
        onExit: () => void finishClose(),
        onQuestion: (questionSlugId) => {
          if (!visit || !owned) return;
          // Ignore any later completion from the question we just left.
          visit = { ...visit };
          working = false;
          failure = undefined;
          status = {
            status: "onboarding_required",
            nextStep: {
              kind: "survey",
              routeResolution: { kind: "question", questionSlugId },
            },
          };
        },
      });
    });
  }
  $effect(observeStep);
  onMount(recoverInitialVisit);

  function observeViewer() {
    if (viewerId !== observedViewer) {
      observedViewer = viewerId;
      dismissToast(readyToastId);
    }
    if (visit && !owned) close({ kind: "interrupted" });
  }
  $effect(observeViewer);

  function observeClosure() {
    const closed = isClosed;
    if (closed !== wasClosed)
      forgetParticipationStatus({ cache, conversationSlugId });
    if (closed) {
      dismissToast(readyToastId);
      // Reopening must not revive an initial click whose check was in flight.
      untrack(() => {
        if (visit) visit.blocked = true;
        if (visit && !status && !showLogin) reset();
      });
    }
    if (!closed && wasClosed) {
      untrack(() => {
        if (visit && !showLogin) void check(visit);
      });
    }
    wasClosed = closed;
  }
  $effect(observeClosure);

  // Parent route updates can reevaluate both props without changing the
  // reader. The shared survey query follows its own observers, not this entry.
  const statusViewerId = $derived(viewerId);
  const statusSlug = $derived(conversationSlugId);
  function releaseParticipationStatus() {
    const queryKey = ["participation-status", statusSlug, statusViewerId];
    return () => {
      cache.removeQueries({ queryKey });
    };
  }
  $effect(releaseParticipationStatus);

  function close(result?: ParticipationResult) {
    navigation.leave(() => void finishClose(result));
  }

  function previousQuestion() {
    if (working) return;
    if (hasPreviousQuestion) navigation.back();
    else close();
  }

  function focusRetry(node: HTMLElement) {
    // A recovered answer can remount and focus its legend in the same turn.
    const frame = requestAnimationFrame(() => {
      node.querySelector("button")?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }

  async function finishClose(result?: ParticipationResult) {
    if (result?.kind === "ready") {
      // The viewer or activity can change during the history traversal.
      if (!visit || !isCurrent(visit) || isClosed || visit.blocked)
        result = undefined;
      else if (!visit.resumesAction)
        showSuccessToast({
          id: readyToastId,
          message: m.participant_onboarding_ready_notice(),
        });
    }
    const opener = visit?.opener;
    const focusFallback = visit?.focusFallback;
    const currentViewer = viewerId;
    // Login or the first guest answer can change the writer before a later
    // step is cancelled. Return the confirmed owner so the editor keeps its
    // draft. An unrelated session change still interrupts the visit.
    const changedOwner =
      visit && isCurrent(visit) && visit.initialViewerId !== viewerId;
    reset(
      result ?? (changedOwner ? { kind: "returned", viewerId } : undefined),
    );
    await tick();
    // A nested editor releases its busy state only after its admission
    // promise settles. Give it a render before focusing the submit button.
    if (opener?.matches(":disabled"))
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    if (viewerId !== currentViewer || visit) return;
    if (opener?.isConnected && !opener.closest("[hidden]"))
      opener.focus({ preventScroll: true });
    if (document.activeElement === document.body)
      focusFallback?.()?.focus({ preventScroll: true });
  }

  async function present(next: ParticipationStatus) {
    const current = visit;
    if (!current) return;
    if (next.status === "ready") {
      const ready = await confirmActivity();
      if (!isCurrent(current)) return;
      close(ready ? { kind: "ready", viewerId, onboarded: true } : undefined);
      return;
    }
    const resolution =
      next.status === "onboarding_required" && next.nextStep.kind === "survey"
        ? next.nextStep.routeResolution
        : undefined;
    await navigation.enter(
      resolution?.kind === "question" ? resolution.questionSlugId : undefined,
    );
    if (!isCurrent(current)) return;
    firstEntry ??= visitToken;
    failure = undefined;
    status = next;
    if (next.status === "blocked") {
      current.blocked = true;
      onBlocked();
    } else if (
      next.nextStep.kind === "account" &&
      next.nextStep.purpose === "login" &&
      !continuationHref
    ) {
      beginLogin();
    }
  }

  async function check(
    current: Visit,
    initial?: Parameters<ParticipationEntry["requestParticipation"]>[0],
  ) {
    const client = session.client;
    if (!client || !isCurrent(current) || working) return;
    working = true;
    if (!surveyFailure) failure = undefined;
    const oncheckingchange = status ? undefined : current.oncheckingchange;
    oncheckingchange?.(true);
    let timer: number | undefined;
    if (
      !current.oncheckingchange &&
      initial?.action !== "vote" &&
      !initial?.onpresent
    ) {
      timer = window.setTimeout(() => {
        if (isCurrent(current)) slowCheck = true;
      }, 250);
    }
    try {
      if (failure === "guest") {
        const reader = await confirmSurveyViewer(current);
        if (!reader) return;
        current = reader;
      }
      const active = await readSessionForLogin({ client, queryClient: cache });
      if (!isCurrent(current)) return;
      const confirmedId =
        active.kind === "signed-in" || active.kind === "guest"
          ? active.userId
          : undefined;
      if (confirmedId !== current.viewerId) {
        close();
        return;
      }
      const options = participationStatusOptions({
        client,
        conversationSlugId,
        locale,
        viewerId: current.viewerId,
        sessionKind: active.kind,
        allowRecentStatus: initial?.allowRecentStatus === true,
      });
      let next: ParticipationStatus;
      try {
        next = await cache.query(options);
      } catch (error) {
        // A reconnect or settings change can retire an in-flight status read.
        // Replace it once, only while the same visit still needs a decision.
        if (!(error instanceof CancelledError)) throw error;
        if (!isCurrent(current) || isClosed) return;
        next = await cache.query(options);
      }
      if (!isCurrent(current)) return;
      if (initial && next.status === "ready" && !isClosed) {
        reset({ kind: "ready", viewerId, onboarded: false });
        return;
      }
      if (isClosed) {
        close();
        return;
      }
      initial?.onpresent?.();
      await present(next);
    } catch (error) {
      if (isCurrent(current)) {
        initial?.onpresent?.();
        session.reportSessionError(error);
        // Entering without a question would erase the current Back destination.
        if (!status) await navigation.enter();
        if (isCurrent(current)) failure = "request";
      }
    } finally {
      window.clearTimeout(timer);
      if (isCurrent(current)) {
        oncheckingchange?.(false);
        working = false;
        slowCheck = false;
      }
    }
  }

  export const requestParticipation: ParticipationEntry["requestParticipation"] =
    async (request) =>
      new Promise<ParticipationResult>((settle) => {
        if (!session.client || isClosed || visit) {
          settle({ kind: "interrupted" });
          return;
        }
        const current = {
          opener: request.opener,
          initialViewerId: viewerId,
          viewerId,
          controller: new AbortController(),
          resumesAction: request.action !== "survey",
          oncheckingchange: request.oncheckingchange,
          settle,
          focusFallback: request.focusFallback,
        };
        dismissToast(readyToastId);
        visit = current;
        void check(current, request);
      });

  export const showParticipationRejection: ParticipationEntry["showParticipationRejection"] =
    ({ status: rejection, opener }) => {
      forgetParticipationStatus({ cache, conversationSlugId });
      reset();
      dismissToast(readyToastId);
      visit = {
        opener,
        initialViewerId: viewerId,
        viewerId,
        controller: new AbortController(),
      };
      void present(rejection);
    };

  function beginLogin() {
    showLogin = true;
  }

  async function finishLogin() {
    if (!showLogin || !visit) return;
    const userId = authenticatedUserId;
    if (!userId || userId !== session.userId) {
      close();
      return;
    }
    const previous = visit;
    // The shared session updates before the workspace's participant reader.
    await tick();
    if (visit !== previous || userId !== viewerId) {
      if (visit === previous) close();
      return;
    }
    visit = { ...previous, viewerId: userId };
    // The completed login step must not remount its dialog while the fresh
    // status is loading; it would compete with the original action for focus.
    showLogin = false;
    authenticatedUserId = undefined;
    recheckAfterVerification(visit);
  }

  function recheckAfterVerification(current: Visit) {
    status = undefined;
    navigation.leave(() => {
      firstEntry = undefined;
      if (isCurrent(current)) void check(current);
    });
  }

  async function recoverConsent() {
    const current = visit;
    const choice = uncertainConsent;
    const client = session.client;
    if (!current || !choice || !client || !isCurrent(current) || working)
      return;
    failure = undefined;
    working = true;
    const { signal } = current.controller;
    try {
      const result = await readUncachedOutcome({
        signal,
        read: async () => {
          const { data } =
            await postApiV1ConversationParticipantOnboardingConsentRead({
              client,
              body: { conversationSlugId },
              signal,
              cache: "no-store",
              throwOnError: true,
            });
          return data;
        },
      });
      if (!isCurrent(current)) return;
      if (
        result.state === (choice.enabled ? "enabled" : "disabled") &&
        result.scope === choice.scope
      ) {
        uncertainConsent = undefined;
        working = false;
        await check(current);
      }
    } catch (error) {
      if (isCurrent(current)) session.reportSessionError(error);
    } finally {
      if (isCurrent(current)) working = false;
    }
  }

  async function saveConsent({
    scope,
    enabled,
  }: {
    scope: ConsentScope;
    enabled: boolean;
  }) {
    const current = visit;
    const client = session.client;
    if (
      !current ||
      !client ||
      !isCurrent(current) ||
      working ||
      uncertainConsent ||
      isClosed
    )
      return;
    working = true;
    failure = undefined;
    try {
      forgetParticipationStatus({ cache, conversationSlugId });
      const { data } =
        await postApiV1ConversationParticipantOnboardingConsentSave({
          client,
          body: { conversationSlugId, scope, enabled },
          signal: current.controller.signal,
          throwOnError: true,
        });
      if (!isCurrent(current)) return;
      await present(data.participationStatus);
      if (
        !data.saved &&
        data.participationStatus.status === "onboarding_required" &&
        data.participationStatus.nextStep.kind === "email_updates" &&
        data.participationStatus.nextStep.scope === scope
      )
        failure = "request";
    } catch (error) {
      if (isCurrent(current)) {
        session.reportSessionError(error);
        if (isUncertainWrite(error)) uncertainConsent = { scope, enabled };
        else failure = "request";
      }
    } finally {
      if (isCurrent(current)) working = false;
    }
    if (uncertainConsent && isCurrent(current)) await recoverConsent();
  }

  async function confirmSurveyViewer(
    current: Visit,
  ): Promise<Visit | undefined> {
    if (!isCurrent(current)) return undefined;
    const client = session.client;
    if (current.viewerId !== undefined || !client) return current;
    // Saving the first guest answer can create the device's guest identity.
    confirmingGuest = true;
    try {
      const confirmed = await refreshActiveSession({
        client,
        queryClient: cache,
      });
      await tick();
      if (visit !== current) return undefined;
      if (confirmed.kind === "guest" && confirmed.userId === viewerId) {
        visit = { ...current, viewerId: confirmed.userId };
        return visit;
      }
      failure = "guest";
    } catch (error) {
      if (visit === current) {
        session.reportSessionError(error);
        failure = "guest";
      }
    } finally {
      if (visit === current || visit?.controller === current.controller)
        confirmingGuest = false;
    }
    return undefined;
  }

  async function surveySaved({
    current,
    saved,
    next,
  }: {
    current: Visit;
    saved: boolean;
    next: ParticipationStatus;
  }) {
    const reader = saved ? await confirmSurveyViewer(current) : current;
    if (reader && isCurrent(reader)) await present(next);
  }

  async function surveyRecovered(current: Visit) {
    const reader = await confirmSurveyViewer(current);
    if (reader) await check(reader);
  }
</script>

<svelte:window
  ononline={() => {
    forgetParticipationStatus({ cache, conversationSlugId });
  }}
/>

<div role="status" class="pointer-events-none fixed inset-x-4 bottom-6 z-110">
  {#if slowCheck && !status && owned && !isClosed}
    <p
      class="
        mx-auto flex w-fit items-center gap-2 rounded-lg bg-sky-white px-4 py-3
        text-sm text-ink-dark shadow-md
      "
    >
      <Spinner />
      {m.auth_session_checking()}
    </p>
  {/if}
</div>

{#if visit && owned && showLogin && session.client}
  <SignInDialog
    client={session.client}
    participationVisit={visitToken}
    opener={visit.opener}
    returnTo="current"
    activeUserId={session.userId}
    onverifyingchange={() => {
      // The dialog also owns retries while reconciling a lost signup reply.
    }}
    onerror={session.reportSessionError}
    onauthenticated={({ userId }: { userId: string }) => {
      authenticatedUserId = userId;
    }}
    onclose={() => void finishLogin()}
  />
{:else if visit && owned && (status !== undefined || failure)}
  {@const current = visit}
  {#snippet surveyRetry()}
    <div class="w-full" {@attach !working && focusRetry}>
      <ReadRetry
        message={m.participant_conversation_load_error()}
        loading={working}
        retry={() => void check(current)}
      />
    </div>
  {/snippet}
  {#snippet emailUpdateActions()}
    {#if consent}
      {@const scope = consent.scope}
      {#key scope}
        <ParticipantEmailUpdateActions
          disabled={working}
          onchoose={(enabled: boolean) => void saveConsent({ scope, enabled })}
        />
      {/key}
    {/if}
  {/snippet}
  {#snippet body()}
    <div class="grid gap-3">
      {#if isClosed || status?.status === "blocked"}
        <p role="status">{m.moderation_submissions_closed()}</p>
        {#if !isClosed && !failure}
          <Button
            class="justify-self-start"
            variant="neutral"
            disabled={working}
            onclick={() => void check(current)}>{m.auth_retry()}</Button
          >
        {/if}
      {/if}
      {#if step?.kind === "survey" && session.client}
        {#key step.routeResolution.kind === "question" ? step.routeResolution.questionSlugId : step.routeResolution.kind}
          <LiveParticipationSurvey
            bind:this={survey}
            {isGathering}
            client={session.client}
            {conversationSlugId}
            {locale}
            {viewerId}
            disabled={isClosed || working || !!failure}
            resolution={step.routeResolution}
            forwardToQuestion={navigation.forwardToQuestion}
            onprevious={previousQuestion}
            onstatus={(result: {
              saved: boolean;
              participationStatus: ParticipationStatus;
            }) =>
              surveySaved({
                current,
                saved: result.saved,
                next: result.participationStatus,
              })}
            onrecheck={() => check(current)}
            onrecovered={() => surveyRecovered(current)}
          />
        {/key}
      {/if}
      {#if !isClosed && failure && !surveyFailure}
        <p role="status">{m.participant_conversation_load_error()}</p>
        <Button
          class="justify-self-start"
          variant="neutral"
          disabled={working}
          onclick={() => void check(current)}>{m.auth_retry()}</Button
        >
      {:else if consent && uncertainConsent}
        <p role="status">{m.settings_change_unconfirmed()}</p>
        <Button
          variant="neutral"
          disabled={working}
          onclick={() => void recoverConsent()}>{m.org_check_again()}</Button
        >
      {:else if !isClosed && step && "purpose" in step && continuationHref}
        <Button
          variant="solid"
          target="_blank"
          rel="noopener noreferrer"
          href={step.purpose === "login"
            ? `${continuationHref}?login=1`
            : continuationHref}
        >
          {step.purpose === "login" ? loginLabel : m.embed_open()} ↗
        </Button>
      {:else if !isClosed && step && "purpose" in step && step.purpose === "login"}
        {#if step.kind === "identity"}
          <p>{m.project_workspace_strong_help()}</p>
        {/if}
        <Button variant="solid" onclick={beginLogin}>{loginLabel}</Button>
      {:else if !isClosed && step && "purpose" in step && session.userId && session.client}
        {@const userId = session.userId}
        {@const method = step.kind === "identity" ? "phone" : "email"}
        {#if method === "email" || phonePolicy.data?.mode === "enabled"}
          <AccountCredentialForm
            account={{
              userId,
              settingsClient: session.client,
            }}
            {method}
            countries={phonePolicy.data?.mode === "enabled"
              ? phonePolicy.data.countryPolicy.registrationCountries
              : []}
            {dir}
            onreturn={() => {
              if (status) close();
            }}
            onattached={() => {
              recheckAfterVerification(current);
            }}
          />
        {:else if phonePolicy.isError}
          <Button
            class="justify-self-start"
            variant="neutral"
            onclick={() => void phonePolicy.refetch()}>{m.auth_retry()}</Button
          >
        {:else}
          <p role="status"
            >{phonePolicy.isPending
              ? m.participant_conversation_loading()
              : m.auth_login_unavailable()}</p
          >
        {/if}
      {/if}
    </div>
  {/snippet}
  {#snippet back()}
    <DialogBackButton
      label={m.participant_activity_back()}
      disabled={working}
      onclick={navigation.back}
    />
  {/snippet}
  <Dialog
    open
    variant={step?.kind === "survey"
      ? "survey-question"
      : consent
        ? "survey"
        : "participant-action"}
    headingRole={step?.kind === "survey"
      ? (surveyScreen?.headingRole ?? "hidden")
      : "compact"}
    {title}
    backAction={hasPreviousQuestion && (!surveyScreen || surveyFailure)
      ? back
      : undefined}
    description={consent
      ? emailUpdateDescription(consent.scope)
      : surveyScreen?.description}
    progress={surveyScreen?.progress}
    children={consent && !uncertainConsent ? undefined : body}
    footer={consent && !uncertainConsent
      ? emailUpdateActions
      : surveyFailure
        ? surveyRetry
        : surveyScreen?.footer}
    closeLabel={m.workspace_dialog_close()}
    {dir}
    closeDisabled={working}
    rootProps={{
      onOpenChange: (open) => {
        if (!open && !working) close();
      },
    }}
    contentProps={{
      onEscapeKeydown(event: KeyboardEvent) {
        if (!hasPreviousQuestion) return;
        event.preventDefault();
        if (!working) navigation.back();
      },
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
      },
      escapeKeydownBehavior: working ? "ignore" : "close",
      interactOutsideBehavior: working ? "ignore" : "close",
    }}
  />
{/if}
