<script lang="ts">
  import { onDestroy, type Snippet, tick } from "svelte";

  import {
    type ParticipantTranslationSubject,
    type ReadingText,
    type ReadingTranslation,
    requestParticipantTranslation,
  } from "#lib/api/participant-translation.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";

  import { buildContentTranslationTopic } from "../../../../../shared/src/types/sse.js";
  import { TRANSLATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import { getLiveRefresh } from "./live-refresh.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  type Mode = ReadingTranslation["mode"];
  let {
    text,
    translation,
    subject,
    locale,
    readScope,
    refresh,
    sourceLanguageLabel,
    children,
  }: {
    text: ReadingText;
    translation: ReadingTranslation | undefined;
    subject: ParticipantTranslationSubject | undefined;
    locale: Locale;
    readScope: string;
    refresh: () => Promise<{ isError: boolean }>;
    sourceLanguageLabel?: string;
    children: Snippet<[ReadingText, Snippet]>;
  } = $props();

  const session = getProjectManagementSession();
  const workspace = getWorkspaceProjects();
  const liveRefresh = getLiveRefresh();
  const requests = getTranslationRequests();
  const conversationSlugId = $derived(
    subject?.kind === "conversation" ? subject.conversationSlugId : undefined,
  );
  const sourceVersion = $derived(translation?.sourceVersion);
  const requestable = $derived(subject !== undefined);
  const hasAlternate = $derived(!!translation?.alternate);
  const pageScope = $derived(
    JSON.stringify([
      readScope,
      locale,
      workspace.participantSession.owner.userId,
    ]),
  );
  // Keep the choice, not a copy of the text. A new read can reverse the
  // default mode, revoke the alternate, or replace this revision in place.
  const scope = $derived(JSON.stringify([pageScope, subject, sourceVersion]));
  function createReading(scope: string) {
    const reading = $state<{
      scope: string;
      preferred?: Mode;
      busy: boolean;
      request?: AbortController;
      challenge?: (token: string) => void;
      interested: boolean;
      failed: boolean;
      exhausted: boolean;
    }>({
      scope,
      busy: false,
      interested: false,
      failed: false,
      exhausted: false,
    });
    return reading;
  }
  const reading = $derived(createReading(scope));
  const alternate = $derived(
    reading.preferred && reading.preferred !== translation?.mode
      ? translation?.alternate
      : undefined,
  );
  const mode = $derived(alternate ? reading.preferred : translation?.mode);
  const pending = $derived(
    translation?.status === "pending" || translation?.status === "running",
  );
  const waiting = $derived(!hasAlternate && (pending || reading.interested));
  const retryAt = $derived(
    !waiting && !hasAlternate ? requests.retryAt : undefined,
  );
  const canSubmit = $derived(
    requestable &&
      !!session.client &&
      !!translation &&
      !hasAlternate &&
      !waiting &&
      !retryAt,
  );
  const challenging = $derived(canSubmit && !!reading.challenge);
  const retryTime = $derived(
    retryAt &&
      new Intl.DateTimeFormat(locale, {
        dateStyle: "short",
        timeStyle: "medium",
      }).format(retryAt),
  );
  let trigger = $state<HTMLButtonElement | null>(null);
  let disposed = false;
  onDestroy(() => {
    disposed = true;
  });
  function isCurrent(target: typeof reading) {
    return !disposed && reading === target;
  }

  function needsTranslation() {
    return !!translation && !hasAlternate && !pending;
  }

  // Cancel a queued click or open widget on a new reader, source revision,
  // cooldown or a page read that already found pending/available work.
  function observeAdmission() {
    const target = reading;
    if (!canSubmit) return;
    return () => target.request?.abort();
  }

  async function applyCheck({
    target,
    isError,
    exhausted,
  }: {
    target: typeof reading;
    isError: boolean;
    exhausted: boolean;
  }) {
    await tick();
    if (!isCurrent(target)) return;
    target.failed = isError;
    target.exhausted = exhausted;
    if (
      !isError &&
      (hasAlternate || translation?.status === "failed" || exhausted)
    )
      target.interested = false;
  }

  async function check() {
    const target = reading;
    if (target.busy || disposed || !subject) return;
    target.busy = true;
    target.interested = true;
    target.exhausted = false;
    try {
      const { isError } = await refresh();
      await applyCheck({ target, isError, exhausted: false });
    } catch {
      if (isCurrent(target)) target.failed = true;
    } finally {
      target.busy = false;
    }
  }
  async function toggle() {
    const target = reading;
    if (!translation) return;
    if (challenging) {
      target.request?.abort();
      return;
    }
    if (translation.alternate) {
      target.preferred = mode === "original" ? "translated" : "original";
      target.interested = false;
      return;
    }
    if (target.busy || retryAt) return;
    target.preferred = "translated";
    if (waiting) {
      await check();
      return;
    }
    await translate(target);
  }

  async function translate(target: typeof reading) {
    if (!canSubmit || !isCurrent(target)) return;
    const controller = new AbortController();
    const { signal } = controller;
    target.request = controller;
    target.busy = true;
    target.exhausted = false;
    target.failed = false;

    function current() {
      return !signal.aborted && isCurrent(target) && canSubmit;
    }

    let outcome;
    try {
      outcome = await requests.request({
        signal,
        current,
        verification: { target, trigger },
        async send(token) {
          if (!session.client || !subject || !translation) return;
          return await requestParticipantTranslation({
            client: session.client,
            locale,
            body: { subject, sourceVersion: translation.sourceVersion },
            token,
          });
        },
      });
    } finally {
      target.request = undefined;
      target.busy = false;
    }
    if (!outcome || !isCurrent(target) || !needsTranslation()) return;
    if (outcome === "challenge") {
      target.failed = true;
      return;
    }
    if (outcome === "pending") {
      target.interested = true;
      return;
    }
    // Even a rejection may mean the revision or admission just changed.
    // Recover an unknown outcome only by reading, never replay the request.
    await check();
    if (outcome === "rejected" && isCurrent(target) && needsTranslation()) {
      target.failed = true;
      target.interested = false;
    }
  }

  function observeRecovery() {
    const target = reading;
    if (!liveRefresh || !waiting || !requestable || !sourceVersion) return;
    const checks = liveRefresh.recovery.watch({
      key: pageScope,
      refresh: () => refresh(),
      onResult: (result) => void applyCheck({ target, ...result }),
    });
    // Project addresses and hashed reading revisions are not SSE identifiers.
    if (!conversationSlugId) return checks.stop;
    const slug = conversationSlugId;
    const version = sourceVersion;
    const targetLanguageCode = displayLanguageCode(locale);
    const topic = buildContentTranslationTopic({
      conversationSlugId: slug,
      targetLanguageCode,
    });

    const unsubscribe = liveRefresh.subscribeTranslation({
      topic,
      onReconnect: checks.signal,
      onTranslation: (event) => {
        if (
          event.subject.kind === "conversation" &&
          event.subject.conversationSlugId === slug &&
          event.subject.sourceVersion === version &&
          event.targetLanguageCode === targetLanguageCode
        )
          checks.signal();
      },
    });
    return () => {
      checks.stop();
      unsubscribe();
    };
  }
</script>

{#snippet control()}
  {#if translation && (translation.alternate ?? subject)}
    <div
      class="flex flex-wrap items-center gap-x-2 text-sm text-ink-light"
      {@attach observeAdmission}
      {@attach observeRecovery}
    >
      <span role="status">
        {#if mode === "translated"}{m.participant_translation_translated()}
        {:else if retryTime}{m.participant_translation_limited({
            time: retryTime,
          })}
        {:else if (reading.busy && !challenging) || (waiting && !reading.failed && !reading.exhausted)}{m.participant_translation_translating()}
        {:else if !reading.challenge && (reading.failed || translation.status === "failed")}{m.authoring_action_failed()}{/if}
      </span>
      <Button
        bind:ref={trigger}
        variant="unstyled"
        class="
          relative min-h-8 rounded-sm text-start font-medium text-primary-base
          hover:underline
          focus-visible:outline-2 focus-visible:outline-primary-base
        "
        disabled={!translation.alternate && !session.client}
        aria-disabled={!hasAlternate &&
          ((reading.busy && !challenging) || !!retryAt)}
        onclick={toggle}
      >
        {challenging
          ? m.project_create_cancel()
          : waiting
            ? m.project_create_check_again()
            : mode === "translated"
              ? sourceLanguageLabel
                ? m.participant_translation_show_original_language({
                    language: sourceLanguageLabel,
                  })
                : m.participant_translation_show_original()
              : m.participant_translation_show_translation()}
      </Button>
      {#if challenging && turnstileSiteKey}
        {@const target = reading}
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
    </div>
  {/if}
{/snippet}

{@render children(alternate ?? text, control)}
