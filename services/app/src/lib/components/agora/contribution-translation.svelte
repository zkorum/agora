<script lang="ts">
  import { type Snippet, untrack } from "svelte";

  import {
    type ContributionDisplay,
    type ContributionSubject,
    matchesContribution,
    requestContributionTranslation,
  } from "#lib/api/contribution-translation.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { displayLanguageCode } from "$logic/shared/display-language.js";
  import Button from "$ui/shared/button.svelte";

  import { buildContentTranslationTopic } from "../../../../../shared/src/types/sse.js";
  import { TRANSLATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import { getLiveRefresh } from "./live-refresh.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getReportChoices,
    type TranslationChoice,
  } from "./report-translations.svelte.js";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  type Answers = Extract<
    ContributionDisplay["content"],
    { answers: unknown }
  >["answers"];
  let {
    subject,
    displayContent,
    locale,
    enabled = true,
    text,
    answers,
  }: { locale: Locale; enabled?: boolean } & (
    | {
        subject: Extract<
          ContributionSubject,
          { kind: "opinion" | "ranking_item" }
        >;
        displayContent: Extract<
          ContributionDisplay,
          { content: { content: string } }
        >;
        text: Snippet<[string, Snippet]>;
        answers?: never;
      }
    | {
        subject: Extract<ContributionSubject, { kind: "gathering_response" }>;
        displayContent: Extract<
          ContributionDisplay,
          { content: { answers: Answers } }
        >;
        text?: never;
        answers: Snippet<[Answers, Snippet]>;
      }
  ) = $props();

  const session = getProjectManagementSession();
  const requests = getTranslationRequests();
  const reportChoices = getReportChoices();
  const liveRefresh = getLiveRefresh();
  const id = $props.id();
  const admission = $derived(
    enabled &&
      displayContent.sourceVersion === subject.sourceVersion &&
      displayContent.translationControl?.canRequestAlternate &&
      displayContent.translationControl.alternateMode !== displayContent.mode
      ? displayContent.translationControl
      : undefined,
  );
  // Keep the ballot and its controls mounted. Retire only the reader's
  // alternate on a change of identity, authorization, revision or language.
  const scope = $derived(
    admission && JSON.stringify([subject, locale, displayContent.mode]),
  );
  function createReading(scope: string | undefined) {
    const owner = requests.owner;
    const display = scope && reportChoices ? displayContent : undefined;
    const reading = $state<{
      choice?: TranslationChoice;
      request?: AbortController;
      challenge?: (token: string) => void;
      status: "idle" | "pending" | "check" | "failed";
    }>({ status: "idle" });
    return { scope, owner, reading, display };
  }
  const reader = $derived(createReading(scope));
  const reading = $derived(reader.reading);
  const choice = $derived(
    reader.display ? reportChoices?.get(reader.display) : reading.choice,
  );
  function select(choice: TranslationChoice) {
    if (reader.display && reportChoices)
      reportChoices.set({ display: reader.display, choice });
    else reading.choice = choice;
  }
  const displayed = $derived(
    choice?.showAlternate ? choice.alternate : displayContent.content,
  );
  const translated = $derived(
    choice?.showAlternate
      ? admission?.alternateMode === "translated"
      : displayContent.mode === "translated",
  );
  const retryAt = $derived(!choice ? requests.retryAt : undefined);
  const checking = $derived(
    reading.status === "pending" || reading.status === "check",
  );
  const canGenerate = $derived(
    admission?.alternateMode === "translated" &&
      (admission.status === "not_requested" || admission.status === "failed"),
  );
  let trigger = $state.raw<HTMLButtonElement | null>(null);

  function observeAdmission() {
    const target = reading;
    if (retryAt) return;
    return () => target.request?.abort();
  }

  function observeVerification() {
    // A ballot refresh may have found existing work while this widget was open.
    if (!canGenerate) reading.request?.abort();
  }

  async function load(generate: boolean) {
    const target = reading;
    const client = session.client;
    if (!client || !reader.owner || !admission || target.request || retryAt)
      return;
    const mode = admission.alternateMode;
    const controller = new AbortController();
    target.request = controller;
    const { signal } = controller;
    const current = () =>
      !signal.aborted && reading === target && (!generate || canGenerate);
    try {
      const result = await requests.request({
        signal,
        current,
        verification: generate ? { target, trigger } : undefined,
        send: (token) =>
          requestContributionTranslation({
            client,
            subject,
            locale,
            mode,
            generate,
            signal,
            token,
          }),
      });
      if (!result && target.status === "pending") target.status = "check";
      if (!current() || !result) return;
      if (typeof result === "object" && result.kind === "available") {
        select({ alternate: result.content, showAlternate: true });
        target.status = "idle";
      } else if (result === "pending" || (generate && result === "uncertain")) {
        // Even a lost acknowledgment may have queued work. Only a signed
        // read can resolve it; never automatically repeat generation.
        target.status = "pending";
      } else {
        target.status = result === "uncertain" ? "check" : "failed";
      }
    } finally {
      target.request = undefined;
    }
  }

  function toggle() {
    if (reading.challenge) {
      reading.request?.abort();
      return;
    }
    if (choice) {
      select({ ...choice, showAlternate: !choice.showAlternate });
      return;
    }
    // This click is the only path to new work. Originals and completed or
    // in-progress translations are always fetched with read_existing.
    void load(!checking && canGenerate);
  }

  function observeRecovery() {
    const target = reading;
    if (!liveRefresh || target.status !== "pending" || retryAt) return;
    // Unlike a page refresh, each authorized read resolves exactly one
    // contribution. Never refetch or reorder the surrounding ballot.
    const checks = liveRefresh.recovery.watch({
      key: `contribution:${id}:${reader.scope}`,
      async refresh() {
        await load(false);
        return { isError: target.status === "check" };
      },
      onResult({ exhausted }) {
        if (exhausted && target.status === "pending") target.status = "check";
      },
    });
    // Gathering has no public translation topic.
    // Scope already tracks identity. A fresh object for the same row must
    // not restart the bounded schedule on unrelated ballot updates.
    const requested = untrack(() => subject);
    if (requested.kind === "gathering_response") return checks.stop;
    const targetLanguageCode = displayLanguageCode(locale);
    const unsubscribe = liveRefresh.subscribeTranslation({
      topic: buildContentTranslationTopic({
        conversationSlugId: requested.conversationSlugId,
        targetLanguageCode,
      }),
      onReconnect: checks.signal,
      onTranslation(event) {
        if (
          event.targetLanguageCode === targetLanguageCode &&
          matchesContribution({ subject: requested, candidate: event.subject })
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
  {#if admission}
    <div
      class="flex flex-wrap items-center gap-x-2 text-sm text-ink-light"
      {@attach observeAdmission}
      {@attach observeRecovery}
    >
      <span role="status">
        {#if retryAt}
          {m.participant_translation_limited({
            time: new Intl.DateTimeFormat(locale, {
              dateStyle: "short",
              timeStyle: "medium",
            }).format(retryAt),
          })}
        {:else if !reading.challenge && (!!reading.request || reading.status === "pending")}
          {m.participant_translation_translating()}
        {:else if !reading.challenge && (reading.status === "failed" || reading.status === "check")}
          {m.authoring_action_failed()}
        {:else if translated}
          {m.participant_translation_translated()}
        {/if}
      </span>
      <Button
        bind:ref={trigger}
        type="button"
        variant="unstyled"
        class="
          relative min-h-8 rounded-sm text-start font-medium text-primary-base
          hover:underline
          focus-visible:outline-2 focus-visible:outline-primary-base
        "
        disabled={(!session.client || !reader.owner) && !choice}
        aria-disabled={!!retryAt || (!!reading.request && !reading.challenge)}
        onclick={toggle}
      >
        {reading.challenge
          ? m.project_create_cancel()
          : checking
            ? m.project_create_check_again()
            : translated
              ? admission.sourceLanguageLabel
                ? m.participant_translation_show_original_language({
                    language: admission.sourceLanguageLabel,
                  })
                : m.participant_translation_show_original()
              : m.participant_translation_show_translation()}
      </Button>
      {#if reading.challenge && turnstileSiteKey}
        {@const target = reading}
        <div class="w-full max-w-80" {@attach observeVerification}>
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

{#if text && "content" in displayed}
  {@render text(displayed.content, control)}
{:else if answers && "answers" in displayed}
  {@render answers(displayed.answers, control)}
{/if}
