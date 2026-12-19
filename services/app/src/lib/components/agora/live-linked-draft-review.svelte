<script lang="ts">
  import {
    type CreateQueryResult,
    hashKey,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    type LinkedDraftReview,
    type LinkedDraftReviewChange,
    linkedDraftReviewKey,
    type PublishedSelection,
    retryLinkedDraftGeneration,
    saveLinkedDraftReview,
  } from "#lib/api/linked-draft.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import {
    encodePlainText,
    prioritizationItemText,
  } from "$logic/agora/prioritization-item.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { aiUsageHref, showAiNotice } from "./ai-allowance-notice.js";
  import LiveLinkedContributionPicker from "./live-linked-contribution-picker.svelte";
  import {
    managementConversationHref,
    managementDraftHref,
  } from "./management-navigation.js";
  import MappingGenerationCheck from "./mapping-generation-check.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type { MappingGenerationVerifier } from "./view-types.js";

  let {
    query,
    disabled: editorDisabled,
    projectSlugId,
    targetType,
    onsaved,
  }: {
    query: CreateQueryResult<LinkedDraftReview>;
    disabled: boolean;
    projectSlugId: string;
    targetType: "polis" | "prioritizing" | "gathering";
    onsaved: () => void;
  } = $props();
  const session = getProjectManagementSession();
  let generationCheck = $state.raw<MappingGenerationVerifier>();
  const cache = useQueryClient();
  const headingId = $props.id();
  let lastLimitNotice: string | undefined;
  function notifyLimit({
    key,
    personal,
    message,
  }: {
    key: string;
    personal: boolean;
    message: string;
  }) {
    return () => {
      if (lastLimitNotice === key) return;
      lastLimitNotice = key;
      return showAiNotice({ id: headingId, personal, message });
    };
  }
  const value = $derived(query.data);
  const error = $derived(query.error);
  const failed = $derived(error !== null);
  const disabled = $derived(editorDisabled || failed);
  const review = $derived(
    !failed || isTransientReadFailure(error) ? value?.review : undefined,
  );
  const source = $derived(
    review?.kind === "selected"
      ? {
          id: review.selection.sourceConversationSlugId,
          title: review.sourceTitle,
          type: review.selection.sourceType,
        }
      : review?.kind === "planned" && review.sourceConversationSlugId
        ? {
            id: review.sourceConversationSlugId,
            title: review.sourceTitle ?? "",
            type: review.sourceType ?? "gathering",
          }
        : undefined,
  );
  const waitingForSource = $derived(
    review?.kind === "planned" && !review.unavailable && !source,
  );
  let picking = $state(false);
  let pickerButton = $state.raw<HTMLButtonElement | null>(null);
  let notice = $state<"failed" | "conflict" | "limited">();
  let edit = $state<{ id: string; text: string }>();
  let confirming = $state.raw<(next: LinkedDraftReview) => boolean>();
  type ReviewAction = "selection" | "wording" | "setting";
  let operation = $state<ReviewAction | "generation">();
  const busy = $derived(operation !== undefined);
  export function blocksPublication() {
    return busy || picking || edit !== undefined || confirming !== undefined;
  }
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  function closePicker() {
    picking = false;
    pickerButton?.focus({ preventScroll: true });
  }

  async function refresh() {
    const result = await query.refetch();
    return result.isSuccess ? result.data : undefined;
  }

  async function confirmSelection(selection: PublishedSelection) {
    const saved = await update({
      action: "selection",
      change: { kind: "selection", selection },
    });
    if (saved) closePicker();
    return saved;
  }

  async function check() {
    const confirmed = await refresh();
    if (!mounted || !confirmed) return false;
    const matches = confirming?.(confirmed) === true;
    if (matches) {
      confirming = undefined;
      notice = undefined;
      closePicker();
      edit = undefined;
      onsaved();
    } else {
      notice = "conflict";
      confirming = undefined;
    }
    return matches;
  }

  async function update({
    action,
    change,
  }: {
    action: ReviewAction;
    change: LinkedDraftReviewChange;
  }) {
    const client = session.client;
    const userId = session.userId;
    if (!value || disabled || busy || confirming || !client || !userId)
      return false;
    const { draftSlugId, revision } = value;
    const currentVisit = () => isViewing({ userId, draftSlugId });
    operation = action;
    notice = undefined;
    try {
      const result = await saveLinkedDraftReview({
        client,
        challenge: () =>
          generationCheck?.verify(
            () => currentVisit() && value.revision === revision,
          ),
        body: { draftSlugId, expectedRevision: revision, change },
      });
      if (result === "cancelled" || !currentVisit()) return;
      await cache.invalidateQueries({
        queryKey: [linkedDraftReviewKey, userId, draftSlugId],
      });
      if (currentVisit()) onsaved();
      return currentVisit();
    } catch (error) {
      if (!currentVisit()) return false;
      session.reportSessionError(error);
      if (
        targetType === "polis" &&
        change.kind === "selection" &&
        hasHttpStatus(error, 429)
      ) {
        notice = "limited";
        return;
      }
      if (isUncertainWrite(error)) {
        closePicker();
        confirming = (next) => {
          if (next.revision <= revision || next.review.kind !== "selected")
            return false;
          const saved = next.review;
          if (change.kind === "suggestion")
            return (
              saved.mappingSuggestions?.some(
                (row) =>
                  row.suggestionId === change.review.suggestionId &&
                  row.content === change.review.content &&
                  row.accepted === change.review.accepted,
              ) === true
            );
          if (change.kind === "item")
            return (
              saved.linkedItems?.some(
                (row) =>
                  row.sourceVersion === change.edit.sourceVersion &&
                  row.content === change.edit.content,
              ) === true
            );
          return hashKey([saved.selection]) === hashKey([change.selection]);
        };
        return await check();
      }
      notice = hasHttpStatus(error, 409) ? "conflict" : "failed";
      await refresh();
      return false;
    } finally {
      if (mounted) operation = undefined;
    }
  }

  function isViewing({
    userId,
    draftSlugId,
  }: {
    userId: string;
    draftSlugId: string;
  }) {
    return (
      mounted && session.userId === userId && value?.draftSlugId === draftSlugId
    );
  }

  async function retryGeneration(generationId: string) {
    const client = session.client;
    const userId = session.userId;
    if (
      !client ||
      !value ||
      !userId ||
      busy ||
      disabled ||
      confirming ||
      value.review.kind !== "selected" ||
      value.review.mappingGeneration?.id !== generationId ||
      !value.review.mappingGeneration.canRetry
    )
      return;
    const { draftSlugId, revision } = value;
    const previousStateVersion = value.review.mappingGeneration.stateVersion;
    operation = "generation";
    notice = undefined;
    try {
      const result = await retryLinkedDraftGeneration({
        client,
        challenge: () =>
          generationCheck?.verify(
            () =>
              isViewing({ userId, draftSlugId }) &&
              value.revision === revision &&
              value.review.kind === "selected" &&
              value.review.mappingGeneration?.id === generationId &&
              value.review.mappingGeneration.canRetry &&
              value.review.mappingGeneration.stateVersion ===
                previousStateVersion,
          ),
        body: { draftSlugId, expectedRevision: revision, generationId },
      });
      if (result === "saved" && isViewing({ userId, draftSlugId }))
        await refresh();
    } catch (error) {
      if (!isViewing({ userId, draftSlugId })) return;
      session.reportSessionError(error);
      if (isUncertainWrite(error)) {
        confirming = (next) => {
          const generation =
            next.review.kind === "selected"
              ? next.review.mappingGeneration
              : undefined;
          return (
            generation?.id === generationId &&
            generation.stateVersion > previousStateVersion
          );
        };
        await check();
      } else {
        const fresh = await refresh();
        if (!isViewing({ userId, draftSlugId })) return;
        if (hasHttpStatus(error, 409)) {
          // The retry window can close without a change to the draft revision.
          if (
            fresh?.revision !== revision ||
            fresh.review.kind !== "selected" ||
            fresh.review.mappingGeneration?.id !== generationId
          )
            notice = "conflict";
        } else notice = "failed";
      }
    } finally {
      if (mounted) operation = undefined;
    }
  }
