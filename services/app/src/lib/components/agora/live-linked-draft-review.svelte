<script lang="ts">
  import {
    type CreateQueryResult,
    hashKey,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick } from "svelte";

  import { defaultGatheringResponseFormat } from "#lib/api/agora/draft-authoring.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    type LinkedDraftReview,
    type LinkedDraftReviewChange,
    linkedDraftReviewKey,
    linkedReviewIsStale,
    linkedSourceCatalogKey,
    type PublishedSelection,
    retryLinkedDraftGeneration,
    saveLinkedDraftReview,
  } from "#lib/api/linked-draft.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";

  import { aiUsageHref, showAiNotice } from "./ai-allowance-notice.js";
  import EditorDialog from "./editor-dialog.svelte";
  import LinkedDraftSourceDialog from "./linked-draft-source-dialog.svelte";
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
    gathering,
    onsaved,
  }: {
    query: CreateQueryResult<LinkedDraftReview>;
    disabled: boolean;
    projectSlugId: string;
    targetType: "polis" | "prioritizing" | "gathering";
    gathering?: {
      mode: Snippet;
      controls: Snippet;
    };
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
  const staleEditor = $derived(linkedReviewIsStale(value));
  const disabled = $derived(editorDisabled || failed || staleEditor);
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
  type Picker = "choose" | "clear" | "contributions";
  let picking = $state.raw<{ kind: Picker; revision: number }>();
  const staleSelection = $derived(
    !!picking && picking.revision !== value?.revision,
  );
  let pickerButton: Element | null;
  let notice = $state<"failed" | "conflict" | "limited">();
  let replacement = $state.raw<PublishedSelection>();
  let confirming = $state.raw<(next: LinkedDraftReview) => boolean>();
  type ReviewAction = "selection" | "setting";
  let operation = $state<ReviewAction | "generation">();
  const busy = $derived(operation !== undefined);
  const canChoose = $derived(!disabled && !busy && !confirming && !!review);
  export function blocksPublication() {
    return busy || !!picking || !!confirming || staleEditor;
  }
  export function changeSelection() {
    if (source && targetType !== "gathering") openPicker("contributions");
  }
  export function selectGatheringMode(mode: "new" | "amend") {
    openPicker(mode === "new" ? "clear" : "choose");
  }
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  function openPicker(kind: Picker) {
    if (!value || !canChoose || picking) return;
    pickerButton = document.activeElement;
    picking = { kind, revision: value.revision };
    notice = undefined;
  }

  async function focusOpener() {
    await tick();
    if (mounted && !picking && pickerButton instanceof HTMLElement)
      pickerButton.focus({ preventScroll: true });
  }

  function closePicker() {
    if (!picking) return;
    picking = undefined;
    replacement = undefined;
    void focusOpener();
  }

  async function refresh() {
    const result = await query.refetch();
    return result.isSuccess ? result.data : undefined;
  }

  function versions(selection: PublishedSelection) {
    return (
      selection.sourceType === "polis"
        ? selection.selectedOpinions
        : (selection.selectedResponses ?? [])
    ).map((pin) => pin.sourceVersion);
  }

  function retainedVersions(selection: PublishedSelection | undefined) {
    return new Set(
      selection && selection.sourceConversationSlugId === source?.id
        ? versions(selection)
        : [],
    );
  }

  async function reviewSelection(selection: PublishedSelection) {
    if (staleSelection || !canChoose) return;
    if (review?.kind === "selected") {
      const retained = retainedVersions(selection);
      const previous = versions(review.selection);
      if (
        selection.sourceConversationSlugId !== source?.id ||
        previous.some((id) => !retained.has(id)) ||
        (targetType === "polis" &&
          (previous.length !== retained.size ||
            review.mappingGeneration?.status === "needs_refresh"))
      ) {
        replacement = selection;
        return;
      }
    } else if (
      review?.kind === "source_unavailable" ||
      (review?.kind === "planned" &&
        selection.sourceConversationSlugId !== source?.id)
    ) {
      replacement = selection;
      return;
    }
    return confirmSelection(selection);
  }

  async function confirmSelection(selection: PublishedSelection | null) {
    if (staleSelection) return false;
    const saved = await update({
      action: "selection",
      change: {
        kind: "selection",
        selection,
        ...(selection === null && targetType === "gathering"
          ? { standaloneFormat: defaultGatheringResponseFormat() }
          : {}),
      },
    });
    if (saved) closePicker();
    return saved;
  }

  function refreshSource() {
    void cache.invalidateQueries({
      queryKey: [linkedSourceCatalogKey, session.userId, projectSlugId],
    });
    onsaved();
  }

  async function check() {
    const userId = session.userId;
    if (!userId) return false;
    const confirmed = await refresh();
    if (!mounted || session.userId !== userId || !confirmed) return false;
    const matches = confirming?.(confirmed) === true;
    if (matches) {
      confirming = undefined;
      notice = undefined;
      closePicker();
      refreshSource();
    } else {
      notice = "conflict";
      confirming = undefined;
      onsaved();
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
      if (!mounted || session.userId !== userId) return;
      if (action === "selection") refreshSource();
      else onsaved();
      return true;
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
          if (next.revision <= revision) return false;
          if (change.kind === "selection" && change.selection === null)
            return next.review.kind === "none";
          if (next.review.kind !== "selected") return false;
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
          if (change.kind !== "selection") return false;
          return hashKey([saved.selection]) === hashKey([change.selection]);
        };
        return await check();
      }
      notice = hasHttpStatus(error, 409) ? "conflict" : "failed";
      await refresh();
      if (currentVisit() && notice === "conflict") onsaved();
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

{#snippet selectionFeedback()}
  {#if picking && failed}
    {@render reviewRetry()}
  {:else if staleSelection || notice === "conflict"}
    <p role="status">{m.linked_picker_conflict()}</p>
  {:else if notice === "failed"}
    <p role="status">{m.authoring_action_failed()}</p>
  {/if}
{/snippet}

<section
  aria-labelledby={headingId}
  class="grid gap-3 rounded-xl border border-sky-lighter p-4"
>
  <h2 id={headingId} class="font-semibold">{m.linked_picker_title()}</h2>
  {@render gathering?.mode()}
  {#if query.isPending}
    <LoadingStatus label={m.selector_loading()} />
  {:else if !picking && !confirming && !waitingForSource && showReadRetry(query)}
    {@render reviewRetry()}
  {:else if !picking && !busy && !confirming && staleEditor}
    <ReadRetry
      message={m.linked_picker_conflict()}
      loading={query.isFetching}
      retry={onsaved}
    />
  {/if}
  {#if review && (targetType !== "gathering" || review.kind !== "none")}
    {#if review.kind === "source_unavailable" || (review.kind === "planned" && review.unavailable)}
      <p role="status">{m.linked_conversation_project_unavailable()}</p>
    {:else if review.kind !== "none" && review.sourceTitle}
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
    {#if !picking && targetType === "polis"}
      <MappingGenerationCheck bind:this={generationCheck} />
      {@const cancelVerification = generationCheck?.getCancel()}
      {#if cancelVerification}
        <Button
          variant="neutral"
          class="justify-self-start"
          onclick={cancelVerification}>{m.project_create_cancel()}</Button
        >
      {/if}
    {/if}
    <div class="flex flex-wrap gap-2">
      {#if source && targetType !== "gathering"}
        <Button
          variant="neutral"
          aria-haspopup="dialog"
          disabled={!canChoose}
          onclick={changeSelection}
          >{review.kind === "planned" && source.type === "gathering"
            ? m.linked_mapping_choose_responses()
            : m.linked_picker_change()}</Button
        >
      {:else if source && review.kind === "planned"}
        <Button
          variant="neutral"
          loading={operation === "selection" && !picking}
          disabled={!canChoose}
          onclick={() =>
            confirmSelection({
              sourceType: "gathering",
              sourceConversationSlugId: source.id,
              closeSourceOnPublish: false,
            })}>{m.linked_picker_apply()}</Button
        >
      {/if}
      <Button
        variant="neutral"
        aria-haspopup="dialog"
        disabled={!canChoose}
        onclick={() => {
          openPicker("choose");
        }}>{m.linked_picker_choose()}</Button
      >
      {#if review.kind !== "none"}
        <Button
          variant="quiet"
          aria-haspopup="dialog"
          disabled={!canChoose}
          onclick={() => {
            openPicker("clear");
          }}>{m.linked_clear_source()}</Button
        >
      {/if}
    </div>
    {#if review.kind === "selected"}
      {@render gathering?.controls()}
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
      {@const excluded = review.mappingSuggestions?.filter(
        (row) => !row.accepted,
      )}
      {#if excluded?.length}
        <Disclosure
          label={`${m.statement_excluded()} (${formatExactAmount(excluded.length)})`}
        >
          {#each excluded as suggestion (suggestion.suggestionId)}
            <div class="grid gap-2 border-t border-sky-lighter py-3">
              <RichTextDisplay html={suggestion.content} />
              <Button
                class="justify-self-start"
                variant="quiet"
                disabled={!canChoose || review.needsRefresh}
                onclick={() =>
                  update({
                    action: "setting",
                    change: {
                      kind: "suggestion",
                      review: { ...suggestion, accepted: true },
                    },
                  })}>{m.statement_restore()}</Button
              >
            </div>
          {/each}
        </Disclosure>
      {/if}
    {/if}
  {/if}
  {#if !picking && !staleEditor}
    {@render selectionFeedback()}
  {/if}
  {#if operation === "setting"}
    <LoadingStatus
      label={confirming
        ? m.mapping_publish_check_pending()
        : m.project_workspace_settings_saving()}
      delayMs={200}
    />
  {:else if confirming && operation === "selection"}
    <LoadingStatus label={m.mapping_publish_check_pending()} />
  {:else if confirming && !busy}
    <ReadRetry
      message={m.mapping_draft_unconfirmed()}
      label={m.project_create_check_again()}
      loading={query.isFetching}
      retry={check}
    />
  {/if}
</section>

{#if replacement}
  {@const selection = replacement}
  {@const cancelVerification = generationCheck?.getCancel()}
  <EditorDialog
    bind:open={
      () => true,
      (open) => {
        if (!open) closePicker();
      }
    }
    dir={getTextDirection()}
    dirty={false}
    {busy}
    title={m.linked_picker_change()}
    closeLabel={m.workspace_dialog_close()}
  >
    <div class="grid gap-3">
      {@render removals()}
      {@render selectionFeedback()}
      {#if notice === "limited"}
        <p role="alert">{m.linked_mapping_generation_rate_limit()}</p>
      {/if}
      {#if targetType === "polis"}
        <MappingGenerationCheck bind:this={generationCheck} />
      {/if}
    </div>
    {#snippet footer(requestClose: () => void)}
      <Button
        variant="neutral"
        disabled={busy && !cancelVerification}
        onclick={cancelVerification ?? requestClose}
      >
        {m.project_create_cancel()}
      </Button>
      <Button
        variant="solid"
        loading={busy}
        disabled={disabled || staleSelection}
        onclick={() => confirmSelection(selection)}>{m.auth_confirm()}</Button
      >
    {/snippet}
  </EditorDialog>
{:else if picking?.kind === "contributions" && source}
  {@render contributionPicker(
    {
      id: source.id,
      title: source.title,
      conversationType: source.type,
      status: "open",
      contributions: [],
    },
    closePicker,
  )}
{:else if picking?.kind === "contributions"}
  {@render selectionFeedback()}
  <Button variant="neutral" onclick={closePicker}
    >{m.project_create_cancel()}</Button
  >
{:else if picking}
  <LinkedDraftSourceDialog
    {projectSlugId}
    {targetType}
    sourceId={review?.kind === "selected" ? source?.id : undefined}
    sourceTitle={review?.kind === "selected" || review?.kind === "planned"
      ? review.sourceTitle
      : undefined}
    clear={picking.kind === "clear"}
    {busy}
    disabled={disabled || staleSelection || !!confirming}
    onconfirm={confirmSelection}
    oncancel={closePicker}
    feedback={selectionFeedback}
    {removals}
    picker={contributionPicker}
  />
{/if}

{#snippet contributionPicker(
  activity: LinkedConversationSource,
  oncancel: () => void,
)}
  {#if targetType !== "gathering"}
    {@const current =
      review?.kind === "selected" &&
      review.selection.sourceConversationSlugId === activity.id
        ? review
        : undefined}
    <LiveLinkedContributionPicker
      {projectSlugId}
      {targetType}
      source={activity}
      selection={current?.selection}
      requireChange={current?.mappingGeneration?.status === "failed"}
      pending={busy || !!confirming}
      cancelVerification={generationCheck?.getCancel()}
      onconfirm={disabled || staleSelection ? undefined : reviewSelection}
      {oncancel}
    >
      {@render selectionFeedback()}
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
{/snippet}

{#snippet removals()}
  {#if targetType !== "gathering"}
    {#if !replacement || replacement.sourceConversationSlugId !== source?.id}
      <p>{m.statement_link_removed()}</p>
    {:else if targetType === "polis"}
      <p>{m.linked_mapping_replace_review()}</p>
    {/if}
    {#if review?.kind === "selected"}
      {@const retained = retainedVersions(replacement)}
      {@const items =
        review.linkedItems?.filter(
          (item) => !retained.has(item.sourceVersion),
        ) ?? []}
      {@const suggestions = review.mappingSuggestions ?? []}
      {@const count = items.length + suggestions.length}
      {@const removedVersions = versions(review.selection).filter(
        (id) => !retained.has(id),
      )}
      {#if count}
        <Disclosure
          label={`${m.statement_removals()} (${formatExactAmount(count)})`}
        >
          <ul class="grid gap-3 pt-3">
            {#each items as item (item.sourceVersion)}
              <li><PrioritizationItemContent content={item.content} /></li>
            {/each}
            {#each suggestions as suggestion (suggestion.suggestionId)}
              <li><RichTextDisplay html={suggestion.content} /></li>
            {/each}
          </ul>
        </Disclosure>
      {:else if targetType === "prioritizing" && removedVersions.length}
        <p
          >{m.statement_removals()} ({formatExactAmount(
            removedVersions.length,
          )})</p
        >
      {/if}
      {#if suggestions.length || items.some((item) => item.originKind === "adaptation") || review.needsRefresh}
        <p>{m.statement_edits_lost()}</p>
      {/if}
    {:else if review?.kind === "source_unavailable"}
      <p>{m.statement_edits_lost()}</p>
    {/if}
  {/if}
{/snippet}
