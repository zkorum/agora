<script lang="ts">
  import {
    createQuery,
    type CreateQueryResult,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, tick, untrack } from "svelte";

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import { discardComparisonDraft } from "#lib/api/comparison-draft.js";
  import { refreshDraftOverview } from "#lib/api/draft-cache.js";
  import {
    linkedDraftCanPublish,
    linkedReviewForPreview,
    linkedReviewOptions,
  } from "#lib/api/linked-draft.js";
  import {
    prioritizingDraftKey,
    prioritizingDraftQuery,
  } from "#lib/api/prioritizing-draft.js";
  import { prioritizingDraftItems } from "#lib/api/prioritizing-draft-items.js";
  import { discardQvDraft } from "#lib/api/qv-draft.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { qvDraftVisibility } from "$logic/agora/draft-edit-review.js";
  import type {
    LinkedContributionReviewChange,
    LinkedStatementRow,
  } from "$logic/agora/linked-conversation.js";
  import type { PrioritizationMethod } from "$logic/agora/prioritization-method.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import { getDraftSettingsEdits } from "$state/agora/draft-settings.js";
  import {
    getPrioritizingDraftEdits,
    type PrioritizingDraftEdit,
    type PrioritizingDraftEditScope,
    type PrioritizingDraftPatch,
  } from "$state/agora/prioritizing-draft-edits.svelte.js";
  import ConversationMethodPanel from "$ui/agora/conversation-method-panel.svelte";
  import DeletionConfirmationBody from "$ui/agora/deletion-confirmation-body.svelte";
  import { prioritizationMethodChoices } from "$ui/agora/prioritization-method.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import { participationIssue } from "../../../../../shared/src/participationRequirements.js";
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
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import DraftConflictDialog from "./draft-conflict-dialog.svelte";
  import DraftSaveCheck from "./draft-save-check.svelte";
  import { draftSettingsPreview } from "./draft-settings-preview.js";
  import EditorDialog from "./editor-dialog.svelte";
  import LiveLinkedDraftReview from "./live-linked-draft-review.svelte";
  import {
    managementConversationHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import ManagementUnavailable from "./management-unavailable.svelte";
  import DraftPublication from "./mapping-draft-publication.svelte";
  import { practiceProject } from "./practice-project.js";
  import PrioritizationMethodGuide from "./prioritization-method-guide.svelte";
  import {
    draftParticipation,
    prioritizingSettingsBaseline,
    qvSettings,
    reviewPrioritizingEdit,
  } from "./prioritizing-draft-review.js";
  import {
    createPrioritizingDraftSave,
    type PrioritizingStatementEdit,
    type StatementRemoval,
  } from "./prioritizing-draft-save.svelte.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SeedContentPanel from "./seed-content-panel.svelte";
  import StatementRemovalReview from "./statement-removal-review.svelte";
  import VotingDraftSettings from "./voting-draft-settings.svelte";

  let {
    draftSlugId,
    failedLookup,
  }: { draftSlugId: string; failedLookup: CreateQueryResult | undefined } =
    $props();
  const formId = $props.id();
  const toolbar = getManagementToolbar();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const settingsEdits = getDraftSettingsEdits();
  const settingsKey = $derived(`prioritizing:${session.userId}:${draftSlugId}`);
  const keptSettings = $derived(settingsEdits.get(settingsKey));
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const getEditScope = getPrioritizingDraftEdits();
  const scope = $derived(getEditScope());
  function userFor(owner: PrioritizingDraftEditScope | undefined) {
    return owner && getEditScope() === owner && session.userId === owner.userId
      ? owner.userId
      : undefined;
  }
  function clearUnavailableDraft({
    owner,
    id,
  }: {
    owner: PrioritizingDraftEditScope | undefined;
    id: string;
  }) {
    if (!owner || !userFor(owner)) return;
    settingsEdits.delete(`prioritizing:${owner.userId}:${id}`);
    owner.edits.delete(id);
    owner.requests.delete(id);
    if (mounted && id === draftSlugId) {
      modalBase = undefined;
      details = undefined;
      if (currentDiscard) {
        discardOpen = false;
        discardVisit = undefined;
      }
    }
  }
  const queryOptions = $derived.by(() => {
    const owner = scope;
    const id = draftSlugId;
    return prioritizingDraftQuery({
      confirmedDestination: () => {
        if (owner?.requests.get(id)?.kind !== "refreshing") return;
        const method = owner.edits.get(id)?.patch.method;
        return method && (method === "qv" ? "qv" : "comparisons");
      },
      scope: {
        client: session.client,
        getUserId: () => userFor(owner),
        draftSlugId: id,
        locale: getDisplayLocale(),
        onSessionError: session.reportSessionError,
        onUnavailable: () => {
          clearUnavailableDraft({ owner, id });
        },
      },
    });
  });
  const query = createQuery(() => queryOptions);
  const lookupFailure = $derived(query.isError ? query : failedLookup);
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
  function resolveDestination() {
    // A discarded bookmark can no longer accept edits. The real discard
    // dialog still owns verification of its own target and revision.
    if (result?.kind === "discarded") untrack(saver.discard);
    else if (result?.kind === "unavailable")
      untrack(() => {
        clearUnavailableDraft({ owner: scope, id: draftSlugId });
      });
  }
  $effect(resolveDestination);
  let linkedEditor = $state<{
    blocksPublication(): boolean;
    changeSelection(): void;
  }>();
  let removalReview = $state<{
    confirm(rows: readonly StatementRemoval[]): Promise<boolean>;
  }>();
  const linked = createQuery(() => ({
    ...linkedReviewOptions({
      projectSlugId: draft?.projectSlugId,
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
  const edit = $derived<PrioritizingStatementEdit | undefined>(
    scope?.edits.get(draftSlugId),
  );
  type LinkedEdit = NonNullable<PrioritizingStatementEdit["linked"]>;
  const selected = $derived(
    previewReview?.kind === "selected" &&
      linked.data?.draftSlugId === draftSlugId &&
      linked.data.revision === draft?.revision
      ? previewReview
      : undefined,
  );
  const staleLinked = $derived(
    !!edit?.linked && (!selected || edit.linked.revision !== draft?.revision),
  );
  const linkedRows = $derived<LinkedEdit["rows"]>(
    edit?.linked?.rows ??
      selected?.linkedItems?.map(({ sourceVersion, content, originKind }) => ({
        id: sourceVersion,
        content,
        original: content,
        adaptation: originKind === "adaptation",
        removed: false,
      })) ??
      [],
  );
  const linkedStatements = $derived<LinkedStatementRow[]>(
    linkedRows
      .filter((row) => !row.removed)
      .map((row) => ({
        id: row.id,
        content: row.content,
        accepted: true,
        originalContent: row.adaptation ? undefined : row.original,
        latestContent: row.original,
      })),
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
  function followPublishedBookmark() {
    const href = publishedHref;
    if (href && !edit && !keptSettings)
      untrack(() => {
        void goto(href, { replace: true, state: page.state });
      });
  }
  $effect(followPublishedBookmark);
  const dir = $derived(getTextDirection());
  const choices = $derived(prioritizationMethodChoices());
  const opening = $derived(edit?.original ?? draft);
  const title = $derived(
    edit?.patch.title ?? opening?.change.conversationTitle ?? "",
  );
  const descriptionHtml = $derived(
    edit?.patch.descriptionHtml ?? opening?.change.conversationBody ?? "",
  );
  let details = $state.raw<{
    original: PrioritizingDraftEdit["original"];
    title: string;
    descriptionHtml: string;
    focusDescription: boolean;
    opener: HTMLElement | undefined;
  }>();
  let nextTitle = $state("");
  let nextDescription = $state("");
  const detailsDirty = $derived(
    !!details &&
      (nextTitle !== details.title ||
        nextDescription !== details.descriptionHtml),
  );
  const description = $derived(
    normalizeRichTextInput({
      html: nextDescription,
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
    original: PrioritizingDraftEdit["original"];
    statements: AuthoringContent["statements"];
    linkedRevision: number | undefined;
  }>();
  const content = $derived<AuthoringContent>({
    statements:
      modalBase?.statements ?? edit?.patch.statements ?? savedStatements,
    format: [],
  });
  const removedManual = $derived(edit?.removedManual ?? []);
  const removalCount = $derived(
    removedManual.length + linkedRows.filter((row) => row.removed).length,
  );
  const participation = $derived(
    draftParticipation({ change: opening?.change, patch: edit?.patch }),
  );
  const issue = $derived.by(() => {
    if (!previewReview || !participation.method) return;
    const count = content.statements.length + linkedStatements.length;
    return participationIssue(
      participation.method === "qv"
        ? { method: "qv", count, allowSubmissions: false }
        : {
            method: "comparisons",
            count,
            allowSubmissions:
              participation.allowParticipantStatements && !linkedSourceId,
          },
    );
  });
  const editing = $derived(!!modalBase || !!details);
  let discardVisit = $state.raw<{
    owner: PrioritizingDraftEditScope;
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
  const saver = createPrioritizingDraftSave({
    getScope: () =>
      scope && userFor(scope)
        ? { ...scope, key: draftSlugId, settingsKey }
        : undefined,
    getResult: () => draftResult,
    confirmRemovals: async (rows) =>
      removalReview ? await removalReview.confirm(rows) : false,
    read: async () => {
      const { data } = await query.refetch({
        throwOnError: true,
        cancelRefetch: true,
      });
      return data?.kind === "draft" ? data : undefined;
    },
    disabled: () =>
      discardOpen ||
      staleLinked ||
      editing ||
      page.params.section === "settings" ||
      (!!edit && !title.trim()),
  });
  const pending = $derived(saver.locked || discardBusy);
  const recovery = $derived(saver.recovery);
  const previewDisabled = $derived(
    !previewReview || staleLinked || pending || editing || !saver.preview,
  );

  onDestroy(
    getActivityPreviewVisit().register({
      isSupported: () => !!draft,
      settingsDisabled: () => pending || editing,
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
      draftVotingVisibility:
        patch?.communityResultsVisibility ?? change.communityResultsVisibility,
      activitySurveyDisplays: preview.displays,
      settings: {
        title:
          (patch?.title ?? change.conversationTitle).trim() ||
          m.project_workspace_activity_untitled(),
        description: htmlToCountedText(
          patch?.descriptionHtml ?? change.conversationBody ?? "",
        ),
        participation: draftParticipation({ change, patch }),
        settings: preview.settings,
      },
      project: practiceProject({
        project: draftResult.project,
        authentication: draftResult.projectParticipationMode,
      }),
      content: {
        ...content,
        statements: [
          ...linkedStatements.map(({ id, content }) => ({ id, content })),
          ...statements,
        ],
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
            linkedRevision: selected ? linked.data?.revision : undefined,
          }
        : undefined;
  }

  function stage(patch: PrioritizingDraftPatch) {
    return stageChanges({
      original:
        edit?.original ?? modalBase?.original ?? details?.original ?? draft,
      patch,
    });
  }

  function stageChanges({
    original,
    patch,
    linked = edit?.linked,
    removedManual = edit?.removedManual,
  }: {
    original: PrioritizingDraftEdit["original"] | undefined;
    patch: PrioritizingDraftPatch;
    linked?: LinkedEdit | null;
    removedManual?: PrioritizingStatementEdit["removedManual"];
  }) {
    const owner = scope;
    if (!owner || !userFor(owner) || !draft || !original || pending)
      return false;
    const next: PrioritizingStatementEdit = {
      original,
      patch: { ...edit?.patch, ...patch },
      linked: linked ?? undefined,
      removedManual,
    };
    const review = reviewPrioritizingEdit({
      edit: next,
      current: { draft: next.original },
    });
    if (review.kind === "satisfied" && !next.linked && !removedManual?.length) {
      owner.edits.delete(draftSlugId);
      if (
        "allowOpposition" in next.original.change &&
        keptSettings?.approval !== undefined
      ) {
        const shared = qvSettings(keptSettings);
        if (shared) settingsEdits.set(settingsKey, shared);
        else settingsEdits.delete(settingsKey);
      }
    } else owner.edits.set(draftSlugId, next);
    saver.edited();
    return true;
  }

  function stageLinked(rows: LinkedEdit["rows"]) {
    if (
      !selected ||
      !draft ||
      staleLinked ||
      (modalBase && modalBase.linkedRevision !== draft.revision)
    )
      return false;
    return stageChanges({
      original: opening,
      patch: {},
      linked: rows.some((row) => row.removed || row.content !== row.original)
        ? { revision: draft.revision, rows }
        : null,
    });
  }

  function changeLinked(change: LinkedContributionReviewChange) {
    if (!linkedRows.some((row) => row.id === change.id)) return false;
    return stageLinked(
      linkedRows.map((row) =>
        row.id !== change.id
          ? row
          : change.accepted
            ? { ...row, content: change.content }
            : { ...row, removed: true },
      ),
    );
  }

  function removeManual(ids: string[]) {
    if (!scope || !opening) return;
    const removing = new Set(ids);
    const rows = [...removedManual];
    const statements: AuthoringContent["statements"] = [];
    for (const row of content.statements) {
      if (removing.has(row.id)) rows.push({ ...row, index: statements.length });
      else statements.push(row);
    }
    stageChanges({
      original: opening,
      patch: { statements },
      removedManual: rows,
    });
  }

  function undoRemovals() {
    const statements = [...content.statements];
    for (const { id, content, index } of removedManual.toReversed())
      statements.splice(index, 0, { id, content });
    const linked = edit?.linked;
    stageChanges({
      original: opening,
      patch: removedManual.length ? { statements } : {},
      removedManual: [],
      linked: linked?.rows.some((row) => row.content !== row.original)
        ? {
            ...linked,
            rows: linked.rows.map((row) => ({ ...row, removed: false })),
          }
        : null,
    });
  }

  function stageVisibility({ original, patch }: PrioritizingDraftEdit) {
    const owner = scope;
    const previous = edit;
    if (!owner || !stageChanges({ original, patch })) return;
    const next = owner.edits.get(draftSlugId);
    return () => {
      if (!userFor(owner) || !draft || owner.edits.get(draftSlugId) !== next)
        return;
      if (previous) owner.edits.set(draftSlugId, previous);
      else owner.edits.delete(draftSlugId);
    };
  }

  function showDetails({
    event,
    focusDescription,
  }: {
    event: MouseEvent;
    focusDescription: boolean;
  }) {
    if (!opening || pending || editing) return;
    details = {
      original: opening,
      title,
      descriptionHtml,
      focusDescription,
      opener:
        event.currentTarget instanceof HTMLElement
          ? event.currentTarget
          : undefined,
    };
    nextTitle = title;
    nextDescription = descriptionHtml;
  }

  async function closeDetails() {
    const opener = details?.opener;
    details = undefined;
    await tick();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }

  function done() {
    if (!details || pending || !nextTitle.trim() || !description.success)
      return;
    if (
      detailsDirty &&
      !stage({
        ...(details.title !== nextTitle && { title: nextTitle.trim() }),
        ...(details.descriptionHtml !== nextDescription && {
          descriptionHtml: nextDescription,
        }),
      })
    )
      return;
    void closeDetails();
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
    const filters = { queryKey: [prioritizingDraftKey, userId, id] };
    const write = visit.stage === "review";
    let checking = !write;
    discardVisit = { ...visit, stage: write ? "saving" : "checking" };
    try {
      if (write) {
        try {
          const discard =
            "allowOpposition" in target.change
              ? discardQvDraft
              : discardComparisonDraft;
          await discard({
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
        projectSlugId: target.projectSlugId,
      });
      void goto(managementProjectSlugHref(target.projectSlugId), {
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
{:else if result?.kind === "unavailable" && lookupFailure}
  <ActivityReadFeedback query={lookupFailure} />
{:else if result?.kind === "discarded" || result?.kind === "unavailable"}
  <ManagementUnavailable />
{:else if draftResult && draft}
  <!-- A query observer can outlive this branch for a tick when access is lost. -->
  {@const projectSlugId = untrack(() => draft.projectSlugId)}
  <div
    class="min-w-0"
    {@attach toolbar.register({ projectSlugId: () => projectSlugId })}
  >
    {#if page.params.section === "settings" && session.userId}
      {@const original = edit?.original ?? draft}
      {@const visibility =
        edit?.patch.communityResultsVisibility ??
        original.change.communityResultsVisibility}
      <VotingDraftSettings
        {settingsKey}
        result={prioritizingSettingsBaseline(draftResult)}
        {query}
        {pending}
        {original}
        options={{
          method: participation.method === "qv" ? "qv" : "comparisons",
          communityResultsVisibility:
            participation.method === "qv"
              ? qvDraftVisibility(visibility)
              : visibility,
        }}
        onstage={stageVisibility}
        setupDirty={!!edit || editing}
        showApproval={participation.allowParticipantStatements}
      />
    {:else if !recovery}
      <ActivityReadFeedback {query} />
    {/if}
    <ConversationSetupSummary
      {projectSlugId}
      anchorId={draftSlugId}
      kind="prioritizing"
      method={participation.method}
      status="draft"
      disabled={pending || page.params.section === "settings"}
      title={title.trim() || m.project_workspace_activity_untitled()}
      description={descriptionHtml}
      oneditname={(event: MouseEvent) => {
        showDetails({ event, focusDescription: false });
      }}
      oneditdescription={(event: MouseEvent) => {
        showDetails({ event, focusDescription: true });
      }}
    />
  </div>
  {#if details}
    <EditorDialog
      bind:open={
        () => true,
        (open) => {
          if (!open) void closeDetails();
        }
      }
      dirty={detailsDirty}
      busy={pending}
      {dir}
      title={details.focusDescription
        ? m.conversation_settings_edit_description()
        : m.conversation_settings_edit_name()}
      closeLabel={m.workspace_dialog_close()}
      variant="composer"
    >
      <form
        id={formId}
        class="grid gap-3"
        onsubmit={(event) => {
          event.preventDefault();
          done();
        }}
      >
        <Field
          label={m.conversation_settings_name()}
          bind:value={nextTitle}
          readonly={pending}
          error={!nextTitle.trim()
            ? m.conversation_settings_name_required()
            : undefined}
          inputProps={{
            maxlength: MAX_LENGTH_CONVERSATION_TITLE,
            required: true,
            dir: "auto",
          }}
        />
        <RichTextEditor
          label={m.conversation_settings_description()}
          value={nextDescription}
          onValueChange={(value: string) => {
            nextDescription = value;
          }}
          onready={(field: HTMLElement) => {
            if (details?.focusDescription) field.focus();
          }}
          disabled={pending}
          placeholder={m.conversation_settings_add_description()}
          invalidMessage={descriptionError}
          countLabel={descriptionCountLabel}
        />
      </form>
      {#snippet footer(close: () => void)}
        <Button variant="neutral" disabled={pending} onclick={close}
          >{m.project_create_cancel()}</Button
        >
        <Button
          variant="solid"
          type="submit"
          form={formId}
          disabled={pending || !nextTitle.trim() || !description.success}
          >{m.authoring_done()}</Button
        >
      {/snippet}
    </EditorDialog>
  {/if}
  <ConversationMethodPanel
    title={m.draft_preview_method()}
    description={m.project_detail_prioritization_description()}
    items={choices.map((choice) => ({ ...choice, disabled: pending }))}
    selected={participation.method}
    onselect={(method: PrioritizationMethod) => {
      if (method !== participation.method) stage({ method });
    }}
  >
    {#snippet actions()}
      <PrioritizationMethodGuide selectedMethod={participation.method} {dir} />
    {/snippet}
  </ConversationMethodPanel>
  <LiveLinkedDraftReview
    bind:this={linkedEditor}
    query={linked}
    disabled={pending || !!edit || editing}
    {projectSlugId}
    targetType="prioritizing"
    onsaved={() => void query.refetch()}
  />
  {#if staleLinked && !linked.isFetching && !recovery}
    <p role="status">{m.mapping_draft_conflict()}</p>
    <Button
      variant="neutral"
      disabled={pending}
      onclick={() =>
        stageChanges({ original: opening, patch: {}, linked: null })}
      >{m.mapping_draft_use_saved()}</Button
    >
  {/if}
  <SeedContentPanel
    {content}
    {participation}
    reorderable
    createStatementId={() => generateRandomSlugId(16)}
    oneditingchange={trackModal}
    {linkedSourceId}
    linkedItems={selected
      ? {
          sourceId: selected.selection.sourceConversationSlugId,
          rows: linkedStatements,
          onchange: changeLinked,
        }
      : undefined}
    onremovealllinked={() =>
      stageLinked(linkedRows.map((row) => ({ ...row, removed: true })))}
    onchangeSelection={!edit &&
    !linked.isError &&
    !linkedEditor?.blocksPublication()
      ? () => linkedEditor?.changeSelection()
      : undefined}
    onremovemanual={removeManual}
    comparisonSubmissionsLocked={linkedSourceId !== undefined || !previewReview}
    preparingMappingStatements={false}
    pending={pending ||
      staleLinked ||
      linkedEditor?.blocksPublication() === true}
    status="draft"
    {dir}
    onchange={(next: AuthoringContent) =>
      stage({ statements: next.statements })}
    onparticipation={(next: ParticipationSettings) =>
      next.kind === "prioritizing" &&
      stage(
        next.method === "qv"
          ? { allowOpposition: next.allowOpposition }
          : { allowParticipantStatements: next.allowParticipantStatements },
      )}
  />
  {#if removalCount}
    <div class="flex flex-wrap items-center gap-2">
      <p role="status"
        >{m.statement_removals()} ({formatExactAmount(removalCount)})</p
      >
      <Button
        variant="neutral"
        size="control"
        disabled={pending || editing}
        onclick={undoRemovals}>{m.published_activity_review_undo()}</Button
      >
    </div>
  {/if}
  {#key settingsKey}
    <StatementRemovalReview bind:this={removalReview} />
  {/key}
  {#if issue}
    <p role="status"
      >{issue === "qv"
        ? m.authoring_qv_min()
        : linkedSourceId
          ? m.participant_comparison_not_enough_items()
          : m.authoring_comparison_min()}</p
    >
  {/if}
  {#if saver.conflict}
    <DraftConflictDialog
      visibilityMethod={participation.method === "qv" ? "qv" : "comparisons"}
      conflicts={saver.conflict.review.conflicts}
      itemLabels={saver.conflict.itemLabels}
      onclose={saver.close}
    />
  {/if}
  {#if saver.notice}
    <p role="status" id={`${formId}-notice`} tabindex="-1">{saver.notice}</p>
  {/if}
  {#if recovery}
    <DraftSaveCheck
      status={recovery.kind}
      operation={recovery.operation}
      check={saver.check}
    />
  {:else}
    <div class="flex flex-wrap gap-2">
      {#if draftResult.publicationOwners.length}
        <DraftPublication
          result={draftResult}
          method={"allowOpposition" in draft.change ? "qv" : "comparisons"}
          disabled={pending ||
            !!keptSettings ||
            linkedEditor?.blocksPublication() === true ||
            linked.isError ||
            !linkedDraftCanPublish(linked.data?.review) ||
            !!edit ||
            editing ||
            query.isFetching ||
            query.isError ||
            !participation.method ||
            !!issue}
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
{:else}
  <ActivityReadFeedback {query} pending />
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
  <DeletionConfirmationBody
    targetTitle={currentDiscard?.draft.change.conversationTitle}
    description={m.conversation_delete_draft()}
  />
  {#if currentDiscard?.stage === "failed" || currentDiscard?.stage === "unknown"}
    <p class="mt-3" role="status">{m.authoring_action_failed()}</p>
  {/if}
</EditorDialog>

{#snippet discardFooter(close: () => void)}
  <Button
    variant="neutral"
    size="control"
    disabled={discardBusy}
    onclick={close}
  >
    {m.project_create_cancel()}
  </Button>
  {#if currentDiscard && currentDiscard.stage !== "failed"}
    {@const checkOnly =
      currentDiscard.stage === "unknown" || currentDiscard.stage === "checking"}
    <Button
      variant={checkOnly ? "neutral" : "danger"}
      size="control"
      loading={discardBusy}
      onclick={discardDraft}
    >
      {checkOnly
        ? m.project_create_check_again()
        : m.participant_statement_draft_discard()}
    </Button>
  {/if}
{/snippet}
