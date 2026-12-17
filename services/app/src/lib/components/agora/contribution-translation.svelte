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

  import { buildContentTranslationTopic } from "../../../../../shared/src/types/sse.js";
  import { TRANSLATION_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import { getLiveRefresh } from "./live-refresh.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getReportChoices,
    type TranslationChoice,
  } from "./report-translations.svelte.js";
  import TranslationControl from "./translation-control.svelte";
  import { getTranslationRequests } from "./translation-requests.svelte.js";

  type Answers = Extract<
    ContributionDisplay["content"],
    { answers: unknown }
  >["answers"];
  type Question = Extract<
    ContributionDisplay["content"],
    { questionText: string }
  >;
  let {
    subject,
    displayContent,
    locale,
    enabled = true,
    text,
    answers,
    question,
    surveySource,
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
        question?: never;
        surveySource?: never;
      }
    | {
        subject: Extract<ContributionSubject, { kind: "gathering_response" }>;
        displayContent: Extract<
          ContributionDisplay,
          { content: { answers: Answers } }
        >;
        text?: never;
        answers: Snippet<[Answers, Snippet]>;
        question?: never;
        surveySource?: never;
      }
    | {
        subject: Extract<ContributionSubject, { kind: "survey_question" }>;
        displayContent: Extract<ContributionDisplay, { content: Question }>;
        text?: never;
        answers?: never;
        question: Snippet<[Question, Snippet]>;
        surveySource: Question;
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
    admission &&
      JSON.stringify([subject, locale, displayContent.mode, surveySource]),
  );
  function createReading(scope: string | undefined) {
    const owner = requests.owner;
    const display = scope && reportChoices ? displayContent : undefined;
    const reading = $state<{
      choice?: TranslationChoice;
      request?: AbortController;
      challenge?: (token: string) => void;
      interacted: boolean;
      status: "idle" | "pending" | "check" | "failed";
    }>({ status: "idle", interacted: false });
    return { scope, owner, reading, display };
  }
  const reader = $derived(createReading(scope));
  const reading = $derived(reader.reading);
  const choice = $derived.by(() => {
    const saved = reader.display
      ? reportChoices?.get(reader.display)
      : reading.choice;
    // An option can be edited without changing the question's sourceVersion
    // or the cache identity of its displayed translation.
    if (!surveySource || (saved && saved.surveyScope === reader.scope))
      return saved;
    // The survey read already authorized both variants for this reader.
    if (
      displayContent.mode === "translated" &&
      admission?.alternateMode === "original"
    )
      return {
        surveyScope: reader.scope,
        alternate: surveySource,
        showAlternate: false,
      };
  });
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
  const pending = $derived(reading.status === "pending");
  const status = $derived.by(() => {
    if (choice) return;
    if (retryAt && reading.interacted) return { retryAt, locale };
    if (reading.challenge) return;
    if (reading.request || pending)
      return m.participant_translation_translating();
    if (reading.status === "failed" || reading.status === "check")
      return m.authoring_action_failed();
  });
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
            surveySource,
          }),
      });
      if (!result && target.status === "pending") target.status = "check";
      if (!current() || !result) return;
      if (typeof result === "object" && result.kind === "available") {
        select({
          surveyScope: surveySource && reader.scope,
          alternate: result.content,
          showAlternate: true,
        });
        target.status = "idle";
      } else if (result === "pending" || (generate && result === "uncertain")) {
        // Even a lost acknowledgment may have queued work. Only a signed
        // read can resolve it; never automatically repeat generation.
        target.status = liveRefresh ? "pending" : "check";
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
    if (pending || retryAt) return;
    reading.interacted = true;
    // This click is the only path to new work. Fetch missing originals and
    // completed or in-progress translations with read_existing.
    void load(reading.status !== "check" && canGenerate);
  }

  function observeRecovery() {
    const target = reading;
    if (!liveRefresh || target.status !== "pending") return;
    // A cooldown ends this schedule. Only a manual check can start another.
    if (retryAt) {
      target.status = "check";
      return;
    }
    // Unlike a page refresh, each authorized read resolves exactly one
    // contribution. Never refetch or reorder the surrounding ballot.
    const checks = liveRefresh.recovery.watch({
      key: `contribution:${id}:${reader.scope}`,
      individual: true,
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
    <TranslationControl
      bind:trigger
      {translated}
      sourceLanguageLabel={admission.sourceLanguageLabel}
      {status}
      action={reading.challenge
        ? "cancel"
        : !choice && reading.status === "check"
          ? "check"
          : undefined}
      unavailable={!choice &&
        !reading.challenge &&
        (!session.client ||
          !reader.owner ||
          !!retryAt ||
          !!reading.request ||
          pending)}
      ontoggle={toggle}
      {@attach observeAdmission}
      {@attach observeRecovery}
    >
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
    </TranslationControl>
  {/if}
{/snippet}

{#if text && "content" in displayed}
  {@render text(displayed.content, control)}
{:else if answers && "answers" in displayed}
  {@render answers(displayed.answers, control)}
{:else if question && "questionText" in displayed}
  {@render question(displayed, control)}
{/if}
