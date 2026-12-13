<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick, untrack } from "svelte";

  import { ApiRequestError, httpStatus } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableDraftReads,
    mappingDraftPreviewKey,
    refreshDraftOverview,
  } from "#lib/api/draft-cache.js";
  import { confirmDraftSave } from "#lib/api/draft-save-recovery.js";
  import { postApiV1ConversationDraftSettingsSave } from "#lib/api/generated/sdk.gen.js";
  import {
    linkedDraftCanPublish,
    linkedReviewOptions,
  } from "#lib/api/linked-draft.js";
  import {
    mappingDraftKey,
    mappingDraftQuery,
    saveMappingDraft,
  } from "#lib/api/mapping-draft.js";
  import { mappingDraftPreviewQuery } from "#lib/api/mapping-draft-preview.js";
  import type { MappingDraftResolution } from "#lib/api/mapping-draft-publication.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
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
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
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
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    htmlToCountedText,
    normalizeRichTextInput,
  } from "../../../../../shared/src/richText.js";
  import {
    getSeedOpinionComparisonKey,
    MAX_SEED_OPINIONS_PER_SUBMISSION,
  } from "../../../../../shared/src/seedOpinions.js";
  import {
    countPlainTextCharacters,
    MAX_LENGTH_CONVERSATION_BODY,
    MAX_LENGTH_CONVERSATION_TITLE,
    MAX_LENGTH_OPINION,
  } from "../../../../../shared/src/shared.js";
  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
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
  import { mappingDraftPreviewInput } from "./mapping-draft-preview-input.js";
  import MappingDraftPublication from "./mapping-draft-publication.svelte";
  import MappingDraftSeedSuggestions from "./mapping-draft-seed-suggestions.svelte";
  import { organizationBackLink } from "./organization-navigation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    draftSlugId,
    settings,
    fallback,
    fallbackResolved,
  }: {
    draftSlugId: string;
    settings: boolean;
    fallback: Snippet;
    fallbackResolved: boolean;
  } = $props();
  type Resolution = Extract<MappingDraftResolution, { kind: "draft" }>;
  const session = getProjectManagementSession();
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
  let wasMapping = $state(false);
  let busy = $state(false);
  let notice = $state<string>();
  let review = $state.raw<ReturnType<typeof compare>>();
  let mounted = true;
  const lifetime = new AbortController();
  onDestroy(() => {
    mounted = false;
    lifetime.abort();
  });
  const locked = $derived(busy || needsCheck || !!review);
  const previewVisit = getActivityPreviewVisit();
  // Preview may incorporate unrelated remote changes, but never combine
  // conflicting input or replace the original snapshot used on Save.
  const previewChanges = $derived.by(() => {
    if (result?.kind !== "draft") return;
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
    if (previewQuery.isFetching || !previewQuery.isFetched)
      return { kind: "loading" } as const;
    return {
      kind: "unavailable",
      message: previewQuery.isError
        ? m.authoring_action_failed()
        : m.mapping_draft_conflict(),
      retry: () => {
        if (!previewQuery.isError) void query.refetch();
        void previewQuery.refetch();
      },
    } as const;
  });
  function discard() {
    edits().delete(draftSlugId);
    settingsEdits.delete(settingsKey);
    review = undefined;
    notice = undefined;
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
        busy: () => busy,
      },
      getInput: () =>
        previewDraft &&
        previewChanges &&
        mappingDraftPreviewInput({
          draft: previewDraft,
          ...previewChanges,
          savedPreModerationOverride: draft?.preModerationEnabledOverride,
          dir: getTextDirection(),
        }),
      getPreparation: () => previewPreparation,
      getRetryRefresh: () =>
        previewDraft && previewQuery.isError
          ? () => void previewQuery.refetch()
          : undefined,
    }),
  );

  // The dialog owns its input until Done; cancelling never mutates the
  // staged batch. Pin the version shown at opening, even before typing.
  type Editor = { original: MappingDraft; value: string; initial: string } & (
    | {
        kind: "title";
        descriptionHtml: string;
        initialDescription: string;
        focusDescription: boolean;
      }
    | { kind: "seedOpinion"; draftSeedSlugId: string; adding: boolean }
    | { kind: "removeSeedOpinion"; draftSeedSlugId: string }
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
    const id = editor.draftSeedSlugId;
    return setup.seedOpinions.some(
      (other) =>
        other.draftSeedSlugId !== id &&
        getSeedOpinionComparisonKey(htmlToCountedText(other.content)) === key,
    );
  });
  const valid = $derived(
    editor?.kind === "removeSeedOpinion" ||
      (changed &&
        !!editor &&
        (editor.kind === "title"
          ? !!editor.value.trim() &&
            editor.value.length <= MAX_LENGTH_CONVERSATION_TITLE &&
            (editor.initialDescription === editor.descriptionHtml ||
              description.success)
          : seed?.success === true && !duplicate)),
  );

  function startTitle({
    opener,
    focusDescription,
  }: {
    opener: HTMLElement;
    focusDescription: boolean;
  }) {
    if (!setup || !draft || locked) return;
    returnFocus = opener;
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
    remove,
  }: {
    opener: HTMLElement;
    opinion?: MappingDraft["seedOpinions"][number];
    remove?: boolean;
  }) {
    if (!draft || locked) return;
    returnFocus = opener;
    const initial = opinion?.content ?? "";
    editor = {
      original: staged?.original ?? draft,
      initial,
      value: initial,
      draftSeedSlugId: opinion?.draftSeedSlugId ?? generateRandomSlugId(16),
      ...(remove
        ? { kind: "removeSeedOpinion" }
        : { kind: "seedOpinion", adding: !opinion }),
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
      const { kind, draftSeedSlugId } = editor;
      if (kind === "removeSeedOpinion")
        patch.seeds = [{ kind, draftSeedSlugId }];
      else if (seed?.success)
        patch.seeds = [{ kind, draftSeedSlugId, content: seed.content.html }];
      else return;
    }
    const next = stageMappingDraft({
      original: editor.original,
      changes: staged?.changes,
      patch,
    });
    if (next) edits().set(draftSlugId, next);
    else edits().delete(draftSlugId);
    notice = undefined;
    void closeEditor();
  }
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

  function preserveRefusedEdit() {
    // Drop the private opening snapshot on denial. Only retain authored text.
    const changes = staged?.changes;
    const text = [
      changes?.conversationTitle,
      changes?.conversationBody && htmlToCountedText(changes.conversationBody),
      ...(changes?.seeds?.map((row) =>
        row.kind === "seedOpinion" ? htmlToCountedText(row.content) : undefined,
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
    discard();
    if (setupResult.kind === "ready")
      edits().set(draftSlugId, {
        state: "editing",
        original: current.draft,
        changes: setupResult.changes,
      });
    if (kept) settingsEdits.set(settingsKey, kept);
  }
  function needsReview(comparison: ReturnType<typeof compare>) {
    if (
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

  async function copyRefusedText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      notice = m.authoring_action_failed();
    }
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
    const projectManagementSlugId = draft.projectManagementSlugId;
    const active = () =>
      mounted &&
      session.userId === userId &&
      result?.kind === "draft" &&
      result.draft.projectManagementSlugId === projectManagementSlugId;
    const readFresh = async () => {
      const read = await query.refetch({
        throwOnError: true,
        cancelRefetch: true,
      });
      if (
        !active() ||
        read.data?.kind !== "draft" ||
        read.data.draft.projectManagementSlugId !== projectManagementSlugId
      )
        return;
      return read.data;
    };
    const overview = { cache, userId, projectManagementSlugId };
    busy = true;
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
        const changes =
          activity.kind === "ready" ? activity.changes : undefined;
        const settingsPatch =
          preferences.kind === "ready" ? preferences.changes : undefined;
        if (!changes && !settingsPatch) {
          discard();
          notice = m.published_mapping_changes_saved();
          return;
        }
        // Both reviews used this same authorized snapshot. Persist the exact
        // attempt in the account workspace before sending a single write.
        const receipt = {
          draftSlugId,
          expectedRevision: current.draft.revision,
          saveId: crypto.randomUUID(),
        };
        edits().set(draftSlugId, {
          state: "unconfirmed",
          saveId: receipt.saveId,
          original: current.draft,
          changes: changes ?? {},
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
          const status = httpStatus(error);
          if (status === 401 || status === 403 || status === 404) {
            await retireDeniedDraft(userId);
            return;
          }
          if (!write) return;
          restoreAttempt();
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
      notice = needsCheck
        ? m.mapping_draft_unconfirmed()
        : m.authoring_action_failed();
    } finally {
      busy = false;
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
    mx-auto grid max-w-3xl gap-5 p-4
    md:p-10
  "
>
  {#if query.isError && !needsCheck && !(result?.kind === "unavailable" && fallbackResolved)}
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button variant="neutral" onclick={() => void query.refetch()}
      >{m.project_create_retry()}</Button
    >
  {/if}
  {#if result?.kind === "unavailable" && !wasMapping && !edit}
    {@render fallback()}
  {:else if result?.kind === "unavailable" || result?.kind === "published"}
    {#if result.kind === "published"}
      <Button
        variant="quiet"
        class="justify-self-start"
        href={managementConversationHref(result.conversationSlugId)}
      >
        {m.settings_read_published()}
      </Button>
    {:else}
      <p role="status">{m.project_create_not_found()}</p>
    {/if}
  {:else if draft && setup && result?.kind === "draft"}
    <!-- Child queries can run after revocation clears the draft but before
         this account-and-draft keyed branch unmounts. -->
    {@const projectManagementSlugId = untrack(
      () => draft.projectManagementSlugId,
    )}
    <Button
      variant="quiet"
      class="justify-self-start"
      href={managementProjectSlugHref(projectManagementSlugId)}
    >
      {m.project_draft_back_to_project()}
    </Button>
    <ConversationSetupSummary
      {projectManagementSlugId}
      anchorId={draftSlugId}
      disabled={locked}
      title={setup.conversationTitle || m.project_workspace_activity_untitled()}
      description={setup.conversationBody}
    >
      {#snippet actions()}
        {#if !settings}
          <div class="flex flex-wrap gap-2">
            {#each [false, true] as focusDescription (focusDescription)}
              <Button
                variant="neutral"
                size="control"
                disabled={locked}
                onclick={(
                  event: MouseEvent & { currentTarget: HTMLButtonElement },
                ) => {
                  startTitle({ opener: event.currentTarget, focusDescription });
                }}
              >
                {focusDescription
                  ? m.conversation_settings_edit_description()
                  : m.conversation_settings_edit_name()}
              </Button>
            {/each}
          </div>
        {/if}
      {/snippet}
    </ConversationSetupSummary>
    {#if settings}
      <DraftSettings
        {settingsKey}
        {result}
        stale={locked || query.isFetching || query.isError}
        setupDirty={!!staged}
        onclose={closeSettings}
      />
    {:else}
      {#if needsCheck && !busy}
        <p role="status"
          >{staged?.state === "refreshing"
            ? m.project_create_workspace_error()
            : m.mapping_draft_unconfirmed()}</p
        >
        <Button variant="neutral" onclick={() => void save(true)}
          >{m.project_create_check_again()}</Button
        >
      {:else if notice}
        <p role="status">{notice}</p>
      {/if}
      <LiveLinkedDraftReview
        bind:this={linkedEditor}
        value={linked.data}
        error={linked.error}
        disabled={locked || dirty}
        {projectManagementSlugId}
        targetType="polis"
        onrefresh={async () => {
          const response = await linked.refetch();
          return response.isSuccess ? response.data : undefined;
        }}
        onsaved={() => {
          void query.refetch();
          void previewQuery.refetch();
        }}
      />
      {#if result.publicationOwners?.length}
        <MappingDraftPublication
          {result}
          disabled={locked ||
            dirty ||
            !!editor ||
            linkedEditor?.blocksPublication() === true ||
            linked.isError ||
            !linkedDraftCanPublish(linked.data?.review) ||
            query.isFetching ||
            query.isError}
        />
      {/if}
      <h2
        class="text-title-sm font-semibold"
        tabindex="-1"
        {@attach (node: HTMLHeadingElement) => {
          seedHeading = node;
          return () => {
            seedHeading = undefined;
          };
        }}>{m.authoring_seed_opinions()}</h2
      >
      {#each setup.seedOpinions as opinion (opinion.draftSeedSlugId)}
        <div class="grid gap-2 rounded-xl border border-sky-lighter p-4">
          <RichTextDisplay html={opinion.content} presentation="statement" />
          <Button
            class="justify-self-start"
            disabled={locked}
            variant="quiet"
            onclick={(
              event: MouseEvent & { currentTarget: HTMLButtonElement },
            ) => {
              startSeed({ opener: event.currentTarget, opinion });
            }}>{m.authoring_edit_statement()}</Button
          >
          <Button
            class="justify-self-start"
            disabled={locked}
            variant="quiet"
            onclick={(
              event: MouseEvent & { currentTarget: HTMLButtonElement },
            ) => {
              startSeed({ opener: event.currentTarget, opinion, remove: true });
            }}>{m.authoring_delete_statement()}</Button
          >
        </div>
      {/each}
      {#if setup.seedOpinions.length < MAX_SEED_OPINIONS_PER_SUBMISSION}
        <Button
          class="justify-self-start"
          disabled={locked}
          variant="neutral"
          onclick={(
            event: MouseEvent & { currentTarget: HTMLButtonElement },
          ) => {
            startSeed({ opener: event.currentTarget });
          }}>{m.authoring_add_statement()}</Button
        >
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
          : editor.kind === "removeSeedOpinion"
            ? m.authoring_delete_statement()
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
            <Field
              label={m.conversation_settings_name()}
              bind:value={() => editor?.value ?? "", updateText}
              inputProps={{
                maxlength: MAX_LENGTH_CONVERSATION_TITLE,
                required: true,
                dir: "auto",
              }}
            />
            <RichTextEditor
              label={m.conversation_settings_description()}
              value={editor.descriptionHtml}
              onValueChange={(descriptionHtml: string) => {
                if (editor?.kind === "title")
                  editor = { ...editor, descriptionHtml };
              }}
              onready={(field: HTMLElement) => {
                if (editor?.kind === "title" && editor.focusDescription)
                  field.focus();
              }}
              disabled={locked}
              placeholder={m.conversation_settings_add_description()}
              invalidMessage={description.success
                ? undefined
                : description.reason === "html_too_long"
                  ? m.authoring_item_too_large()
                  : m.conversation_settings_description_too_long({
                      limit: formatExactAmount(MAX_LENGTH_CONVERSATION_BODY),
                    })}
              countLabel={!description.success &&
              description.reason === "html_too_long"
                ? ""
                : formatCharacterCount({
                    count: description.success
                      ? countPlainTextCharacters(description.content.plainText)
                          .characterCount
                      : description.count,
                    limit: MAX_LENGTH_CONVERSATION_BODY,
                  })}
            />
          {:else if editor.kind === "removeSeedOpinion"}
            <p>{m.authoring_delete_statement_confirm()}</p>
            <RichTextDisplay html={editor.value} presentation="statement" />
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
                seedOpinions={setup.seedOpinions.map(({ content }) => content)}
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
        conflicts={review.conflicts}
        onclose={applyChoices}
      />
    {/if}
  {:else if !query.isError}
    <Skeleton class="h-24 w-full rounded-xl" />
  {/if}
  {#if edit?.state === "refused"}
    <section class="grid gap-3 rounded-xl border border-sky-lighter p-4">
      <h2
        class="text-title-sm font-semibold"
        tabindex="-1"
        {@attach (node: HTMLHeadingElement) => {
          node.focus();
        }}
      >
        {m.conversation_edit_unpublished()}
      </h2>
      <p>{m.mapping_draft_statement_refused()}</p>
      <p dir="auto" class="wrap-anywhere whitespace-pre-wrap">{edit.text}</p>
      {#if notice}<p role="status">{notice}</p>{/if}
      <div class="flex flex-wrap gap-2">
        <Button
          variant="neutral"
          onclick={() => void copyRefusedText(edit.text)}
          >{m.moderation_copy_statement()}</Button
        >
        <Button variant="neutral" onclick={discard}
          >{m.editor_discard_changes()}</Button
        >
      </div>
    </section>
  {/if}
</section>
