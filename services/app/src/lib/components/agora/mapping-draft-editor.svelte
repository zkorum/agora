<script lang="ts">
  import {
    createQuery,
    type CreateQueryResult,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { ApiRequestError, httpStatus } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableDraftReads,
    mappingDraftPreviewKey,
    refreshDraftOverview,
  } from "#lib/api/draft-cache.js";
  import {
    confirmDraftSave,
    isDraftAccessDenied,
  } from "#lib/api/draft-save-recovery.js";
  import { postApiV1ConversationDraftSettingsSave } from "#lib/api/generated/sdk.gen.js";
  import {
    linkedDraftCanPublish,
    linkedReviewForPreview,
    linkedReviewOptions,
  } from "#lib/api/linked-draft.js";
  import {
    mappingDraftKey,
    mappingDraftQuery,
    saveMappingDraft,
  } from "#lib/api/mapping-draft.js";
  import { mappingDraftPreviewQuery } from "#lib/api/mapping-draft-preview.js";
  import type { MappingDraftResolution } from "#lib/api/mapping-draft-publication.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import {
    type MappingDraftChanges,
    reviewMappingDraft,
  } from "$logic/agora/draft-edit-review.js";
  import type { EditChoice } from "$logic/shared/compare-edit.js";
  import {
    formatAmount,
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import type { DraftSaveOperation } from "$state/agora/draft-save.js";
  import {
    getDraftSettingsEdits,
    reviewStagedSettings,
    stageReviewedSettings,
  } from "$state/agora/draft-settings.js";
  import { getMappingDraftEdits } from "$state/agora/mapping-draft-edits.svelte.js";
  import {
    type MappingDraft,
    mappingDraftWithChanges,
    stageMappingDraft,
  } from "$state/agora/mapping-draft-setup.js";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import { dismissToast, showSuccessToast } from "$ui/shared/toast.js";

  import { participationIssue } from "../../../../../shared/src/participationRequirements.js";
  import {
    htmlToCountedText,
    normalizeRichTextInput,
  } from "../../../../../shared/src/richText.js";
  import {
    getDuplicateSeedOpinionIndexes,
    getSeedOpinionComparisonKey,
    MAX_SEED_OPINIONS_PER_SUBMISSION,
  } from "../../../../../shared/src/seedOpinions.js";
  import {
    countPlainTextCharacters,
    MAX_LENGTH_CONVERSATION_TITLE,
    MAX_LENGTH_OPINION,
  } from "../../../../../shared/src/shared.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import ConversationDetailFields from "./conversation-detail-fields.svelte";
  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import DraftConflictDialog from "./draft-conflict-dialog.svelte";
  import DraftMethodGuide from "./draft-method-guide.svelte";
  import DraftSaveCheck from "./draft-save-check.svelte";
  import { draftSettingsPreview } from "./draft-settings-preview.js";
  import EditorDialog from "./editor-dialog.svelte";
  import LiveLinkedDraftReview from "./live-linked-draft-review.svelte";
  import { managementConversationHref } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import ManagementUnavailable from "./management-unavailable.svelte";
  import { mappingDraftPreviewInput } from "./mapping-draft-preview-input.js";
  import MappingDraftPublication from "./mapping-draft-publication.svelte";
  import MappingDraftSeedSuggestions from "./mapping-draft-seed-suggestions.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import StatementGroup from "./statement-group.svelte";
  import StatementGroupActions from "./statement-group-actions.svelte";
  import StatementRemovalReview from "./statement-removal-review.svelte";
  import VotingDraftSettings from "./voting-draft-settings.svelte";

  let {
    draftSlugId,
    settings,
    fallback,
  }: {
    draftSlugId: string;
    settings: boolean;
    fallback: Snippet<[CreateQueryResult | undefined]>;
  } = $props();
  type Resolution = Extract<MappingDraftResolution, { kind: "draft" }>;
  const session = getProjectManagementSession();
  const toolbar = getManagementToolbar();
  const cache = useQueryClient();
  const settingsEdits = getDraftSettingsEdits();
  const settingsKey = $derived(`mapping:${session.userId}:${draftSlugId}`);
  const keptSettings = $derived(settingsEdits.get(settingsKey));
  const edits = getMappingDraftEdits();
  const edit = $derived(edits().get(draftSlugId));
  const staged = $derived(edit?.state !== "refused" ? edit : undefined);
  const needsCheck = $derived(
    staged?.state === "unconfirmed" || staged?.state === "refreshing",
  );
  const dirty = $derived(!!staged || !!keptSettings);
  const query = createQuery(() =>
    mappingDraftQuery({
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
      draftSlugId,
    }),
  );
  const result = $derived(query.data);
  const draft = $derived(result?.kind === "draft" ? result.draft : undefined);
  const setup = $derived(
    draft && staged ? mappingDraftWithChanges(staged) : draft,
  );
  let linkedEditor = $state<{
    blocksPublication(): boolean;
    changeSelection(): void;
    generationFeedback(): Snippet;
  }>();
  let removalReview = $state<{
    confirm(
      rows: readonly { content: string; linked: boolean; edited?: boolean }[],
    ): Promise<boolean>;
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
  type Seed = MappingDraft["seedOpinions"][number];
  type Suggestion = NonNullable<
    MappingDraftChanges["mappingSuggestionReviews"]
  >[number];
  type Statement = Seed | Suggestion;
  type LocalChanges = MappingDraftChanges & { removedSeeds?: Seed[] };
  const local: LocalChanges = $derived(staged?.changes ?? {});
  const linkedReview = $derived(linkedReviewForPreview(linked));
  const generation = $derived(
    linkedReview?.kind === "selected"
      ? linkedReview.mappingGeneration
      : undefined,
  );
  const generatedRevision = $derived(
    linked.data?.review.kind === "selected" &&
      linked.data.review.mappingGeneration?.status === "ready" &&
      draft &&
      linked.data.revision > draft.revision
      ? linked.data.revision
      : undefined,
  );
  function refreshLinkedDraft() {
    void query.refetch();
    if (previewVisit.open) void previewQuery.refetch({ cancelRefetch: false });
  }
  function syncGeneratedDraft() {
    if (generatedRevision !== undefined && !busy) untrack(refreshLinkedDraft);
  }
  $effect(syncGeneratedDraft);
  const preparingStatements = $derived(
    !linked.isError &&
      (generation?.status === "queued" ||
        generation?.status === "running" ||
        (generatedRevision !== undefined && query.isFetching)),
  );
  const suggestions = $derived(
    linkedReview?.kind === "selected"
      ? (linkedReview.mappingSuggestions?.filter((row) => row.accepted) ?? [])
      : [],
  );
  const originals = $derived(
    new Map(suggestions.map((row) => [row.suggestionId, row])),
  );
  const linkedChanges = $derived(
    new Map(
      local.mappingSuggestionReviews?.map((row) => [row.suggestionId, row]),
    ),
  );
  const linkedSeeds = $derived(
    suggestions
      .map((row) => linkedChanges.get(row.suggestionId) ?? row)
      .filter((row) => row.accepted),
  );
  const manualSeeds = $derived(setup?.seedOpinions ?? []);
  const statements = $derived([...linkedSeeds, ...manualSeeds]);
  const overLimit = $derived(
    statements.length > MAX_SEED_OPINIONS_PER_SUBMISSION,
  );
  const duplicateIndexes = $derived(
    new Set(
      getDuplicateSeedOpinionIndexes({
        opinions: statements.map(({ content }, index) => ({
          index,
          plainText: htmlToCountedText(content),
        })),
        existingOpinions: [],
      }),
    ),
  );
  const removedLinked = $derived(
    local.mappingSuggestionReviews?.filter((row) => !row.accepted) ?? [],
  );
  const removalCount = $derived(
    removedLinked.length + (local.removedSeeds?.length ?? 0),
  );
  function linkedCurrent(current: MappingDraft) {
    return (
      !linkedChanges.size ||
      (staged?.original.revision === current.revision &&
        linked.data?.revision === current.revision &&
        [...linkedChanges.keys()].every((id) => originals.has(id)))
    );
  }
  const issue = $derived.by(() => {
    if (!setup || !linkedDraftCanPublish(linkedReview)) return;
    return participationIssue({
      method: "polis",
      count: statements.length,
      allowSubmissions: setup.allowParticipantStatements,
    });
  });
  let wasMapping = $state(false);
  let operation = $state<DraftSaveOperation>();
  const busy = $derived(operation !== undefined);
  let notice = $state<string>();
  let copyFailed = $state(false);
  let copyAttempt = 0;
  let review = $state.raw<ReturnType<typeof compare>>();
  let mounted = true;
  const lifetime = new AbortController();
  onDestroy(() => {
    mounted = false;
    lifetime.abort();
  });
  const locked = $derived(busy || needsCheck || !!review);
  const previewVisit = getActivityPreviewVisit();
  const previewChanges = $derived.by(() => {
    if (result?.kind !== "draft" || !linkedCurrent(result.draft)) return;
    const { activity, preferences } = compare(result);
    if (
      preferences.kind === "blocked" ||
      preferences.kind === "conflict" ||
      activity.kind === "blocked" ||
      activity.kind === "conflict"
    )
      return;
    return {
      setup:
        activity.kind === "ready"
          ? mappingDraftWithChanges({
              original: result.draft,
              changes: activity.changes,
            })
          : result.draft,
      preferences:
        preferences.kind === "ready"
          ? draftSettingsPreview({
              result,
              kept: stageReviewedSettings({
                baseline: result,
                changes: preferences.changes,
              }),
            })
          : undefined,
      savedShareWhenClosed: result.settings.shareWhenClosed,
    };
  });
  const previewQuery = createQuery(() =>
    mappingDraftPreviewQuery({
      client: session.client,
      getUserId: () => session.userId,
      draftSlugId,
      locale: getDisplayLocale(),
      open: previewVisit.open && !!draft,
      onSessionError: session.reportSessionError,
    }),
  );
  const previewDraft = $derived(
    previewQuery.data?.kind === "draft" &&
      previewQuery.data.revision === draft?.revision &&
      previewChanges &&
      (!previewQuery.isError || isTransientReadFailure(previewQuery.error))
      ? previewQuery.data
      : undefined,
  );
  const previewPreparation = $derived.by(() => {
    if (previewDraft) return undefined;
    if (previewQuery.data?.kind === "unavailable")
      return {
        kind: "unavailable",
        message: m.project_create_not_found(),
      } as const;
    if (!previewQuery.isFetched) return { kind: "loading" } as const;
    const failed = showReadRetry(previewQuery);
    return {
      kind: "unavailable",
      message: failed
        ? m.activity_preview_load_failed()
        : m.mapping_draft_conflict(),
      recovery: {
        loading: previewQuery.isFetching || (!failed && query.isFetching),
        retry: () => {
          if (!failed) void query.refetch({ cancelRefetch: false });
          void previewQuery.refetch({ cancelRefetch: false });
        },
      },
    } as const;
  });
  function discard() {
    edits().delete(draftSlugId);
    settingsEdits.delete(settingsKey);
    review = undefined;
    notice = undefined;
    copyFailed = false;
  }
  onDestroy(
    previewVisit.register({
      isSupported: () => !!draft,
      settingsDisabled: () => locked || !!editor,
      isAvailable: () => !!previewChanges && !locked && !editor,
      isDirty: () => dirty,
      discard,
      draftSave: {
        save: () => void save(),
        disabled: () => !draft || !dirty || locked || !!editor || settings,
        operation: () => operation,
      },
      getInput: () =>
        previewDraft &&
        previewChanges &&
        mappingDraftPreviewInput({
          draft: linkedChanges.size
            ? {
                ...previewDraft,
                linkedSeedOpinions: linkedSeeds.map((row) => row.content),
              }
            : previewDraft,
          ...previewChanges,
          savedPreModerationOverride: draft?.preModerationEnabledOverride,
          dir: getTextDirection(),
        }),
      getPreparation: () => previewPreparation,
      getRetryRefresh: () =>
        previewDraft && previewQuery.isError
          ? {
              loading: previewQuery.isFetching,
              retry: () => void previewQuery.refetch({ cancelRefetch: false }),
            }
          : undefined,
    }),
  );

  type Editor = { original: MappingDraft; value: string; initial: string } & (
    | {
        kind: "title";
        descriptionHtml: string;
        initialDescription: string;
        focusDescription: boolean;
      }
    | { kind: "seedOpinion"; opinion: Statement; adding: boolean }
  );
  let editor = $state.raw<Editor>();
  let returnFocus = $state<HTMLElement>();
  let editorField: HTMLElement | undefined;
  let seedHeading: HTMLHeadingElement | undefined;
  const formId = $props.id();
  const changed = $derived(
    !!editor &&
      (editor.value !== editor.initial ||
        (editor.kind === "title" &&
          editor.descriptionHtml !== editor.initialDescription)),
  );
  const description = $derived(
    normalizeRichTextInput({
      html: editor?.kind === "title" ? editor.descriptionHtml : "",
      mode: "conversation",
    }),
  );
  const seed = $derived(
    editor?.kind === "seedOpinion"
      ? normalizeRichTextInput({ html: editor.value, mode: "opinion" })
      : undefined,
  );
  const duplicate = $derived.by(() => {
    if (!setup || editor?.kind !== "seedOpinion" || !seed?.success)
      return false;
    const key = getSeedOpinionComparisonKey(seed.content.plainText);
    const id = statementKey(editor.opinion);
    return statements.some(
      (other) =>
        statementKey(other) !== id &&
        getSeedOpinionComparisonKey(htmlToCountedText(other.content)) === key,
    );
  });
  const valid = $derived(
    changed &&
      !!editor &&
      (editor.kind === "title"
        ? !!editor.value.trim() &&
          editor.value.length <= MAX_LENGTH_CONVERSATION_TITLE &&
          (editor.initialDescription === editor.descriptionHtml ||
            description.success)
        : seed?.success === true && !duplicate),
  );

  function startTitle({
    event,
    focusDescription,
  }: {
    event: MouseEvent;
    focusDescription: boolean;
  }) {
    if (!setup || !draft || locked || settings) return;
    returnFocus =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : undefined;
    const initialDescription = setup.conversationBody ?? "";
    editor = {
      kind: "title",
      original: staged?.original ?? draft,
      initial: setup.conversationTitle,
      value: setup.conversationTitle,
      descriptionHtml: initialDescription,
      initialDescription,
      focusDescription,
    };
  }
  function startSeed({
    opener,
    opinion,
  }: {
    opener: HTMLElement;
    opinion?: Statement;
  }) {
    if (!draft || locked) return;
    returnFocus = opener;
    const initial = opinion?.content ?? "";
    editor = {
      original: staged?.original ?? draft,
      initial,
      value: initial,
      opinion: opinion ?? {
        draftSeedSlugId: generateRandomSlugId(16),
        content: "",
      },
      kind: "seedOpinion",
      adding: !opinion,
    };
  }
  function updateText(value: string) {
    if (editor) editor = { ...editor, value };
  }
  async function addSuggestedSeed(text: string) {
    if (editor?.kind !== "seedOpinion" || !editor.adding) return;
    const escaped = text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    updateText(`<p>${escaped}</p>`);
    await tick();
    editorField?.focus();
  }
  async function closeEditor() {
    editor = undefined;
    await tick();
    if (mounted)
      (returnFocus?.isConnected ? returnFocus : seedHeading)?.focus();
  }
  function done() {
    if (!editor || !draft || locked || !valid) return;
    const patch: MappingDraftChanges = {};
    if (editor.kind === "title") {
      if (editor.value !== editor.initial)
        patch.conversationTitle = editor.value;
      if (
        editor.descriptionHtml !== editor.initialDescription &&
        description.success
      )
        patch.conversationBody = description.content.plainText
          ? description.content.html
          : null;
    } else {
      if (!seed?.success) return;
      const { kind, opinion } = editor;
      if ("suggestionId" in opinion)
        patch.mappingSuggestionReviews = [
          { ...opinion, content: seed.content.html },
        ];
      else
        patch.seeds = [
          {
            kind,
            draftSeedSlugId: opinion.draftSeedSlugId,
            content: seed.content.html,
          },
        ];
    }
    stage({ original: editor.original, patch });
    void closeEditor();
  }

  function statementKey(row: Statement) {
    return "suggestionId" in row
      ? `linked-${row.suggestionId}`
      : `manual-${row.draftSeedSlugId}`;
  }
  function removeStatements(rows: readonly Statement[]) {
    const manual = rows.filter((row) => "draftSeedSlugId" in row);
    stage({
      original: staged?.original ?? draft,
      patch: {
        seeds: manual.map(({ draftSeedSlugId }) => ({
          kind: "removeSeedOpinion",
          draftSeedSlugId,
        })),
        removedSeeds: [...(local.removedSeeds ?? []), ...manual],
        mappingSuggestionReviews: rows
          .filter((row) => "suggestionId" in row)
          .map((row) => ({ ...row, accepted: false })),
      },
    });
  }
  function useSavedLinkedStatements() {
    if (locked || staged?.state !== "editing" || !draft || linkedCurrent(draft))
      return;
    const changes = { ...local };
    delete changes.mappingSuggestionReviews;
    if (Object.keys(changes).length)
      edits().set(draftSlugId, { ...staged, changes });
    else edits().delete(draftSlugId);
    notice = undefined;
  }
  function undoRemovals() {
    stage({
      original: staged?.original,
      patch: {
        mappingSuggestionReviews: removedLinked.map((row) => ({
          ...row,
          accepted: true,
        })),
        seeds: local.removedSeeds?.map((row) => ({
          kind: "seedOpinion",
          ...row,
        })),
        removedSeeds: [],
      },
    });
  }
  function stage({
    original,
    patch,
  }: {
    original: MappingDraft | undefined;
    patch: LocalChanges;
  }) {
    if (locked || !original || !draft) return;
    const store = edits();
    const previous = staged;
    const ordinary = stageMappingDraft({
      original,
      changes: previous?.changes,
      patch,
    });
    const reviews = new SvelteMap(linkedChanges);
    for (const row of patch.mappingSuggestionReviews ?? []) {
      if (
        row.accepted &&
        originals.get(row.suggestionId)?.content === row.content
      )
        reviews.delete(row.suggestionId);
      else reviews.set(row.suggestionId, row);
    }
    const removedSeeds = patch.removedSeeds ?? local.removedSeeds;
    const changes: LocalChanges = {
      ...(ordinary?.state === "editing" ? ordinary.changes : {}),
      ...(reviews.size && { mappingSuggestionReviews: [...reviews.values()] }),
      ...(removedSeeds?.length && { removedSeeds }),
    };
    const next = Object.keys(changes).length
      ? { state: "editing" as const, original, changes }
      : undefined;
    if (next) store.set(draftSlugId, next);
    else store.delete(draftSlugId);
    notice = undefined;
    return () => {
      if (
        store !== edits() ||
        store.get(draftSlugId) !== next ||
        result?.kind !== "draft"
      )
        return;
      if (previous) store.set(draftSlugId, previous);
      else store.delete(draftSlugId);
    };
  }

  function preserveRefusedEdit() {
    const changes = staged?.changes;
    const text = [
      changes?.conversationTitle,
      changes?.conversationBody && htmlToCountedText(changes.conversationBody),
      ...(changes?.seeds?.map((row) =>
        row.kind === "seedOpinion" ? htmlToCountedText(row.content) : undefined,
      ) ?? []),
      ...(changes?.mappingSuggestionReviews?.map((row) =>
        row.accepted && row.content !== originals.get(row.suggestionId)?.content
          ? htmlToCountedText(row.content)
          : undefined,
      ) ?? []),
      editor && editor.value !== editor.initial
        ? editor.kind === "title"
          ? editor.value
          : htmlToCountedText(editor.value)
        : undefined,
      editor?.kind === "title" &&
      editor.descriptionHtml !== editor.initialDescription
        ? htmlToCountedText(editor.descriptionHtml)
        : undefined,
    ]
      .filter(Boolean)
      .join("\n\n");
    editor = undefined;
    review = undefined;
    settingsEdits.delete(settingsKey);
    if (edit?.state === "refused") return;
    notice = undefined;
    copyFailed = false;
    if (text) edits().set(draftSlugId, { state: "refused", text });
    else edits().delete(draftSlugId);
  }
  async function retireDeniedDraft(user: string) {
    const resource = { queryKey: [mappingDraftKey, user, draftSlugId] };
    await cache.cancelQueries(resource);
    if (user !== session.userId) return;
    preserveRefusedEdit();
    cache.setQueriesData(resource, { kind: "unavailable" });
    clearUnavailableDraftReads({
      cache,
      filters: {
        queryKey: mappingDraftPreviewKey({ userId: user, draftSlugId }),
      },
    });
    await cache.invalidateQueries(resource);
  }
  function refreshSuggestionAccess(status: number) {
    const user = session.userId;
    if (!user) return;
    if (status === 404) void retireDeniedDraft(user);
    else if (mounted) void query.refetch();
  }
  function resolveDestination() {
    if (result?.kind === "draft" || result?.kind === "published")
      wasMapping = true;
    // Project-list revocation resets the query without a new draft fetch.
    if (wasMapping && result?.kind === "unavailable") {
      preserveRefusedEdit();
      return;
    }
    if (
      !result ||
      result.kind === "draft" ||
      query.isError ||
      query.isFetching ||
      !query.isFetchedAfterMount
    )
      return;
    if (wasMapping || edit || keptSettings) preserveRefusedEdit();
    if (result.kind === "published" && !edits().has(draftSlugId))
      void goto(managementConversationHref(result.conversationSlugId), {
        replace: true,
        state: page.state,
      });
  }
  $effect(resolveDestination);

  function compare(current: Resolution) {
    const activity = reviewMappingDraft({
      original: { draft: staged?.original ?? current.draft },
      current,
      mine: staged?.changes ?? {},
    });
    const preferences = reviewStagedSettings({ kept: keptSettings, current });
    const conflicts = [
      ...(activity.kind === "conflict" ? activity.conflicts : []),
      ...(preferences.kind === "conflict" ? preferences.conflicts : []),
    ];
    return { current, activity, preferences, conflicts };
  }
  function applyChoices(choices?: ReadonlyMap<string, EditChoice>) {
    if (!review || !draft) return;
    const { activity, preferences, current } = review;
    review = undefined;
    if (!choices) return;
    const setupResult =
      activity.kind === "conflict" ? activity.resolve(choices) : activity;
    const settingsResult =
      preferences.kind === "conflict"
        ? preferences.resolve(choices)
        : preferences;
    if (
      (setupResult.kind !== "ready" && setupResult.kind !== "satisfied") ||
      (settingsResult.kind !== "ready" && settingsResult.kind !== "satisfied")
    ) {
      notice = m.mapping_draft_conflict();
      return;
    }
    const kept =
      settingsResult.kind === "ready"
        ? stageReviewedSettings({
            baseline: current,
            changes: settingsResult.changes,
          })
        : undefined;
    const changes = reviewedChanges(setupResult);
    const retained = withRemovedSeeds(changes);
    discard();
    if (changes)
      edits().set(draftSlugId, {
        state: "editing",
        original: current.draft,
        changes: retained,
      });
    if (kept) settingsEdits.set(settingsKey, kept);
  }
  function reviewedChanges(activity: ReturnType<typeof compare>["activity"]) {
    const ordinary = activity.kind === "ready" ? activity.changes : undefined;
    return local.mappingSuggestionReviews
      ? {
          ...ordinary,
          mappingSuggestionReviews: local.mappingSuggestionReviews,
        }
      : ordinary;
  }
  function withRemovedSeeds(
    changes: MappingDraftChanges | undefined,
  ): LocalChanges {
    const ids = new Set(
      changes?.seeds
        ?.filter((row) => row.kind === "removeSeedOpinion")
        .map((row) => row.draftSeedSlugId),
    );
    const removedSeeds = local.removedSeeds?.filter((row) =>
      ids.has(row.draftSeedSlugId),
    );
    return { ...changes, ...(removedSeeds?.length && { removedSeeds }) };
  }
  function needsReview(comparison: ReturnType<typeof compare>) {
    if (
      !linkedCurrent(comparison.current.draft) ||
      comparison.activity.kind === "blocked" ||
      comparison.preferences.kind === "blocked"
    ) {
      notice = m.mapping_draft_conflict();
      return true;
    }
    if (!comparison.conflicts.length) return false;
    review = comparison;
    return true;
  }

  async function copyRefusedText() {
    const refused = edit;
    if (refused?.state !== "refused") return;
    const attempt = ++copyAttempt;
    const current = () =>
      mounted && edit === refused && attempt === copyAttempt;
    copyFailed = false;
    dismissToast("clipboard-copy");
    try {
      await navigator.clipboard.writeText(refused.text);
    } catch {
      if (current()) copyFailed = true;
      return;
    }
    if (current())
      showSuccessToast({
        id: "clipboard-copy",
        message: m.mapping_draft_text_copied(),
      });
  }
  function restoreAttempt() {
    if (staged?.state !== "unconfirmed") return;
    if (Object.keys(staged.changes).length)
      edits().set(draftSlugId, {
        original: staged.original,
        changes: staged.changes,
        state: "editing",
      });
    else edits().delete(draftSlugId);
  }
  async function save(checkOnly = false) {
    const { userId, client } = session;
    if (
      !mounted ||
      !userId ||
      !client ||
      !draft ||
      !dirty ||
      busy ||
      editor ||
      review ||
      settings ||
      checkOnly !== needsCheck
    )
      return;
    const projectSlugId = draft.projectSlugId;
    const active = () =>
      mounted &&
      session.userId === userId &&
      result?.kind === "draft" &&
      result.draft.projectSlugId === projectSlugId;
    const readFresh = async () => {
      const read = await query.refetch({
        throwOnError: true,
        cancelRefetch: true,
      });
      if (
        !active() ||
        read.data?.kind !== "draft" ||
        read.data.draft.projectSlugId !== projectSlugId
      )
        return;
      return read.data;
    };
    const overview = { cache, userId, projectSlugId };
    operation = checkOnly ? "checking" : "saving";
    notice = undefined;
    try {
      let write: (() => Promise<void>) | undefined;
      if (!checkOnly) {
        const opening = staged;
        const settingsOpening = keptSettings;
        const current = await readFresh();
        if (!current || opening !== staged || settingsOpening !== keptSettings)
          return;
        const comparison = compare(current);
        if (needsReview(comparison)) return;
        const { activity, preferences } = comparison;
        const changes = reviewedChanges(activity);
        const settingsPatch =
          preferences.kind === "ready" ? preferences.changes : undefined;
        if (!changes && !settingsPatch) {
          discard();
          notice = m.published_mapping_changes_saved();
          return;
        }
        const retained = withRemovedSeeds(changes);
        const removed = [
          ...(changes?.mappingSuggestionReviews
            ?.filter((row) => !row.accepted)
            .map((row) => ({
              content: row.content,
              linked: true,
              edited: row.content !== originals.get(row.suggestionId)?.content,
            })) ?? []),
          ...(retained.removedSeeds?.map((row) => ({
            content: row.content,
            linked: false,
            edited:
              row.content !==
              current.draft.seedOpinions.find(
                (seed) => seed.draftSeedSlugId === row.draftSeedSlugId,
              )?.content,
          })) ?? []),
        ];
        if (removed.length) {
          if (!(await removalReview?.confirm(removed))) return;
          if (
            !active() ||
            opening !== staged ||
            settingsOpening !== keptSettings
          )
            return;
          if (
            draft.revision !== current.draft.revision ||
            !linkedCurrent(current.draft)
          ) {
            notice = m.mapping_draft_conflict();
            return;
          }
        }
        const receipt = {
          draftSlugId,
          expectedRevision: current.draft.revision,
          saveId: crypto.randomUUID(),
        };
        edits().set(draftSlugId, {
          state: "unconfirmed",
          saveId: receipt.saveId,
          original: current.draft,
          changes: retained,
        });
        const kept =
          settingsPatch &&
          stageReviewedSettings({ baseline: current, changes: settingsPatch });
        if (kept) settingsEdits.set(settingsKey, kept);
        else settingsEdits.delete(settingsKey);
        write = async () => {
          if (changes) {
            await saveMappingDraft({
              client,
              cache,
              getUserId: () => session.userId,
              body: {
                ...receipt,
                change: { kind: "batch", ...changes },
                settings: settingsPatch,
              },
            });
          } else if (settingsPatch) {
            const { data } = await postApiV1ConversationDraftSettingsSave({
              client,
              throwOnError: true,
              body: { ...receipt, settings: settingsPatch },
            });
            if (data.revision !== receipt.expectedRevision + 1)
              throw new ApiRequestError({ kind: "invalid-response" });
          }
        };
      }

      const attempt = staged;
      if (!attempt || attempt.state === "editing" || !active()) return;
      if (attempt.state === "unconfirmed") {
        // Check again has the original UUID but no write. A subsequent edit
        // can change every submitted field without invalidating the receipt.
        let confirmed: boolean;
        try {
          confirmed = await confirmDraftSave({
            client,
            draftSlugId,
            saveId: attempt.saveId,
            expectedRevision: attempt.original.revision,
            ...(write && { write }),
            signal: lifetime.signal,
            onReadError: session.reportSessionError,
          });
        } catch (error) {
          if (!active() || attempt !== staged) return;
          session.reportSessionError(error);
          if (isDraftAccessDenied(error)) {
            await retireDeniedDraft(userId);
            return;
          }
          if (!write) return;
          restoreAttempt();
          const status = httpStatus(error);
          notice =
            status === 409
              ? m.mapping_draft_conflict()
              : m.authoring_action_failed();
          if (status === 409 || status === 400) {
            const latest = await readFresh();
            if (latest) needsReview(compare(latest));
          }
          return;
        }
        if (!confirmed || !active() || attempt !== staged) return;
        settingsEdits.delete(settingsKey);
        edits().set(draftSlugId, { ...attempt, state: "refreshing" });
        refreshDraftOverview(overview);
      }

      // The receipt proves the save, while only a full authorized read
      // supplies the current Settings and any newer collaborative changes.
      const latest = await readFresh();
      const pending = edits().get(draftSlugId);
      if (
        latest &&
        pending?.state === "refreshing" &&
        pending.saveId === attempt.saveId &&
        latest.draft.revision > attempt.original.revision
      ) {
        discard();
        notice = m.published_mapping_changes_saved();
      }
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      if (!needsCheck) notice = m.authoring_action_failed();
    } finally {
      operation = undefined;
    }
  }
</script>

<svelte:head>
  <title
    >{setup?.conversationTitle.trim()
      ? setup.conversationTitle
      : m.project_workspace_activity_draft()} · Agora</title
  >
</svelte:head>

<section
  class="
    mx-auto grid w-full max-w-[1008px] min-w-0 grid-cols-1 gap-6 px-4 py-6
    md:px-6
  "
>
  {#if result?.kind === "unavailable" && !wasMapping && !edit}
    <!-- A cached family miss only needs Retry if no later editor resolves. -->
    {@render fallback(query.isError ? query : undefined)}
  {:else if result?.kind === "unavailable" || result?.kind === "published"}
    {#if result.kind === "published"}
      <Button
        variant="quiet"
        class="justify-self-start"
        href={managementConversationHref(result.conversationSlugId)}
      >
        {m.settings_read_published()}
      </Button>
    {:else if query.isError}
      <ActivityReadFeedback {query} />
    {:else}
      <ManagementUnavailable />
    {/if}
  {:else if draft && setup && result?.kind === "draft"}
    <!-- Child queries can run after revocation clears the draft but before
         this account-and-draft keyed branch unmounts. -->
    {@const projectSlugId = untrack(() => draft.projectSlugId)}
    {#if !settings && !needsCheck}
      <ActivityReadFeedback {query} />
    {/if}
    <div
      class="min-w-0"
      {@attach toolbar.register({ projectSlugId: () => projectSlugId })}
    >
      <ConversationSetupSummary
        {projectSlugId}
        anchorId={draftSlugId}
        kind="polis"
        status="draft"
        disabled={locked || settings}
        title={setup.conversationTitle ||
          m.project_workspace_activity_untitled()}
        description={setup.conversationBody}
        oneditname={(event: MouseEvent) => {
          startTitle({ event, focusDescription: false });
        }}
        oneditdescription={(event: MouseEvent) => {
          startTitle({ event, focusDescription: true });
        }}
      />
    </div>
    {#if settings}
      <VotingDraftSettings
        {settingsKey}
        {result}
        {query}
        original={staged?.original ?? draft}
        options={{
          method: "mapping",
          aiLabelingEnabled: setup.aiLabelingEnabled,
          preferredOpinionGroupCount: setup.preferredOpinionGroupCount,
          communityResultsVisibility: setup.communityResultsVisibility,
        }}
        onstage={stage}
        showApproval={setup.allowParticipantStatements}
        pending={locked}
        setupDirty={!!staged}
      />
    {:else}
      {#if staged && staged.state !== "editing"}
        <DraftSaveCheck
          status={staged.state}
          {operation}
          check={() => void save(true)}
        />
      {:else if notice}
        <p role="status">{notice}</p>
      {/if}
      <DraftMethodGuide
        kind="polis"
        selected={setup.votingPresentation}
        disabled={locked}
        onselect={(votingPresentation: MappingDraft["votingPresentation"]) => {
          stage({
            original: staged?.original ?? draft,
            patch: { votingPresentation },
          });
        }}
        dir={getTextDirection()}
      />
      <LiveLinkedDraftReview
        bind:this={linkedEditor}
        query={linked}
        {preparingStatements}
        disabled={locked || dirty}
        {projectSlugId}
        targetType="polis"
        onsaved={refreshLinkedDraft}
      />
      <Panel appearance="activity" labelledby={`${formId}-seeds`}>
        <header class="mb-4 grid gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <h2
              id={`${formId}-seeds`}
              class="
                flex flex-wrap items-center gap-3 text-panel-title font-semibold
              "
              tabindex="-1"
              {@attach (node: HTMLHeadingElement) => {
                seedHeading = node;
                return () => {
                  seedHeading = undefined;
                };
              }}
            >
              {m.authoring_seed_opinions()}
              <span class="text-base font-normal text-ink-light"
                >{formatAmount(statements.length)}</span
              >
            </h2>
            {#if !linkedSeeds.length && manualSeeds.length}
              <StatementGroupActions
                name={m.authoring_seed_opinions()}
                disabled={locked}
                onremoveall={() => {
                  removeStatements(manualSeeds);
                }}
              />
            {/if}
          </div>
          <p class="text-base/6 text-ink-light">{m.authoring_seed_help()}</p>
          {#if overLimit || duplicateIndexes.size}
            <div role="status" class="font-medium text-red-darkest">
              {#if overLimit}
                <p
                  >{m.project_survey_limit_max()}
                  {formatExactAmount(MAX_SEED_OPINIONS_PER_SUBMISSION)}</p
                >
              {/if}
              {#if duplicateIndexes.size}
                <p
                  >{m.abuse_duplicate()} ({formatExactAmount(
                    duplicateIndexes.size,
                  )})</p
                >
              {/if}
            </div>
          {/if}
        </header>
        <div class="grid min-w-0 gap-3">
          <SettingRow
            title={m.conversation_settings_allow_opinions()}
            description={m.conversation_settings_participant_submissions_help()}
            icon="message"
            disabled={locked}
            bind:checked={
              () => setup.allowParticipantStatements,
              (allowParticipantStatements: boolean) => {
                stage({
                  original: staged?.original ?? draft,
                  patch: { allowParticipantStatements },
                });
              }
            }
          />
          {#if linkedEditor}
            {@const feedback = linkedEditor.generationFeedback()}
            {@render feedback()}
          {/if}
          {#if staged?.state === "editing" && !linked.isPending && !linkedCurrent(draft)}
            <div class="flex flex-wrap items-center gap-2">
              <span id={`${formId}-linked-origin`}
                >{m.linked_statement_origin()}</span
              >
              <Button
                variant="neutral"
                size="control"
                aria-describedby={`${formId}-linked-origin`}
                disabled={locked}
                onclick={useSavedLinkedStatements}
              >
                {m.mapping_draft_use_saved()}
              </Button>
            </div>
          {/if}
          {#each [true, false] as isLinked (isLinked)}
            {@const rows = isLinked ? linkedSeeds : manualSeeds}
            {@const disabled =
              locked ||
              (isLinked &&
                (linked.isError || setup.revision !== draft.revision))}
            {#snippet rowList()}
              <ul class="grid min-w-0 gap-2">
                {#each rows as opinion, index (statementKey(opinion))}
                  {@const textId = `${formId}-${statementKey(opinion)}`}
                  <li
                    class="
                      flex min-w-0 items-center gap-2 rounded-xl border
                      border-sky-lighter bg-sky-white pe-3
                    "
                  >
                    <div
                      class="
                        relative isolate min-w-0 flex-1 rounded-lg p-4
                        has-[button:hover]:bg-sky-lightest
                      "
                    >
                      <div id={textId} class="[&_a]:relative [&_a]:z-1">
                        {#if duplicateIndexes.has(isLinked ? index : linkedSeeds.length + index)}
                          <p class="text-sm font-medium text-red-darkest"
                            >{m.abuse_duplicate()}</p
                          >
                        {/if}
                        <RichTextDisplay
                          html={opinion.content}
                          presentation="statement"
                        />
                      </div>
                      <Button
                        variant="unstyled"
                        class="
                          absolute inset-0 cursor-pointer rounded-lg
                          focus-visible:outline-2
                          focus-visible:outline-primary-base
                          disabled:cursor-not-allowed
                        "
                        {disabled}
                        aria-haspopup="dialog"
                        aria-describedby={textId}
                        onclick={(
                          event: MouseEvent & {
                            currentTarget: HTMLButtonElement;
                          },
                        ) => {
                          startSeed({ opener: event.currentTarget, opinion });
                        }}
                      >
                        <span class="sr-only"
                          >{m.authoring_edit_statement()}</span
                        >
                      </Button>
                    </div>
                    <Button
                      {disabled}
                      variant="quiet"
                      size="icon"
                      aria-label={m.authoring_delete_statement()}
                      aria-describedby={textId}
                      onclick={() => {
                        removeStatements([opinion]);
                      }}
                    >
                      <span
                        class="icon-[lucide--trash-2] size-4 text-ink-light"
                        aria-hidden="true"
                      ></span>
                    </Button>
                  </li>
                {/each}
              </ul>
            {/snippet}
            {#if linkedSeeds.length}
              <StatementGroup
                linked={isLinked}
                count={rows.length}
                {disabled}
                onremoveall={() => {
                  removeStatements(rows);
                }}
                onchangeSelection={isLinked && !dirty
                  ? () => linkedEditor?.changeSelection()
                  : undefined}
              >
                {@render rowList()}
              </StatementGroup>
            {:else if rows.length}
              {@render rowList()}
            {/if}
          {/each}
          {#if removalCount}
            <div class="flex flex-wrap items-center gap-2">
              <p role="status"
                >{m.statement_removals()} ({formatExactAmount(removalCount)})</p
              >
              <Button
                variant="neutral"
                size="control"
                disabled={locked ||
                  (removedLinked.length > 0 && !linkedCurrent(draft))}
                onclick={undoRemovals}
              >
                {m.published_activity_review_undo()}
              </Button>
            </div>
          {/if}
          {#if manualSeeds.length < MAX_SEED_OPINIONS_PER_SUBMISSION}
            <Button
              class="justify-self-start"
              disabled={locked}
              variant="quiet"
              size="control"
              aria-haspopup="dialog"
              onclick={(
                event: MouseEvent & { currentTarget: HTMLButtonElement },
              ) => {
                startSeed({ opener: event.currentTarget });
              }}
            >
              <Icon name="plus" size={16} />{m.authoring_add_statement()}
            </Button>
          {/if}
        </div>
      </Panel>
      {#if issue}
        <p role="status">{m.authoring_mapping_min()}</p>
      {/if}
      {#if result.publicationOwners?.length}
        <MappingDraftPublication
          {result}
          {linked}
          {preparingStatements}
          disabled={locked ||
            dirty ||
            !!issue ||
            overLimit ||
            duplicateIndexes.size > 0 ||
            !!editor ||
            linkedEditor?.blocksPublication() === true ||
            linked.isError ||
            !linkedDraftCanPublish(linked.data?.review) ||
            query.isFetching ||
            query.isError}
        />
      {/if}
    {/if}
    {#if !settings && editor}
      <EditorDialog
        bind:open={
          () => true,
          (next) => {
            if (!next) void closeEditor();
          }
        }
        dirty={changed}
        title={editor.kind === "title"
          ? editor.focusDescription
            ? m.conversation_settings_edit_description()
            : m.conversation_settings_edit_name()
          : editor.adding
            ? m.authoring_add_statement()
            : m.authoring_edit_statement()}
        dir={getTextDirection()}
        closeLabel={m.workspace_dialog_close()}
        variant="composer"
      >
        <form
          id={formId}
          class="grid gap-3"
          onsubmit={(e) => {
            e.preventDefault();
            done();
          }}
        >
          {#if editor.kind === "title"}
            <ConversationDetailFields
              bind:title={() => editor?.value ?? "", updateText}
              bind:descriptionHtml={
                () => (editor?.kind === "title" ? editor.descriptionHtml : ""),
                (descriptionHtml: string) => {
                  if (editor?.kind === "title")
                    editor = { ...editor, descriptionHtml };
                }
              }
              focusDescription={editor.focusDescription}
              showTitleError={false}
              status={description}
              disabled={locked}
            />
          {:else}
            <RichTextEditor
              label={m.authoring_statement()}
              placeholder={m.opinion_placeholder()}
              value={editor.value}
              onValueChange={updateText}
              onready={(field: HTMLElement) => {
                editorField = field;
                field.focus();
              }}
              disabled={locked}
              countLabel={formatCharacterCount({
                count: countPlainTextCharacters(
                  seed?.success
                    ? seed.content.plainText
                    : htmlToCountedText(editor.value),
                ).characterCount,
                limit: MAX_LENGTH_OPINION,
              })}
              invalidMessage={duplicate
                ? m.activity_duplicate_seed()
                : seed && !seed.success && seed.reason !== "plain_text_empty"
                  ? m.authoring_item_too_large()
                  : undefined}
            />
            {#if editor.adding && result.canRequestSeedSuggestions}
              <MappingDraftSeedSuggestions
                target={{
                  draftSlugId,
                  expectedRevision: editor.original.revision,
                }}
                conversationTitle={setup.conversationTitle}
                seedOpinions={statements.map(({ content }) => content)}
                editorValue={editor.value}
                disabled={locked || editor.original.revision !== draft.revision}
                onadd={(text: string) => {
                  void addSuggestedSeed(text);
                }}
                onstale={refreshSuggestionAccess}
              />
            {/if}
          {/if}
        </form>
        {#snippet footer(requestCancel: () => void)}
          <div class="flex flex-wrap gap-2">
            <Button variant="neutral" onclick={requestCancel}
              >{m.project_create_cancel()}</Button
            >
            <Button
              type="submit"
              form={formId}
              variant="solid"
              disabled={!valid || locked}
            >
              {m.authoring_done()}
            </Button>
          </div>
        {/snippet}
      </EditorDialog>
    {/if}
    {#if review}
      <DraftConflictDialog
        visibilityMethod="mapping"
        conflicts={review.conflicts}
        onclose={applyChoices}
      />
    {/if}
    <StatementRemovalReview bind:this={removalReview} />
  {:else}
    <ActivityReadFeedback {query} pending />
  {/if}
  {#if edit?.state === "refused"}
    <section class="grid gap-3 rounded-xl border border-sky-lighter p-4">
      <h2
        class="text-panel-title font-semibold"
        tabindex="-1"
        {@attach (node: HTMLHeadingElement) => {
          node.focus();
        }}
      >
        {m.conversation_edit_unpublished()}
      </h2>
      <p>{m.mapping_draft_statement_refused()}</p>
      <p dir="auto" class="wrap-anywhere whitespace-pre-wrap select-text"
        >{edit.text}</p
      >
      {#if copyFailed}<p role="alert">{m.mapping_draft_copy_failed()}</p>{/if}
      <div class="flex flex-wrap gap-2">
        <Button variant="neutral" onclick={copyRefusedText}
          >{m.mapping_draft_copy_text()}</Button
        >
        <Button variant="neutral" onclick={discard}
          >{m.editor_discard_changes()}</Button
        >
      </div>
    </section>
  {/if}
</section>
