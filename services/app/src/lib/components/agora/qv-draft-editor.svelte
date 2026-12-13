<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, untrack } from "svelte";

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableDraftReads,
    refreshDraftOverview,
  } from "#lib/api/draft-cache.js";
  import {
    linkedDraftCanPublish,
    linkedPrioritizingStatements,
    linkedReviewForPreview,
    linkedReviewOptions,
  } from "#lib/api/linked-draft.js";
  import { prioritizingDraftItems } from "#lib/api/prioritizing-draft-items.js";
  import {
    discardQvDraft,
    type QvDraftChange,
    qvDraftKey,
    qvDraftQuery,
    saveQvDraft,
  } from "#lib/api/qv-draft.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import { getDraftSettingsEdits } from "$state/agora/draft-settings.js";
  import {
    getQvDraftEdits,
    type QvDraftEdit,
    type QvDraftFields,
  } from "$state/agora/qv-draft-edits.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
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
  import { organizationBackLink } from "./organization-navigation.js";
  import { practiceProject } from "./practice-project.js";
  import { rebaseQv, reviewQvEdit } from "./prioritizing-draft-review.js";
  import { createPrioritizingDraftSave } from "./prioritizing-draft-save.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SeedContentPanel from "./seed-content-panel.svelte";

  let { draftSlugId, settings }: { draftSlugId: string; settings: boolean } =
    $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const { edits, requests } = getQvDraftEdits();
  const settingsEdits = getDraftSettingsEdits();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const editKey = $derived(
    session.userId ? `${session.userId}:${draftSlugId}` : undefined,
  );
  const options = $derived.by(() => {
    const key = editKey;
    return qvDraftQuery({
      client: session.client,
      getUserId: () =>
        mounted && key === editKey ? session.userId : undefined,
      draftSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
      onUnavailable: () => {
        if (mounted && key === editKey) clearLocalCopy();
      },
    });
  });
  const query = createQuery(() => options);
  const resolution = $derived(
    editKey && query.data === cache.getQueryData(options.queryKey)
      ? query.data
      : undefined,
  );
  const result = $derived(
    resolution?.kind === "draft" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? resolution
      : undefined,
  );
  const draft = $derived(result?.draft);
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
  export function hasDraft() {
    return !!draft || !!published;
  }
  const edit = $derived(editKey ? edits.get(editKey) : undefined);
  const kept = $derived(editKey ? settingsEdits.get(editKey) : undefined);
  const published = $derived(
    resolution?.kind === "published" &&
      !query.isError &&
      !query.isFetching &&
      query.isFetchedAfterMount
      ? resolution
      : undefined,
  );
  const publishedHref = $derived(
    published && managementConversationHref(published.conversationSlugId),
  );
  // Bookmark resolution can arrive after hydration or after the Publish dialog.
  // The navigation intentionally does not depend on unrelated page-state updates.
  function followPublishedBookmark() {
    const href = publishedHref;
    if (href && !edit && !kept)
      untrack(() => {
        void goto(href, { replace: true, state: page.state });
      });
  }
  $effect(followPublishedBookmark);
  let modalBase = $state.raw<QvDraftEdit>();
  const savedFields = $derived<QvDraftFields>({
    title: draft?.change.conversationTitle ?? "",
    descriptionHtml: draft?.change.conversationBody ?? "",
    allowOpposition: draft?.change.allowOpposition ?? false,
    statements: draft ? prioritizingDraftItems(draft) : [],
  });
  const fields = $derived(edit?.fields ?? modalBase?.fields ?? savedFields);
  const description = $derived(
    normalizeRichTextInput({
      html: fields.descriptionHtml,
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
  const participation = $derived({
    kind: "prioritizing" as const,
    method: "qv" as const,
    allowParticipantStatements: false,
    allowOpposition: fields.allowOpposition,
  });
  const content = $derived<AuthoringContent>({
    statements: fields.statements,
    format: [],
    responses: [],
  });
  const dir = $derived(getTextDirection());
  let discardTarget = $state.raw<{
    key: string;
    draft: NonNullable<typeof draft>;
  }>();
  let discardOpen = $state(false);
  let discardStatus = $state<
    "review" | "saving" | "checking" | "unknown" | "failed"
  >("review");
  const discardReview = $derived(
    discardTarget?.key === editKey ? discardTarget?.draft : undefined,
  );
  const discardBusy = $derived(
    !!discardReview &&
      (discardStatus === "saving" || discardStatus === "checking"),
  );
  const saver = createPrioritizingDraftSave<
    NonNullable<typeof result>,
    QvDraftEdit,
    QvDraftChange
  >({
    queryKey: qvDraftKey,
    getScope: () =>
      editKey
        ? { key: editKey, settingsKey: editKey, edits, requests }
        : undefined,
    getResult: () => result,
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
      settings ||
      (!!edit && (!fields.title.trim() || !description.success)),
    reviewSetup: reviewQvEdit,
    rebase: rebaseQv,
    write: saveQvDraft,
  });
  const pending = $derived(saver.locked || discardBusy);
  const needsCheck = $derived(saver.needsCheck);
  const previewDisabled = $derived(
    !previewReview ||
      pending ||
      !description.success ||
      !!modalBase ||
      !saver.preview,
  );
  async function closeSettings() {
    const href = managementDraftHref(draftSlugId);
    const previous = organizationBackLink({
      origin: page.state.previousScreen,
      observedPush: true,
      replace: (target) => goto(target, { replace: true }),
    });
    if (previous?.href === new URL(href, location.origin).href)
      await previous.follow();
    else await goto(href, { replace: true });
  }

  function clearLocalCopy() {
    saver.discard();
    modalBase = undefined;
  }
  function clearUnavailableDraft() {
    if (resolution?.kind !== "unavailable") return;
    untrack(clearLocalCopy);
    discardOpen = false;
    discardTarget = undefined;
  }
  $effect(clearUnavailableDraft);

  function showDiscard() {
    if (!draft || !editKey || pending || query.isFetching || query.isError)
      return;
    if (discardStatus !== "unknown" || !discardReview) {
      discardTarget = { key: editKey, draft };
      discardStatus = "review";
    }
    discardOpen = true;
  }

  async function discard(checkOnly: boolean) {
    const { userId, client } = session;
    const key = editKey;
    const target = discardReview;
    if (
      !userId ||
      !client ||
      !key ||
      !target ||
      !discardOpen ||
      (checkOnly ? discardStatus !== "unknown" : discardStatus !== "review")
    )
      return;
    const active = () =>
      mounted && session.userId === userId && editKey === key;
    const filters = { queryKey: [qvDraftKey, userId, target.draftSlugId] };
    discardStatus = checkOnly ? "checking" : "saving";
    try {
      if (!checkOnly) {
        try {
          await discardQvDraft({
            client,
            body: {
              draftSlugId: target.draftSlugId,
              expectedRevision: target.revision,
            },
          });
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
          if (!active()) return;
          discardStatus = "checking";
          checkOnly = true;
        }
      }
      if (!active()) return;
      await cache.cancelQueries(filters);
      if (!active()) return;
      if (checkOnly) {
        const { data } = await query.refetch({ throwOnError: true });
        if (!active()) return;
        if (
          data?.kind !== "discarded" ||
          data.revision !== target.revision + 1
        ) {
          discardStatus = "failed";
          return;
        }
      }
      clearLocalCopy();
      clearUnavailableDraftReads({ cache, filters });
      refreshDraftOverview({
        cache,
        userId,
        projectManagementSlugId: target.projectManagementSlugId,
      });
      discardOpen = false;
      await goto(managementProjectSlugHref(target.projectManagementSlugId), {
        replace: true,
      });
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      discardStatus = checkOnly ? "unknown" : "failed";
      if (!checkOnly) void query.refetch();
    }
  }

  function trackModal(editing: boolean) {
    // Keep saved row identities stable while a seed dialog is open.
    modalBase =
      editing && draft
        ? (edit ?? { original: draft, fields: savedFields })
        : undefined;
  }

  function stage(patch: Partial<QvDraftFields>) {
    if (!draft || !editKey || pending) return false;
    const opening = edit ?? modalBase;
    edits.set(editKey, {
      original: opening?.original ?? draft,
      fields: { ...fields, ...patch },
    });
    saver.edited();
    return true;
  }

  onDestroy(
    getActivityPreviewVisit().register({
      isSupported: () => !!result,
      settingsDisabled: () => pending || !!modalBase,
      isAvailable: () => !!result && !previewDisabled,
      isDirty: () => saver.dirty,
      draftSave: saver.draftSave,
      discard: clearLocalCopy,
      getInput: getPreview,
    }),
  );
  function getPreview() {
    if (
      !editKey ||
      !result ||
      !previewReview ||
      previewDisabled ||
      !saver.preview
    )
      return;
    // Both participant tabs use this one snapshot; practice never commits it.
    const preview = draftSettingsPreview({ result, kept: saver.preview.kept });
    const projected = saver.preview.edit?.fields ?? savedFields;
    return activityPreviewInput({
      activitySurveyDisplays: preview.displays,
      settings: {
        title:
          projected.title.trim() || m.project_workspace_activity_untitled(),
        description: htmlToCountedText(projected.descriptionHtml),
        participation: {
          ...participation,
          allowOpposition: projected.allowOpposition,
        },
        settings: preview.settings,
      },
      project: practiceProject({
        project: result.project,
        authentication: result.projectParticipationMode,
      }),
      content: {
        ...content,
        statements: [...linkedStatements, ...projected.statements],
      },
      linkedSource: undefined,
      linkedGathering:
        previewReview.kind === "selected"
          ? previewReview.selection.sourceType === "gathering"
          : previewReview.kind === "planned" &&
            previewReview.sourceType === "gathering",
      manualStatementCount: projected.statements.length,
      closed: false,
      dir,
    });
  }
</script>

<svelte:window ononline={saver.check} onpageshow={saver.check} />

{#if query.isError && (!needsCheck || !draft)}
  <p role="status">{m.project_create_workspace_error()}</p>
  <Button
    class="justify-self-start"
    variant="neutral"
    onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
  >
{/if}

{#if resolution?.kind === "unavailable" || resolution?.kind === "discarded"}
  <p role="status">{m.project_create_not_found()}</p>
{:else if publishedHref}
  <Button variant="quiet" class="justify-self-start" href={publishedHref}
    >{m.settings_read_published()}</Button
  >
  {#if edit ?? kept}
    <p role="status">{m.conversation_edit_unpublished()}</p>
    <Button variant="neutral" onclick={clearLocalCopy}>
      {m.mapping_draft_use_saved()}
    </Button>
  {/if}
{:else if draft && result}
  {@const projectManagementSlugId = untrack(
    () => draft.projectManagementSlugId,
  )}
  <Button
    variant="quiet"
    class="justify-self-start"
    href={managementProjectSlugHref(projectManagementSlugId)}
    >{m.project_draft_back_to_project()}</Button
  >
  <ConversationSetupSummary
    {projectManagementSlugId}
    anchorId={draftSlugId}
    disabled={pending}
    title={fields.title.trim() || m.project_workspace_activity_untitled()}
  >
    <p class="font-semibold">{m.draft_preview_qv()}</p>
    <Field
      label={m.conversation_settings_name()}
      bind:value={
        () => fields.title, (value: string) => stage({ title: value })
      }
      readonly={pending}
      inputProps={{ maxlength: MAX_LENGTH_CONVERSATION_TITLE, required: true }}
    />
    <RichTextEditor
      label={m.conversation_settings_description()}
      value={fields.descriptionHtml}
      onValueChange={(value: string) => stage({ descriptionHtml: value })}
      disabled={pending}
      placeholder={m.conversation_settings_add_description()}
      invalidMessage={descriptionError}
      countLabel={descriptionCountLabel}
    />
  </ConversationSetupSummary>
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
    linkedSourceId={undefined}
    preparingMappingStatements={false}
    {pending}
    status="draft"
    {dir}
    reorderable
    createStatementId={() => generateRandomSlugId(16)}
    onchange={(next: AuthoringContent) =>
      stage({ statements: next.statements })}
    oneditingchange={trackModal}
    onparticipation={(next: ParticipationSettings) =>
      next.kind === "prioritizing" &&
      stage({ allowOpposition: next.allowOpposition })}
  />
  {#if saver.conflict}
    <DraftConflictDialog
      conflicts={saver.conflict.review.conflicts}
      itemLabels={saver.conflict.itemLabels}
      onclose={saver.close}
    />
  {/if}
  {#if saver.notice}
    <p role="status">{saver.notice}</p>
  {/if}
  {#if fields.statements.length + linkedStatements.length === 0}
    <p>{m.authoring_qv_min()}</p>
  {/if}
  <div class="flex flex-wrap gap-2">
    {#if result.publicationOwners.length}
      <DraftPublication
        {result}
        method="qv"
        disabled={pending ||
          linkedEditor?.blocksPublication() === true ||
          linked.isError ||
          !linkedDraftCanPublish(linked.data?.review) ||
          !!edit ||
          !!kept ||
          !!modalBase ||
          query.isFetching ||
          query.isError ||
          draft.change.seedItems.length + linkedStatements.length === 0}
      />
    {/if}
    <Button
      variant="quiet"
      disabled={pending || query.isFetching || query.isError}
      onclick={showDiscard}
    >
      {discardReview && discardStatus === "unknown"
        ? m.project_create_check_again()
        : m.participant_statement_draft_discard()}
    </Button>
  </div>
  {#if settings && editKey}
    {#key editKey}
      <DraftSettings
        settingsKey={editKey}
        {result}
        stale={pending || query.isFetching || query.isError}
        setupDirty={!!edit}
        onclose={closeSettings}
      />
    {/key}
  {/if}
{:else if !query.isError}
  <Skeleton class="h-24 w-full rounded-xl" />
{/if}

<EditorDialog
  bind:open={
    () => discardOpen && !!discardReview,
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
>
  <strong dir="auto">{discardReview?.change.conversationTitle}</strong>
  {#if discardStatus === "failed" || discardStatus === "unknown"}
    <p role="status">{m.authoring_action_failed()}</p>
  {/if}
</EditorDialog>

{#snippet discardFooter(close: () => void)}
  <Button variant="neutral" onclick={close}>{m.project_create_cancel()}</Button>
  {#if discardStatus === "review" || discardStatus === "saving"}
    <Button
      variant="solid"
      loading={discardStatus === "saving"}
      onclick={() => void discard(false)}
      >{m.participant_statement_draft_discard()}</Button
    >
  {:else if discardStatus === "unknown" || discardStatus === "checking"}
    <Button
      variant="solid"
      loading={discardStatus === "checking"}
      onclick={() => void discard(true)}
      >{m.project_create_check_again()}</Button
    >
  {/if}
{/snippet}

{#if needsCheck && draft}
  <div class="flex flex-wrap items-center gap-2">
    <p role="status"
      >{saver.refreshing
        ? m.published_comparison_saved_refresh()
        : m.mapping_draft_unconfirmed()}</p
    >
    <Button variant="neutral" loading={saver.busy} onclick={saver.check}>
      {m.project_create_check_again()}
    </Button>
  </div>
{/if}
