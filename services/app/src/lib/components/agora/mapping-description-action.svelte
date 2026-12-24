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

  import { TRANSLATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  let {
    action,
    showProgress,
    reportUpdatedAt,
    locale,
    body,
    descriptionKey,
    refresh,
  }: {
    action: NonNullable<
      NonNullable<MappingReport["frame"]>["descriptionAction"]
    >;
    showProgress: boolean;
    reportUpdatedAt: number;
    locale: Locale;
    body: MappingDescriptionRequest;
    descriptionKey: string;
    refresh: () => Promise<{ isError: boolean }>;
  } = $props();

  const session = getProjectManagementSession();
  const requests = getTranslationRequests();
  const feedbackMs = 30_000;
  const deadline = $derived(requests.descriptionDeadlines?.get(descriptionKey));
  let elapsed = $state(Date.now());
  const pending = $derived((deadline ?? 0) > elapsed);
  const target = $state<{ challenge?: (token: string) => void }>({});
  let request = $state.raw<AbortController>();
  let sending = $state.raw<AbortController>();
  let failedReadAt = $state<number>();
  let failed = $state(false);
  const ready = $derived(
    session.identityStatus === "ready" && !!session.client && !!requests.owner,
  );

  async function verify() {
    const controller = new AbortController();
    request = controller;
    try {
      const result = await refresh();
      if (controller.signal.aborted) return;
      failedReadAt = result.isError ? reportUpdatedAt : undefined;
      failed = !result.isError && action === "generate";
    } finally {
      if (request === controller) request = undefined;
    }
  }

  function visible() {
    return ready && !document.hidden;
  }

  async function submit(trigger: HTMLButtonElement | null) {
    const ledger = requests.descriptionDeadlines;
    if (
      !visible() ||
      !ledger ||
      request ||
      pending ||
      failedReadAt === reportUpdatedAt ||
      requests.retryAt ||
      (action === "automatic" && ledger.has(descriptionKey))
    )
      return;
    failed = false;
    const controller = new AbortController();
    const { signal } = controller;
    request = controller;
    const heading = trigger?.closest("section")?.querySelector("h2");
    const current = () =>
      !signal.aborted && visible() && ledger === requests.descriptionDeadlines;
    try {
      const outcome = await requests.request({
        signal,
        current,
        verification: { target, trigger },
        async send(token) {
          if (!session.client || !current()) return;
          ledger.set(descriptionKey, 0);
          sending = controller;
          try {
            return await requestMappingDescriptions({
              client: session.client,
              signal,
              body,
              locale,
              token,
            });
          } finally {
            if (sending === controller) sending = undefined;
          }
        },
      });
      if (!current()) return;
      if (outcome === "pending") {
        ledger.set(descriptionKey, Date.now() + feedbackMs);
      } else if (outcome === "challenge") {
        failed = true;
      } else if (outcome) {
        await verify();
      }
    } finally {
      if (request === controller) request = undefined;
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
        requests.descriptionDeadlines?.set(
          descriptionKey,
          Date.now() + feedbackMs,
        );
    } else if (action === "automatic") {
      void submit(null);
    } else if (deadline !== undefined && !pending && !failed) {
      void verify();
    }
  }

  function cancel() {
    request?.abort();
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
        if (action === "generate") resume();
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
{:else if showProgress && action === "automatic" && request && sending === request}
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
{:else if action === "generate" && ready}
  <Button
    variant="ghost"
    size="control"
    class="
      whitespace-normal
      aria-disabled:opacity-60
    "
    loading={!!request}
    aria-disabled={!!requests.retryAt || failedReadAt === reportUpdatedAt}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
      void submit(event.currentTarget)}
  >
    {m.mapping_report_generate_group_descriptions()}
  </Button>
  {#if failed}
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
