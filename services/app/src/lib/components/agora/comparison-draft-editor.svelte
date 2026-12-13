<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, untrack } from "svelte";

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    type ComparisonDraftChange,
    comparisonDraftKey,
    comparisonDraftQuery,
    discardComparisonDraft,
    saveComparisonDraft,
  } from "#lib/api/comparison-draft.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import {
    linkedDraftCanPublish,
    linkedPrioritizingStatements,
    linkedReviewForPreview,
    linkedReviewOptions,
  } from "#lib/api/linked-draft.js";
  import { prioritizingDraftItems } from "#lib/api/prioritizing-draft-items.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import {
    type ComparisonDraftEdit,
    type ComparisonDraftEditScope,
    type ComparisonDraftPatch,
    getComparisonDraftEdits,
  } from "$state/agora/comparison-draft-edits.svelte.js";
  import { getDraftSettingsEdits } from "$state/agora/draft-settings.js";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import SelectionCard from "$ui/shared/selection-card.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    htmlToCountedText,
    normalizeRichTextInput,
  } from "../../../../../shared/src/richText.js";
  import {
    countPlainTextCharacters,
    MAX_LENGTH_CONVERSATION_BODY,
    MAX_LENGTH_CONVERSATION_TITLE,
  } from "../../../../../shared/src/shared.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { activityPreviewInput } from "./activity-preview-input.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import DraftConflictDialog from "./draft-conflict-dialog.svelte";
  import DraftSettings from "./draft-settings.svelte";
  import { draftSettingsPreview } from "./draft-settings-preview.js";
  import EditorDialog from "./editor-dialog.svelte";
  import LiveLinkedDraftReview from "./live-linked-draft-review.svelte";
  import {
    managementConversationHref,
    managementDraftHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import DraftPublication from "./mapping-draft-publication.svelte";
  import { practiceProject } from "./practice-project.js";
  import PrioritizationMethodGuide from "./prioritization-method-guide.svelte";
  import {
    rebaseComparison,
    reviewComparisonEdit,
  } from "./prioritizing-draft-review.js";
  import { createPrioritizingDraftSave } from "./prioritizing-draft-save.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SeedContentPanel from "./seed-content-panel.svelte";

  let {
    draftSlugId,
    fallback,
    fallbackResolved,
  }: { draftSlugId: string; fallback: Snippet; fallbackResolved: boolean } =
    $props();
  const formId = $props.id();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const settingsEdits = getDraftSettingsEdits();
  const settingsKey = $derived(`comparisons:${session.userId}:${draftSlugId}`);
  const keptSettings = $derived(settingsEdits.get(settingsKey));
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const getEditScope = getComparisonDraftEdits();
  const scope = $derived(getEditScope());
  function userFor(owner: ComparisonDraftEditScope | undefined) {
    return owner && getEditScope() === owner && session.userId === owner.userId
      ? owner.userId
      : undefined;
  }
  function clearUnavailableDraft({
    owner,
    id,
  }: {
    owner: ComparisonDraftEditScope | undefined;
    id: string;
  }) {
    if (!owner || !userFor(owner)) return;
    settingsEdits.delete(`comparisons:${owner.userId}:${id}`);
    owner.edits.delete(id);
    owner.requests.delete(id);
    if (mounted && id === draftSlugId) {
      modalBase = undefined;
      if (currentDiscard) {
        discardOpen = false;
        discardVisit = undefined;
      }
    }
  }
  const queryOptions = $derived.by(() => {
    const owner = scope;
    const id = draftSlugId;
    return comparisonDraftQuery({
      client: session.client,
      getUserId: () => userFor(owner),
      draftSlugId: id,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
      onUnavailable: () => {
        clearUnavailableDraft({ owner, id });
      },
    });
  });
  const query = createQuery(() => queryOptions);
  const result = $derived(
    userFor(scope) && query.data === cache.getQueryData(queryOptions.queryKey)
      ? query.data
      : undefined,
  );
  const draftResult = $derived(
    result?.kind === "draft" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? result
      : undefined,
  );
  const draft = $derived(draftResult?.draft);
  let wasComparison = $state(false);
  function resolveDestination() {
    if (draft) wasComparison = true;
    // A discarded bookmark can no longer accept edits. The real discard
    // dialog still owns verification of its own target and revision.
    else if (result?.kind === "discarded") untrack(saver.discard);
    else if (wasComparison && result?.kind === "unavailable")
      untrack(() => {
        clearUnavailableDraft({ owner: scope, id: draftSlugId });
      });
  }
  $effect(resolveDestination);
  let linkedEditor = $state<{ blocksPublication(): boolean }>();
  const linked = createQuery(() => ({
    ...linkedReviewOptions({
      projectManagementSlugId: draft?.projectManagementSlugId,
      onSessionError: session.reportSessionError,
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      draftSlugId,
      editorRevision: draft?.revision,
    }),
    enabled: draft !== undefined,
  }));
  const previewReview = $derived(linkedReviewForPreview(linked));
  const linkedStatements = $derived(
    linkedPrioritizingStatements(previewReview),
  );
  const linkedSourceId = $derived(
    linked.data?.review.kind === "selected" &&
      linked.data.review.selection.sourceType === "gathering"
      ? linked.data.review.selection.sourceConversationSlugId
      : linked.data?.review.kind === "planned" &&
          linked.data.review.sourceType === "gathering"
        ? linked.data.review.sourceDraftSlugId
        : undefined,
  );
  const published = $derived(
    result?.kind === "published" &&
      !query.isError &&
      !query.isFetching &&
      query.isFetchedAfterMount
      ? result
      : undefined,
  );
  const publishedHref = $derived(
    published && managementConversationHref(published.conversationSlugId),
  );
  // An earlier editor's cached type miss is not an error on this editor.
  export function hasDraft() {
    return !!draft || !!published || result?.kind === "discarded";
  }
  const edit = $derived(scope?.edits.get(draftSlugId));
  function followPublishedBookmark() {
    const href = publishedHref;
    if (href && !edit && !keptSettings)
      untrack(() => {
        void goto(href, { replace: true, state: page.state });
      });
  }
  $effect(followPublishedBookmark);
  const dir = $derived(getTextDirection());
  const choices = $derived(
    prioritizationMethodChoices().filter((choice) => choice.value !== "qv"),
  );
  const opening = $derived(edit?.original ?? draft);
  const title = $derived(
    edit?.patch.title ?? opening?.change.conversationTitle ?? "",
  );
  const descriptionHtml = $derived(
    edit?.patch.descriptionHtml ?? opening?.change.conversationBody ?? "",
  );
  const description = $derived(
    normalizeRichTextInput({
      html: descriptionHtml,
      mode: "conversation",
    }),
  );
  const descriptionCountLabel = $derived(
    !description.success && description.reason === "html_too_long"
      ? ""
      : formatCharacterCount({
          count: description.success
            ? countPlainTextCharacters(description.content.plainText)
                .characterCount
            : description.count,
          limit: MAX_LENGTH_CONVERSATION_BODY,
        }),
  );
  const descriptionError = $derived(
    description.success
      ? undefined
      : description.reason === "html_too_long"
        ? m.authoring_item_too_large()
        : m.conversation_settings_description_too_long({
            limit: formatExactAmount(MAX_LENGTH_CONVERSATION_BODY),
          }),
  );
  const savedStatements = $derived(
    opening ? prioritizingDraftItems(opening) : [],
  );
  let modalBase = $state.raw<{
    original: ComparisonDraftEdit["original"];
    statements: AuthoringContent["statements"];
  }>();
  const content = $derived<AuthoringContent>({
    statements:
      modalBase?.statements ?? edit?.patch.statements ?? savedStatements,
    format: [],
    responses: [],
  });
  const participation = $derived({
    kind: "prioritizing" as const,
    method: edit?.patch.method ?? opening?.change.comparisonMethod,
    allowParticipantStatements:
      edit?.patch.allowParticipantStatements ??
      opening?.change.allowParticipantStatements ??
      false,
    allowOpposition: false,
  });
  let discardVisit = $state.raw<{
    owner: ComparisonDraftEditScope;
    draft: NonNullable<typeof draft>;
    stage: "review" | "saving" | "checking" | "unknown" | "failed";
  }>();
  const currentDiscard = $derived(
    discardVisit?.owner === scope &&
      discardVisit?.draft.draftSlugId === draftSlugId
      ? discardVisit
      : undefined,
  );
  let discardOpen = $state(false);
  let discardOpener = $state.raw<HTMLButtonElement | null>(null);
  const discardBusy = $derived(
    currentDiscard?.stage === "saving" || currentDiscard?.stage === "checking",
  );
  const saver = createPrioritizingDraftSave<
    NonNullable<typeof draftResult>,
    ComparisonDraftEdit,
    ComparisonDraftChange
  >({
    queryKey: comparisonDraftKey,
    getScope: () =>
      scope && userFor(scope)
        ? { ...scope, key: draftSlugId, settingsKey }
        : undefined,
    getResult: () => draftResult,
    read: async () => {
      const { data } = await query.refetch({
        throwOnError: true,
        cancelRefetch: true,
      });
      return data?.kind === "draft" ? data : undefined;
    },
    disabled: () =>
      discardOpen ||
      !!modalBase ||
      page.params.section === "settings" ||
      (!!edit && (!title.trim() || !description.success)),
    reviewSetup: reviewComparisonEdit,
    rebase: rebaseComparison,
    write: saveComparisonDraft,
  });
  const pending = $derived(saver.locked || discardBusy);
  const needsCheck = $derived(saver.needsCheck);
  const previewDisabled = $derived(
    !previewReview ||
      pending ||
      modalBase !== undefined ||
      !description.success ||
      !saver.preview,
  );

  onDestroy(
    getActivityPreviewVisit().register({
      isSupported: () => !!draft,
      settingsDisabled: () => pending || !!modalBase,
      isAvailable: () => !!draft && !previewDisabled,
      isDirty: () => saver.dirty,
      draftSave: saver.draftSave,
      discard: saver.discard,
      getInput: getPreview,
    }),
  );
  function getPreview() {
    const owner = scope;
    if (
      !owner ||
      !previewReview ||
      !userFor(owner) ||
      draftResult?.draft.draftSlugId !== draftSlugId ||
      previewDisabled ||
      !saver.preview
    )
      return;
    // Capture only the staged participant view. Practice interactions live in
    // the preview frame and do not modify this draft.
    const preview = draftSettingsPreview({
      result: draftResult,
      kept: saver.preview.kept,
    });
    const change = draftResult.draft.change;
    const patch = saver.preview.edit?.patch;
    const statements =
      patch?.statements ?? prioritizingDraftItems(draftResult.draft);
    return activityPreviewInput({
      activitySurveyDisplays: preview.displays,
      settings: {
        title:
          (patch?.title ?? change.conversationTitle).trim() ||
          m.project_workspace_activity_untitled(),
        description: htmlToCountedText(
          patch?.descriptionHtml ?? change.conversationBody ?? "",
        ),
        participation: {
          ...participation,
          method: patch?.method ?? change.comparisonMethod,
          allowParticipantStatements:
            patch?.allowParticipantStatements ??
            change.allowParticipantStatements,
        },
        settings: preview.settings,
      },
      project: practiceProject({
        project: draftResult.project,
        authentication: draftResult.projectParticipationMode,
      }),
      content: {
        ...content,
        statements: [...linkedStatements, ...statements],
      },
      linkedSource: undefined,
      linkedGathering: linkedSourceId !== undefined,
      manualStatementCount: statements.length,
      preModerationEnabled:
        preview.approval ?? draftResult.project.preModerationEnabled,
      closed: false,
      dir,
    });
  }

  function trackModal(open: boolean) {
    // Keep the list the facilitator opened until the dialog closes.
    modalBase =
      open && opening
        ? {
            original: opening,
            statements: content.statements,
          }
        : undefined;
  }

  function stage(patch: ComparisonDraftPatch) {
    const owner = scope;
    if (!owner || !userFor(owner) || !draft || pending) return false;
    owner.edits.set(draftSlugId, {
      original: edit?.original ?? modalBase?.original ?? draft,
      patch: { ...edit?.patch, ...patch },
    });
    saver.edited();
    return true;
  }

  function showDiscard() {
    const owner = scope;
    if (
      !draft ||
      !owner ||
      !userFor(owner) ||
      pending ||
      query.isFetching ||
      query.isError
    )
      return;
    if (currentDiscard?.stage !== "unknown")
      discardVisit = { owner, draft, stage: "review" };
    discardOpen = true;
  }

  async function discardDraft() {
    const visit = currentDiscard;
    const client = session.client;
    if (
      !visit ||
      !client ||
      !discardOpen ||
      (visit.stage !== "review" && visit.stage !== "unknown")
    )
      return;
    const { owner, draft: target } = visit;
    const id = target.draftSlugId;
    const userId = userFor(owner);
    if (!userId) return;
    const active = () =>
      mounted &&
      userFor(owner) === userId &&
      id === draftSlugId &&
      discardOpen &&
      !navigating.type;
    const filters = { queryKey: [comparisonDraftKey, userId, id] };
    const write = visit.stage === "review";
    let checking = !write;
    discardVisit = { ...visit, stage: write ? "saving" : "checking" };
    try {
      if (write) {
        try {
          await discardComparisonDraft({
            client,
            body: { draftSlugId: id, expectedRevision: target.revision },
          });
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
        }
      }
      if (!active()) return;
      checking = true;
      discardVisit = { ...visit, stage: "checking" };
      await cache.cancelQueries(filters);
      if (!active()) return;
      const { data } = await query.refetch({ throwOnError: true });
      if (!active()) return;
      if (data?.kind !== "discarded" || data.revision !== target.revision + 1) {
        discardVisit = { ...visit, stage: "failed" };
        return;
      }
      saver.discard();
      modalBase = undefined;
      discardOpen = false;
      discardVisit = undefined;
      cache.setQueriesData(filters, data);
      refreshDraftOverview({
        cache,
        userId,
        projectManagementSlugId: target.projectManagementSlugId,
      });
      void goto(managementProjectSlugHref(target.projectManagementSlugId), {
        replace: true,
        state: page.state,
      });
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      discardVisit = { ...visit, stage: checking ? "unknown" : "failed" };
      if (!checking) void query.refetch();
    }
  }
</script>

<svelte:window ononline={saver.check} onpageshow={saver.check} />

{#if query.isError && (!needsCheck || !draft) && !(result?.kind === "unavailable" && fallbackResolved)}
  <p role="status">{m.participant_conversation_load_error()}</p>
  <Button
    class="justify-self-start"
    variant="neutral"
    onclick={() => void query.refetch()}
  >
    {m.project_create_retry()}
  </Button>
{/if}

{#if publishedHref}
  <Button variant="quiet" class="justify-self-start" href={publishedHref}
    >{m.settings_read_published()}</Button
  >
  {#if edit ?? keptSettings}
    <p role="status">{m.conversation_edit_unpublished()}</p>
    <Button variant="neutral" onclick={saver.discard}
      >{m.mapping_draft_use_saved()}</Button
    >
  {/if}
{:else if result?.kind === "discarded" || (result?.kind === "unavailable" && wasComparison)}
  <p role="status">{m.project_create_not_found()}</p>
{:else if result?.kind === "unavailable"}
  {#key session.userId}
    {@render fallback()}
  {/key}
{:else if draftResult && draft}
  {@const projectManagementSlugId = untrack(
    () => draft.projectManagementSlugId,
  )}
  <Button
    variant="quiet"
    class="justify-self-start"
    href={managementProjectSlugHref(projectManagementSlugId)}
    >{m.project_draft_back_to_project()}</Button
  >
  {#if page.params.section === "settings" && session.userId}
    <DraftSettings
      {settingsKey}
      result={draftResult}
      stale={pending || query.isFetching || query.isError}
      setupDirty={!!edit || !!modalBase}
      showApproval={participation.allowParticipantStatements}
      onclose={async () => {
        await goto(managementDraftHref(draftSlugId), {
          replace: true,
          reset: false,
        });
      }}
    />
  {/if}
  <ConversationSetupSummary
    {projectManagementSlugId}
    anchorId={draftSlugId}
    disabled={pending}
    title={title.trim() || m.project_workspace_activity_untitled()}
  >
    <Field
      label={m.conversation_settings_name()}
      bind:value={() => title, (value: string) => stage({ title: value })}
      readonly={pending}
      inputProps={{
        id: `${formId}-title`,
        maxlength: MAX_LENGTH_CONVERSATION_TITLE,
        required: true,
        dir: "auto",
      }}
    />
    <RichTextEditor
      label={m.conversation_settings_description()}
      value={descriptionHtml}
      onValueChange={(value: string) => stage({ descriptionHtml: value })}
      disabled={pending}
      placeholder={m.conversation_settings_add_description()}
      invalidMessage={descriptionError}
      countLabel={descriptionCountLabel}
    />
  </ConversationSetupSummary>
  <fieldset disabled={pending}>
    <legend class="mb-2 font-semibold">{m.draft_preview_method()}</legend>
    <PrioritizationMethodGuide selectedMethod={participation.method} {dir} />
    <div
      class="
        grid gap-3
        sm:grid-cols-2
      "
    >
      {#each choices as choice (choice.value)}
        <SelectionCard
          compact
          mode="radio"
          name={`${formId}-comparison-method`}
          value={choice.value}
          checked={participation.method === choice.value}
          onselect={() => {
            if (choice.value !== "qv") stage({ method: choice.value });
          }}
        >
          {#snippet heading()}<span class="font-semibold">{choice.label}</span
            >{/snippet}
          {choice.description}
        </SelectionCard>
      {/each}
    </div>
  </fieldset>
  <LiveLinkedDraftReview
    bind:this={linkedEditor}
    value={linked.data}
    error={linked.error}
    disabled={pending || !!edit || !!modalBase}
    {projectManagementSlugId}
    targetType="prioritizing"
    onrefresh={async () => {
      const result = await linked.refetch();
      return result.isSuccess ? result.data : undefined;
    }}
    onsaved={() => void query.refetch()}
  />
  <SeedContentPanel
    {content}
    {participation}
    reorderable
    createStatementId={() => generateRandomSlugId(16)}
    oneditingchange={trackModal}
    {linkedSourceId}
    preparingMappingStatements={false}
    {pending}
    status="draft"
    {dir}
    onchange={(next: AuthoringContent) =>
      stage({ statements: next.statements })}
    onparticipation={(next: ParticipationSettings) =>
      next.kind === "prioritizing" &&
      stage({
        allowParticipantStatements: next.allowParticipantStatements,
      })}
  />
  {#if saver.conflict}
    <DraftConflictDialog
      conflicts={saver.conflict.review.conflicts}
      itemLabels={saver.conflict.itemLabels}
      onclose={saver.close}
    />
  {/if}
  {#if saver.notice}
    <p role="status" id={`${formId}-notice`} tabindex="-1">{saver.notice}</p>
  {/if}
  {#if !needsCheck}
    <div class="flex flex-wrap gap-2">
      {#if draftResult.publicationOwners.length}
        <DraftPublication
          result={draftResult}
          method="comparisons"
          disabled={pending ||
            !!keptSettings ||
            linkedEditor?.blocksPublication() === true ||
            linked.isError ||
            !linkedDraftCanPublish(linked.data?.review) ||
            !!edit ||
            !!modalBase ||
            query.isFetching ||
            query.isError ||
            !draft.change.comparisonMethod}
        />
      {/if}
      <Button
        variant="quiet"
        bind:ref={discardOpener}
        aria-haspopup="dialog"
        disabled={pending || query.isFetching || query.isError}
        onclick={showDiscard}
      >
        {currentDiscard?.stage === "unknown"
          ? m.project_create_check_again()
          : m.participant_statement_draft_discard()}
      </Button>
    </div>
  {/if}
{:else if !query.isError && !needsCheck}
  <Skeleton class="h-24 w-full rounded-xl" />
{/if}
{#if needsCheck && draft}
  <div class="flex flex-wrap gap-2">
    <p role="status"
      >{saver.refreshing
        ? m.published_comparison_saved_refresh()
        : m.mapping_draft_unconfirmed()}</p
    >
    <Button
      variant="neutral"
      id={`${formId}-check`}
      loading={saver.busy}
      onclick={saver.check}
    >
      {m.project_create_check_again()}
    </Button>
  </div>
{/if}

<EditorDialog
  bind:open={
    () => discardOpen && currentDiscard !== undefined,
    (next: boolean) => {
      discardOpen = next;
    }
  }
  dirty={false}
  busy={discardBusy}
  guardNavigation={false}
  {dir}
  headingRole="confirmation"
  title={m.participant_statement_draft_discard()}
  closeLabel={m.workspace_dialog_close()}
  footer={discardFooter}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      if (discardOpener?.isConnected) {
        event.preventDefault();
        discardOpener.focus({ preventScroll: true });
      }
    },
  }}
>
  <strong dir="auto">{currentDiscard?.draft.change.conversationTitle}</strong>
  {#if currentDiscard?.stage === "failed" || currentDiscard?.stage === "unknown"}
    <p role="status">{m.authoring_action_failed()}</p>
  {/if}
</EditorDialog>

{#snippet discardFooter(close: () => void)}
  <Button variant="neutral" disabled={discardBusy} onclick={close}
    >{m.project_create_cancel()}</Button
  >
  {#if currentDiscard?.stage === "review" || currentDiscard?.stage === "saving"}
    <Button variant="solid" loading={discardBusy} onclick={discardDraft}
      >{m.participant_statement_draft_discard()}</Button
    >
  {:else if currentDiscard?.stage === "unknown" || currentDiscard?.stage === "checking"}
    <Button variant="solid" loading={discardBusy} onclick={discardDraft}
      >{m.project_create_check_again()}</Button
    >
  {/if}
{/snippet}
