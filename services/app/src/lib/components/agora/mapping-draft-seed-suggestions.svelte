<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { httpStatus } from "#lib/api/api-request-error.js";
  import {
    generateMappingSeedSuggestions,
    type MappingDraftSeedSuggestion,
    type MappingSuggestionTarget,
    reportMappingSeedSuggestionUse,
    seedSuggestionRetryDelay,
  } from "#lib/api/mapping-draft-seed-suggestions.js";
  import { turnstileSiteKey } from "#lib/api/phone-turnstile.js";
  import { clearDeniedMappingAccess } from "#lib/api/published-mapping-setup.js";
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import Button from "$ui/shared/button.svelte";

  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import { getSeedOpinionComparisonKey } from "../../../../../shared/src/seedOpinions.js";
  import { MAX_SEED_SUGGESTION_EXISTING_STATEMENTS } from "../../../../../shared/src/types/dto.js";
  import { SEED_SUGGESTIONS_TURNSTILE_ACTION } from "../../../../../shared/src/types/turnstile.js";
  import {
    aiUsageDialogHost,
    aiUsageHref,
    showAiNotice,
  } from "./ai-allowance-notice.js";
  import PhoneSecurityCheck from "./phone-security-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    target,
    conversationTitle,
    seedOpinions,
    editorValue,
    disabled,
    onadd,
    onstale,
  }: {
    target: MappingSuggestionTarget;
    conversationTitle: string;
    seedOpinions: readonly string[];
    editorValue: string;
    disabled: boolean;
    onadd: (text: string) => void;
    onstale: (status: number) => void;
  } = $props();

  const session = getProjectManagementSession();
  aiUsageDialogHost.register();
  const cache = useQueryClient();
  function handleStale(
    requested: MappingSuggestionTarget,
    userId: string,
    status: number,
  ) {
    if (
      "conversationSlugId" in requested &&
      clearDeniedMappingAccess({
        cache,
        userId,
        conversationSlugId: requested.conversationSlugId,
        status,
      })
    )
      return;
    onstale(status);
  }
  const id = $props.id();
  let suggestions = $state.raw<readonly MappingDraftSeedSuggestion[]>([]);
  let history = $state.raw<readonly string[]>([]);
  let tip = $state<string>();
  let failure = $state<"retry" | "unavailable" | "allowance">();
  let pending = $state(false);
  let token = $state<string>();
  let controller: AbortController | undefined;
  let dismissNotice: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let coolingDown = $state(false);
  let requestButton = $state<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  const editorText = $derived(htmlToCountedText(editorValue));
  const existingKeys = $derived(
    new Set(
      [...seedOpinions.map(htmlToCountedText), editorText].map(
        getSeedOpinionComparisonKey,
      ),
    ),
  );
  const visible = $derived(
    suggestions.filter(
      (item) => !existingKeys.has(getSeedOpinionComparisonKey(item.text)),
    ),
  );

  onDestroy(() => {
    dismissNotice?.();
    controller?.abort();
    clearTimeout(retryTimer);
  });

  async function generate() {
    const { client, userId } = session;
    if (
      !client ||
      !userId ||
      pending ||
      coolingDown ||
      disabled ||
      (turnstileSiteKey && !token)
    )
      return;
    const attempt = new AbortController();
    controller = attempt;
    const requested = target;
    const active = () => !attempt.signal.aborted && session.userId === userId;
    dismissNotice?.();
    pending = true;
    failure = undefined;
    tip = undefined;
    try {
      const data = await generateMappingSeedSuggestions({
        client,
        signal: attempt.signal,
        token,
        target: requested,
        editorText,
        history,
      });
      if (!active()) return;
      if (
        ("draftSlugId" in requested
          ? requested.expectedRevision
          : requested.expectedSourceVersion) !==
        ("draftSlugId" in target
          ? target.expectedRevision
          : target.expectedSourceVersion)
      ) {
        failure = "retry";
        return;
      }
      tip = data.confident ? undefined : data.tip;
      suggestions = data.confident
        ? data.suggestions.map((item) => ({
            ...item,
            generationId: data.generationId,
          }))
        : [];
      history = [...history, ...suggestions.map((item) => item.text)].slice(
        -MAX_SEED_SUGGESTION_EXISTING_STATEMENTS,
      );
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      const status = httpStatus(error);
      if (status === 422 || status === 503 || status === 413) {
        if (status === 422) failure = "allowance";
        dismissNotice = showAiNotice({
          id,
          personal: status === 422,
          message:
            status === 422
              ? m.ai_allowance_insufficient()
              : status === 413
                ? m.authoring_seed_suggestions_unavailable()
                : m.ai_temporarily_unavailable(),
        });
        return;
      }
      const delay = seedSuggestionRetryDelay(error);
      if (delay > 0) {
        coolingDown = true;
        retryTimer = setTimeout(() => {
          coolingDown = false;
        }, delay);
      }
      failure =
        status === 401 || status === 403 || status === 404
          ? "unavailable"
          : "retry";
      if (
        status === 409 ||
        status === 401 ||
        status === 403 ||
        status === 404
      ) {
        suggestions = [];
        handleStale(requested, userId, status);
      }
    } finally {
      if (active()) {
        pending = false;
        token = undefined;
      }
    }
  }

  async function resolve(item: MappingDraftSeedSuggestion, add: boolean) {
    const index = visible.indexOf(item);
    if (disabled || index < 0 || (add && editorText.trim())) return;
    suggestions = suggestions.filter((candidate) => candidate !== item);
    if (add) {
      onadd(item.text);
      const { client, userId } = session;
      if (client && userId) {
        const requested = target;
        await reportMappingSeedSuggestionUse({
          client,
          body: {
            ...("draftSlugId" in requested
              ? { draftSlugId: requested.draftSlugId }
              : requested),
            generationId: item.generationId,
            suggestionId: item.suggestionId,
          },
          onError: (error) => {
            if (session.userId !== userId) return;
            session.reportSessionError(error);
            const status = httpStatus(error);
            if (
              status === 401 ||
              status === 403 ||
              status === 404 ||
              status === 409
            ) {
              suggestions = [];
              handleStale(requested, userId, status);
            }
          },
        });
      }
      return;
    }
    await tick();
    const next = visible.at(index) ?? visible.at(-1);
    const focusTarget = next
      ? document.getElementById(`${id}-${next.suggestionId}`)
      : requestButton;
    focusTarget?.focus({ preventScroll: true });
  }
