<script lang="ts">
  import { tick, untrack } from "svelte";

  import {
    type MappingDescriptionRequest,
    type MappingReport,
    requestMappingDescriptions,
  } from "#lib/api/mapping-report.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";

  import {
    OPINION_GROUP_DESCRIPTION_FEEDBACK_MS,
    opinionGroupDescriptionIntent,
  } from "../../../../../shared/src/opinionGroupDescriptions.js";
  import { TRANSLATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  let {
    action,
    atGroups,
    hasAllLabels,
    continueGenerating,
    activateDescriptions,
    locale,
    body,
    descriptionKey,
    refresh,
  }: {
    action: NonNullable<
      NonNullable<MappingReport["frame"]>["descriptionAction"]
    >;
    atGroups: boolean;
    hasAllLabels: boolean;
    continueGenerating: boolean;
    activateDescriptions: () => void;
    locale: Locale;
    body: MappingDescriptionRequest;
    descriptionKey: string;
    refresh: () => Promise<{ isError: boolean }>;
  } = $props();

  const session = getProjectManagementSession();
  const requests = getTranslationRequests();
  const attempt = $derived(requests.descriptionAttempts?.get(descriptionKey));
  const deadline = $derived(typeof attempt === "number" ? attempt : undefined);
  const intent = $derived(
    opinionGroupDescriptionIntent({
      action,
      activated: continueGenerating,
      attempt,
    }),
  );
  const showProgress = $derived(atGroups && !hasAllLabels);
  let elapsed = $state(Date.now());
  const pending = $derived((deadline ?? 0) > elapsed);
  const target = $state<{ challenge?: (token: string) => void }>({});
  interface ActiveRequest {
    controller: AbortController;
    intent: typeof intent;
    awaitingVerification: boolean;
  }
  let request = $state.raw<ActiveRequest>();
  const ready = $derived(
    session.identityStatus === "ready" && !!session.client && !!requests.owner,
  );
  const buttonIntent = $derived(request?.intent ?? intent);
  const showButton = $derived(
    atGroups && ready && !pending && buttonIntent !== "automatic",
  );

  function visible() {
    return ready && !document.hidden;
  }

  async function submit(trigger: HTMLButtonElement | null) {
    const ledger = requests.descriptionAttempts;
    if (
      !visible() ||
      !ledger ||
      request ||
      pending ||
      requests.retryAt ||
      (!trigger && intent !== "automatic")
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;
    const key = descriptionKey;
    const active: ActiveRequest = {
      controller,
      intent,
      awaitingVerification: false,
    };
    request = active;
    const heading = trigger?.closest("section")?.querySelector("h2");
    const current = () =>
      !signal.aborted &&
      key === descriptionKey &&
      visible() &&
      ledger === requests.descriptionAttempts;
    try {
      if (intent === "check") {
        await refresh();
        return;
      }
      const outcome = await requests.request({
        signal,
        current,
        verification: { target, trigger },
        async send(token) {
          if (!session.client || !current()) return;
          active.awaitingVerification = false;
          ledger.set(key, "uncertain");
          const result = await requestMappingDescriptions({
            client: session.client,
            signal,
            body,
            locale,
            token,
          });
          active.awaitingVerification = result === "challenge";
          return result;
        },
      });
      if (!current()) return;
      if (
        action === "generate" &&
        trigger &&
        (outcome === "pending" || outcome === "available")
      )
        activateDescriptions();
      if (outcome === "pending" || outcome === "available")
        ledger.set(key, Date.now() + OPINION_GROUP_DESCRIPTION_FEEDBACK_MS);
      else if (outcome !== "uncertain") ledger.set(key, "retry");
      if (
        outcome === "uncertain" ||
        outcome === "available" ||
        outcome === "rejected"
      )
        await refresh();
    } finally {
      if (active.awaitingVerification && ledger.get(key) === "uncertain")
        ledger.set(key, "retry");
      if (request === active) request = undefined;
      if (trigger && heading && !document.hidden) {
        await tick();
        if (
          heading.isConnected &&
          !trigger.isConnected &&
          document.activeElement === document.body
        )
          heading.focus({ preventScroll: true });
      }
    }
  }

  function resume() {
    if (!visible() || request) return;
    if (action === "pending") {
      if (!deadline)
        requests.descriptionAttempts?.set(
          descriptionKey,
          Date.now() + OPINION_GROUP_DESCRIPTION_FEEDBACK_MS,
        );
    } else if (intent === "automatic") {
      if (requests.retryAt)
        requests.descriptionAttempts?.set(descriptionKey, "retry");
      else void submit(null);
    }
  }

  function cancel() {
    request?.controller.abort();
    request = undefined;
  }

  function visibilityChanged() {
    if (document.hidden) cancel();
    else resume();
  }

  function observeReadiness() {
    if (!ready) return;
    untrack(resume);
    return cancel;
  }

  function boundProgress() {
    const end = deadline;
    if (!end) return;
    const timer = setTimeout(
      () => {
        elapsed = end;
        if (visible() && action !== "pending" && !request) void refresh();
      },
      Math.max(0, end - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }

  $effect(observeReadiness);
  $effect(boundProgress);
</script>

<svelte:document onvisibilitychange={visibilityChanged} />

{#if showProgress && pending}
  <div class="flex min-h-10 items-center px-4">
    <LoadingStatus label={m.mapping_report_preparing_group_descriptions()} />
  </div>
{:else if showProgress && request?.intent === "automatic" && !target.challenge}
  <div
    class="
      flex min-h-10 items-center px-4
      empty:hidden
    "
  >
    <LoadingStatus
      label={m.mapping_report_preparing_group_descriptions()}
      delayMs={200}
    />
  </div>
{:else if showButton}
  <Button
    variant="ghost"
    size="control"
    class="
      whitespace-normal
      aria-disabled:opacity-60
    "
    loading={!!request}
    aria-disabled={!!requests.retryAt}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
      void submit(event.currentTarget)}
  >
    {buttonIntent === "generate"
      ? m.mapping_report_generate_group_descriptions()
      : m.auth_retry()}
  </Button>
  {#if action === "generate" && !continueGenerating && intent === "retry" && !request}
    <p role="alert">{m.authoring_action_failed()}</p>
  {/if}
{/if}
{#if target.challenge && turnstileSiteKey}
  <div class="w-full max-w-80">
    <PhoneSecurityCheck
      siteKey={turnstileSiteKey}
      action={TRANSLATION_TURNSTILE_ACTION}
      ontoken={(token: string | undefined) => {
        if (token) target.challenge?.(token);
      }}
    />
  </div>
{/if}