</script>

{#snippet reviewRetry()}
  <ReadRetry
    message={m.authoring_action_failed()}
    loading={query.isFetching}
    retry={refresh}
  />
{/snippet}

{#if !(picking && source) && !confirming && !waitingForSource && showReadRetry(query)}
  {@render reviewRetry()}
{/if}
{#if review && review.kind !== "none" && (targetType !== "gathering" || review.kind !== "selected")}
  <section
    aria-labelledby={headingId}
    class="grid gap-3 rounded-xl border border-sky-lighter p-4"
  >
    <h2 id={headingId} class="font-semibold">{m.linked_picker_title()}</h2>
    {#if review.kind === "source_unavailable" || (review.kind === "planned" && review.unavailable)}
      <p role="status">{m.linked_conversation_project_unavailable()}</p>
    {:else if review.sourceTitle}
      <Button
        class="justify-self-start"
        variant="quiet"
        href={source
          ? managementConversationHref(source.id)
          : review.kind === "planned"
            ? managementDraftHref(review.sourceDraftSlugId)
            : undefined}
        >{m.linked_conversation_credit_from({
          title: review.sourceTitle,
        })}</Button
      >
    {/if}
    {#if waitingForSource && !confirming}
      <ReadRetry
        message={failed
          ? m.authoring_action_failed()
          : m.linked_follow_up_waiting_for_source()}
        label={m.linked_follow_up_check_status()}
        loading={query.isFetching}
        retry={refresh}
      />
    {/if}
    {#if source && targetType !== "gathering"}
      <Button
        bind:ref={pickerButton}
        class="justify-self-start"
        variant="neutral"
        disabled={disabled || busy || !!confirming || !!edit}
        onclick={() => {
          picking = true;
          notice = undefined;
        }}
        >{review.kind === "planned"
          ? m.linked_picker_choose()
          : m.linked_picker_change()}</Button
      >
    {:else if source && review.kind === "planned"}
      <Button
        variant="neutral"
        loading={operation === "selection"}
        disabled={operation !== "selection" &&
          (disabled || busy || !!confirming)}
        onclick={() =>
          update({
            action: "selection",
            change: {
              kind: "selection",
              selection: {
                sourceType: "gathering",
                sourceConversationSlugId: source.id,
                closeSourceOnPublish: false,
              },
            },
          })}>{m.linked_picker_apply()}</Button
      >
    {/if}
    {#if review.kind === "selected"}
      {#if !review.needsRefresh && targetType !== "gathering"}
        <SettingRow
          title={m.linked_create_close_source({ title: review.sourceTitle })}
          icon="link"
          checked={review.selection.closeSourceOnPublish}
          disabled={disabled || busy || !!confirming}
          switchProps={{
            onCheckedChange: (closeSourceOnPublish: boolean) =>
              void update({
                action: "setting",
                change: {
                  kind: "selection",
                  selection: { ...review.selection, closeSourceOnPublish },
                },
              }),
          }}
        />
      {/if}
      {#if review.needsRefresh || review.mappingGeneration?.status === "needs_refresh"}
        <p role="status">{m.linked_source_changed()}</p>
      {:else if review.mappingGeneration?.status === "queued" || review.mappingGeneration?.status === "running"}
        <p role="status">{m.linked_mapping_generation_preparing()}</p>
      {:else if review.mappingGeneration?.status === "failed"}
        {@const generation = review.mappingGeneration}
        {#if generation.canRetry && (generation.failure === "allowance_exceeded" || generation.failure === "platform_limit")}
          {@const personal = generation.failure === "allowance_exceeded"}
          {@const message = personal
            ? m.ai_allowance_selection()
            : m.ai_temporarily_unavailable()}
          <p
            {@attach notifyLimit({
              key: `${generation.id}-${generation.stateVersion}`,
              personal,
              message,
            })}
          >
            {message}
            {#if personal}
              <Button
                variant="unstyled"
                class="text-primary-dark underline"
                href={aiUsageHref(page.url)}>{m.settings_ai_usage()}</Button
              >
            {/if}
          </p>
        {:else}
          <p role="alert">
            {#if generation.failure === "budget_exhausted" || generation.failure === "input_too_large"}
              {m.linked_mapping_generation_limit()}
            {:else if generation.canRetry}
              {m.authoring_action_failed()}
            {:else}
              {m.linked_mapping_generation_stopped()}
            {/if}
          </p>
        {/if}
        {#if generation.canRetry}
          <Button
            variant="neutral"
            class="justify-self-start"
            loading={operation === "generation"}
            disabled={operation !== "generation" &&
              (disabled || busy || !!confirming)}
            onclick={() => retryGeneration(generation.id)}
            >{m.auth_retry()}</Button
          >
        {/if}
      {/if}
      {#each review.mappingSuggestions ?? [] as suggestion (suggestion.suggestionId)}
        <div class="grid gap-2 border-t border-sky-lighter pt-3">
          <RichTextDisplay html={suggestion.content} />
          <SettingRow
            title={m.linked_picker_apply()}
            icon="check"
            checked={suggestion.accepted}
            disabled={disabled || busy || !!confirming}
            switchProps={{
              onCheckedChange: (accepted: boolean) =>
                void update({
                  action: "setting",
                  change: {
                    kind: "suggestion",
                    review: { ...suggestion, accepted },
                  },
                }),
            }}
          />
          {@render wording({
            id: suggestion.suggestionId,
            content: suggestion.content,
            suggestion,
          })}
        </div>
      {/each}
      {#each review.linkedItems ?? [] as item (item.sourceVersion)}
        <div class="grid gap-2 border-t border-sky-lighter pt-3">
          <PrioritizationItemContent content={item.content} />
          {@render wording({ id: item.sourceVersion, content: item.content })}
        </div>
      {/each}
    {/if}
    {#if !picking && targetType === "polis"}
      <MappingGenerationCheck bind:this={generationCheck} />
    {/if}
    {#if notice && notice !== "limited"}
      <p role="status">
        {notice === "conflict"
          ? m.linked_picker_conflict()
          : m.authoring_action_failed()}
      </p>
    {/if}
  </section>
{/if}
{#if operation === "setting"}
  <LoadingStatus
    label={confirming
      ? m.mapping_publish_check_pending()
      : m.project_workspace_settings_saving()}
    delayMs={200}
  />
{:else if confirming && operation === "selection" && targetType !== "gathering"}
  <LoadingStatus label={m.mapping_publish_check_pending()} />
{:else if confirming && !busy}
  <ReadRetry
    message={m.mapping_draft_unconfirmed()}
    label={m.project_create_check_again()}
    loading={query.isFetching}
    retry={check}
  />
{/if}

{#if picking && source && targetType !== "gathering"}
  <LiveLinkedContributionPicker
    {projectSlugId}
    {targetType}
    source={{
      id: source.id,
      title: source.title,
      conversationType: source.type,
      status: "open",
      contributions: [],
    }}
    selection={review?.kind === "selected" ? review.selection : undefined}
    requireChange={review?.kind === "selected" &&
      review.mappingGeneration?.status === "failed"}
    pending={busy || !!confirming}
    onconfirm={failed ? undefined : confirmSelection}
    oncancel={closePicker}
  >
    {#if failed}
      {@render reviewRetry()}
    {/if}
    {#if notice === "limited"}
      <p class="w-full" role="alert"
        >{m.linked_mapping_generation_rate_limit()}</p
      >
    {/if}
    {#if targetType === "polis" && review?.kind === "selected" && (review.needsRefresh || review.mappingSuggestions?.length)}
      <p class="w-full text-sm">{m.linked_mapping_replace_review()}</p>
    {/if}
    <MappingGenerationCheck bind:this={generationCheck} />
  </LiveLinkedContributionPicker>
{/if}

{#snippet wording({
  id,
  content,
  suggestion,
}: {
  id: string;
  content: string;
  suggestion?: { suggestionId: string; accepted: boolean };
})}
  {#if edit?.id === id}
    <Field
      label={m.authoring_edit_statement()}
      bind:value={edit.text}
      readonly={busy || !!confirming}
    />
    <div class="flex gap-2">
      <Button
        variant="neutral"
        disabled={busy || !!confirming}
        onclick={() => {
          edit = undefined;
        }}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        loading={operation === "wording"}
        disabled={operation !== "wording" &&
          (disabled || busy || !!confirming || !edit.text.trim())}
        onclick={async () => {
          if (edit?.id !== id) return;
          const content = encodePlainText(edit.text.trim());
          if (
            await update({
              action: "wording",
              change: suggestion
                ? {
                    kind: "suggestion",
                    review: {
                      suggestionId: id,
                      accepted: suggestion.accepted,
                      content,
                    },
                  }
                : { kind: "item", edit: { sourceVersion: id, content } },
            })
          )
            edit = undefined;
        }}>{m.conversation_settings_save()}</Button
      >
    </div>
  {:else}
    <Button
      variant="quiet"
      class="justify-self-start"
      disabled={disabled || busy || !!confirming}
      onclick={() => {
        edit = { id, text: prioritizationItemText(content) };
      }}>{m.authoring_edit_statement()}</Button
    >
  {/if}
{/snippet}