</script>

<div class="grid gap-2 rounded-xl bg-sky-lightest p-3">
  <Button
    type="button"
    variant="quiet"
    class="justify-self-start"
    bind:ref={requestButton}
    loading={pending}
    disabled={!pending &&
      (disabled ||
        coolingDown ||
        !conversationTitle.trim() ||
        !!(turnstileSiteKey && !token))}
    onclick={generate}
  >
    <span class="icon-[lucide--sparkles] size-4" aria-hidden="true"></span>
    {failure === "retry"
      ? m.project_create_retry()
      : m.authoring_request_seed_suggestions()}
  </Button>
  {#if turnstileSiteKey && !pending}
    <PhoneSecurityCheck
      siteKey={turnstileSiteKey}
      action={SEED_SUGGESTIONS_TURNSTILE_ACTION}
      ontoken={(value: string | undefined) => {
        token = value;
      }}
    />
  {/if}
  {#if failure === "allowance"}
    <!-- Keyboard focus is confined to the editor, outside the toast portal. -->
    <Button
      variant="unstyled"
      class="justify-self-start text-sm text-primary-dark underline"
      href={aiUsageHref(page.url)}
      onclick={() => dismissNotice?.()}>{m.settings_ai_usage()}</Button
    >
  {:else if failure}
    <p role="status"
      >{failure === "unavailable"
        ? "draftSlugId" in target
          ? m.authoring_seed_suggestions_unavailable()
          : m.authoring_action_failed()
        : m.authoring_action_failed()}</p
    >
  {:else if tip}
    <p role="status"><bdi>{tip}</bdi></p>
  {/if}
  {#if visible.length && !pending}
    {#if editorText.trim()}
      <p class="text-sm">{m.authoring_seed_suggestions_empty_editor()}</p>
    {/if}
    <ul class="grid divide-y divide-sky-lighter">
      {#each visible as item (item.suggestionId)}
        <li class="flex flex-wrap items-center gap-2 py-2">
          <p
            id={`${id}-text-${item.suggestionId}`}
            class="min-w-0 grow basis-56 wrap-anywhere"
            ><bdi>{item.text}</bdi></p
          >
          <Button
            type="button"
            variant="neutral"
            size="sm"
            disabled={disabled || !!editorText.trim()}
            aria-describedby={`${id}-text-${item.suggestionId}`}
            onclick={() => resolve(item, true)}
            >{m.authoring_add_suggestion()}</Button
          >
          <Button
            id={`${id}-${item.suggestionId}`}
            type="button"
            variant="quiet"
            size="sm"
            {disabled}
            aria-describedby={`${id}-text-${item.suggestionId}`}
            onclick={() => resolve(item, false)}
            >{m.authoring_dismiss_suggestion()}</Button
          >
        </li>
      {/each}
    </ul>
  {/if}
</div>
