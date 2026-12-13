<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, untrack } from "svelte";

  import { defaultGatheringResponseFormat } from "#lib/api/agora/draft-authoring.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableDraftReads,
    refreshDraftOverview,
  } from "#lib/api/draft-cache.js";
  import { confirmDraftSave } from "#lib/api/draft-save-recovery.js";
  import { gatheringAmendmentPreviewOptions } from "#lib/api/gathering-amendment-preview.js";
  import {
    discardGatheringDraft,
    type GatheringDraftChange,
    gatheringDraftKey,
    gatheringDraftQuery,
    type GatheringDraftSubmission,
    saveGatheringDraft,
  } from "#lib/api/gathering-draft.js";
  import {
    linkedDraftCanPublish,
    linkedReviewForPreview,
    linkedReviewOptions,
  } from "#lib/api/linked-draft.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { reviewGatheringDraft } from "$logic/agora/draft-edit-review.js";
  import { combineDraftReviews } from "$logic/agora/draft-save-review.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import type { EditChoice } from "$logic/shared/compare-edit.js";
  import {
    getDraftSettingsEdits,
    reviewStagedSettings,
    stageReviewedSettings,
  } from "$state/agora/draft-settings.js";
  import {
    type GatheringDraftAttempt,
    type GatheringDraftPatch,
    type GatheringDraftSnapshot,
    type GatheringVisibilityChange,
    type GatheringVisibilityEdit,
    getGatheringDraftEdits,
  } from "$state/agora/gathering-draft-edits.svelte.js";
  import GatheringResponseFormatSummary from "$ui/agora/gathering-response-format-summary.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    createGatheringAnswerParser,
    gatheringResponseFormat,
  } from "../../../../../shared/src/gathering.js";
  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import { MAX_LENGTH_CONVERSATION_TITLE } from "../../../../../shared/src/shared.js";
  import { activityPreviewInput } from "./activity-preview-input.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import DraftConflictDialog from "./draft-conflict-dialog.svelte";
  import DraftSettings from "./draft-settings.svelte";
  import { draftSettingsPreview } from "./draft-settings-preview.js";
  import EditorDialog from "./editor-dialog.svelte";
  import GatheringResponseFormatEditor from "./gathering-response-format-editor.svelte";
  import LiveLinkedDraftReview from "./live-linked-draft-review.svelte";
  import {
    managementConversationHref,
    managementDraftHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import DraftPublication from "./mapping-draft-publication.svelte";
  import { organizationBackLink } from "./organization-navigation.js";
  import { practiceProject } from "./practice-project.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SeedContentPanel from "./seed-content-panel.svelte";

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
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const settingsEdits = getDraftSettingsEdits();
  const settingsKey = $derived(`gathering:${session.userId}:${draftSlugId}`);
  const keptSettings = $derived(settingsEdits.get(settingsKey));
  async function readFreshSettings() {
    const key = settingsKey;
    const project = draft?.projectManagementSlugId;
    const { data } = await query.refetch({
      throwOnError: true,
      cancelRefetch: true,
    });
    return mounted &&
      key === settingsKey &&
      data?.kind === "draft" &&
      project === data.draft.projectManagementSlugId
      ? { ...data, projectParticipationMode: data.project.participationMode }
      : undefined;
  }
  const getScope = getGatheringDraftEdits();
  function clearDraftEdits() {
    const scope = getScope();
    settingsEdits.delete(settingsKey);
    scope.edits.delete(draftSlugId);
    scope.visibility.delete(draftSlugId);
    scope.attempts.delete(draftSlugId);
    conflict = undefined;
    notice = undefined;
  }
  function clearUnavailableDraft() {
    clearDraftEdits();
    modalBase = undefined;
    visibilityEdit = undefined;
    discardOpen = false;
    discardTarget = undefined;
  }
  const query = createQuery(() =>
    gatheringDraftQuery({
      client: session.client,
      getUserId: () => session.userId,
      draftSlugId,
      locale: getDisplayLocale(),
      onSessionError: session.reportSessionError,
      onUnavailable: clearUnavailableDraft,
    }),
  );
  const result = $derived(
    query.data?.kind === "draft" &&
      (!query.isError || isTransientReadFailure(query.error))
      ? {
          ...query.data,
          projectParticipationMode: query.data.project.participationMode,
        }
      : undefined,
  );
  const draft = $derived(result?.draft);
  let wasGathering = $state(false);
  // A project-list revocation updates the cache without running the
  // resolver. A known Gathering is no longer a miss for another editor.
  function resolveDestination() {
    if (draft) wasGathering = true;
    else if (wasGathering && query.data?.kind === "unavailable")
      untrack(clearUnavailableDraft);
  }
  $effect(resolveDestination);
  let linkedEditor = $state<{ blocksPublication(): boolean }>();
  function linkedOptions(snapshot: typeof draft) {
    return linkedReviewOptions({
      projectManagementSlugId: snapshot?.projectManagementSlugId,
      onSessionError: session.reportSessionError,
      client: session.client,
      getUserId: () => session.userId,
      locale: getDisplayLocale(),
      draftSlugId,
      editorRevision: snapshot?.revision,
    });
  }
  const linked = createQuery(() => ({
    ...linkedOptions(draft),
    enabled: draft !== undefined,
  }));
  const plannedAmendment = $derived(linked.data?.review.kind === "planned");
  const previewReview = $derived(linkedReviewForPreview(linked));
  const edit = $derived(getScope().edits.get(draftSlugId));
  let visibilityEdit = $state.raw<GatheringVisibilityEdit>();
  const keptVisibility = $derived(getScope().visibility.get(draftSlugId));
  const attempt = $derived(getScope().attempts.get(draftSlugId));
  const dirty = $derived(!!edit || !!keptVisibility || !!keptSettings);
  function matchesVisibility({
    saved,
    change,
  }: {
    saved: NonNullable<typeof draft>["change"];
    change: GatheringVisibilityChange;
  }) {
    return change.responseVisibility !== undefined
      ? change.responseVisibility === saved.responseVisibility
      : change.communityResultsVisibility ===
          (saved.communityResultsVisibility ??
            (saved.responseVisibility === "facilitators"
              ? "facilitators_only"
              : "everyone"));
  }
  const visibilityEditable = $derived(
    result?.amendmentSource
      ? result.amendmentSource.responseVisibility !== "facilitators"
      : !linked.isError && linked.data?.review.kind === "none",
  );
  const published = $derived(
    query.data?.kind === "published" &&
      !query.isError &&
      !query.isFetching &&
      query.isFetchedAfterMount
      ? query.data
      : undefined,
  );
  function followPublishedBookmark(
    anchor: HTMLAnchorElement | HTMLButtonElement,
  ) {
    if (anchor instanceof HTMLAnchorElement && !dirty)
      void goto(anchor.href, { replace: true, state: page.state });
  }
  let modalBase = $state.raw<{
    content: AuthoringContent;
    original: GatheringDraftSnapshot;
  }>();
  const dir = $derived(getTextDirection());
  const title = $derived(
    edit?.patch.title ?? draft?.change.conversationTitle ?? "",
  );
  const descriptionHtml = $derived(
    edit?.patch.descriptionHtml ?? draft?.change.conversationBody ?? "",
  );
  const description = $derived(htmlToCountedText(descriptionHtml));
  const savedOrStagedCollectionVisibility = $derived(
    keptVisibility?.change.responseVisibility ??
      draft?.change.responseVisibility ??
      "everyone",
  );
  const visibility = $derived(
    result?.amendmentSource &&
      (result.amendmentSource.responseVisibility === "facilitators" ||
        savedOrStagedCollectionVisibility === "facilitators")
      ? "facilitators_only"
      : (keptVisibility?.change.communityResultsVisibility ??
          draft?.change.communityResultsVisibility ??
          (savedOrStagedCollectionVisibility === "facilitators"
            ? "facilitators_only"
            : "everyone")),
  );
  const participation = $derived({
    kind: "gathering" as const,
    gatheringMode:
      result?.amendmentSource || plannedAmendment
        ? ("amend" as const)
        : ("new" as const),
    allowNewResponses:
      edit?.patch.allowNewResponses ?? draft?.change.allowNewResponses ?? true,
    responseVisibility:
      visibility === "everyone"
        ? ("everyone" as const)
        : ("facilitators" as const),
  });
  const closeSourceOnPublish = $derived(
    edit?.patch.closeSourceOnPublish ?? draft?.change.closeSourceOnPublish,
  );
  const savedContent = $derived<AuthoringContent>({
    statements: [],
    format: draft?.change.responseFormat.length
      ? draft.change.responseFormat
      : defaultGatheringResponseFormat(),
    responses:
      draft?.change.seedGatheringResponses.map((answers, index) => ({
        id: `saved-seed:${index}`,
        answers,
      })) ?? [],
  });
  const content = $derived(
    modalBase?.content ?? edit?.patch.content ?? savedContent,
  );
  const format = $derived(gatheringResponseFormat.safeParse(content.format));
  const validatedSeeds = $derived.by(() => {
    if (!format.success) return undefined;
    const parse = createGatheringAnswerParser(format.data);
    try {
      return content.responses.map((response) => ({
        ...response,
        answers: parse(response.answers),
      }));
    } catch {
      return undefined;
    }
  });
  let busy = $state(false);
  let notice = $state<"saved" | "conflict" | "failed">();
  type Current = NonNullable<typeof result>;
  type Review = ReturnType<typeof review>;
  type Ready = Extract<Review, { kind: "ready" }>;
  let conflict = $state.raw<{
    current: Current;
    review: Extract<Review, { kind: "conflict" }>;
    active: () => boolean;
  }>();
  const previewVisit = getActivityPreviewVisit();
  const sourceId = $derived(
    visibility === "everyone" && previewReview && !plannedAmendment
      ? result?.amendmentSource?.conversationSlugId
      : undefined,
  );
  const copies = createQuery(() =>
    gatheringAmendmentPreviewOptions({
      sourceConversationSlugId: previewVisit.open ? sourceId : undefined,
      locale: getDisplayLocale(),
      selection:
        previewReview?.kind === "selected" &&
        previewReview.selection.sourceType === "gathering"
          ? previewReview.selection.selectedResponses
          : undefined,
    }),
  );
  onDestroy(
    previewVisit.register({
      isSupported: () => !!result,
      settingsDisabled: () => pending || !!modalBase,
      isAvailable: () =>
        !!result &&
        !previewConflict &&
        !!previewReview &&
        !pending &&
        !!validatedSeeds,
      isDirty: () => dirty,
      draftSave: {
        save: () => void save(),
        disabled: () => saveDisabled,
        busy: () => busy,
      },
      discard: () => {
        if (!busy) clearDraftEdits();
      },
      getInput: getPreview,
      getPreparation: () => {
        if (!sourceId) return undefined;
        if (copies.isError || copies.data?.kind === "changed")
          return {
            kind: "unavailable",
            message: copies.isError
              ? m.authoring_action_failed()
              : m.mapping_draft_conflict(),
            retry: () => {
              void linked.refetch();
              void copies.refetch();
            },
          };
        if (!copies.data) return { kind: "loading" };
      },
    }),
  );
  const pending = $derived(busy || !!attempt || !!conflict);
  let discardTarget = $state.raw<NonNullable<typeof draft>>();
  let discardOpen = $state(false);
  let discardStatus = $state<
    "review" | "saving" | "checking" | "unknown" | "failed"
  >("review");
  let mounted = true;
  const lifetime = new AbortController();
  onDestroy(() => {
    mounted = false;
    lifetime.abort();
  });

  let undoVisibility: (() => void) | undefined;
  async function closeSettings() {
    const href = managementDraftHref(draftSlugId);
    const previous = organizationBackLink({
      origin: page.state.previousScreen,
      observedPush: true,
      replace: (target) => goto(target, { replace: true }),
    });
    try {
      if (previous?.href === new URL(href, location.origin).href)
        await previous.follow();
      else await goto(href, { replace: true });
    } catch (error) {
      // DraftSettings rolls back its own staging if navigation fails.
      if (mounted) undoVisibility?.();
      throw error;
    } finally {
      undoVisibility = undefined;
    }
  }

  function changeVisibility(change: GatheringVisibilityChange) {
    if (!result || pending || !visibilityEditable) return;
    const unchanged =
      change.responseVisibility !== undefined
        ? change.responseVisibility === participation.responseVisibility
        : change.communityResultsVisibility === visibility;
    visibilityEdit = unchanged
      ? undefined
      : {
          original:
            visibilityEdit?.original ?? keptVisibility?.original ?? result,
          change,
        };
  }

  function stageVisibility() {
    if (!visibilityEdit || pending || !visibilityEditable) return;
    const store = getScope().visibility;
    const previous = keptVisibility;
    const change = visibilityEdit;
    undoVisibility = () => {
      if (store !== getScope().visibility || !result) return;
      if (previous) store.set(draftSlugId, previous);
      else store.delete(draftSlugId);
      visibilityEdit = change;
    };
    if (
      matchesVisibility({
        saved: visibilityEdit.original.draft.change,
        change: visibilityEdit.change,
      })
    )
      store.delete(draftSlugId);
    else store.set(draftSlugId, visibilityEdit);
    visibilityEdit = undefined;
    notice = undefined;
  }

  function showDiscard() {
    if (!draft || pending || dirty) return;
    if (discardStatus !== "unknown") {
      discardTarget = draft;
      discardStatus = "review";
    }
    discardOpen = true;
  }

  async function discard(checkOnly: boolean) {
    const { userId, client } = session;
    const target = discardTarget;
    if (
      !userId ||
      !client ||
      !target ||
      !discardOpen ||
      (checkOnly ? discardStatus !== "unknown" : discardStatus !== "review")
    )
      return;
    const active = () =>
      mounted &&
      session.userId === userId &&
      draftSlugId === target.draftSlugId;
    discardStatus = checkOnly ? "checking" : "saving";
    try {
      if (!checkOnly) {
        try {
          await discardGatheringDraft({
            client,
            draftSlugId: target.draftSlugId,
            expectedRevision: target.revision,
          });
        } catch (error) {
          if (!isUncertainWrite(error)) throw error;
          if (!active()) return;
          discardStatus = "checking";
          checkOnly = true;
        }
      }
      if (!active()) return;
      if (checkOnly) {
        const outcome = await query.refetch({ throwOnError: true });
        if (!active()) return;
        if (
          outcome.data?.kind !== "discarded" ||
          outcome.data.revision !== target.revision + 1
        ) {
          discardStatus = "failed";
          return;
        }
      }
      clearDraftEdits();
      clearUnavailableDraftReads({
        cache,
        filters: { queryKey: [gatheringDraftKey, userId, draftSlugId] },
      });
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
    // Pin the editor's opening snapshot until Done or Cancel. A background
    // refresh must not retarget a seed or change the format beneath the dialog.
    modalBase =
      editing && result
        ? { content, original: edit?.original ?? result }
        : undefined;
  }

  function stage(change: GatheringDraftPatch) {
    if (!result || pending) return false;
    getScope().edits.set(draftSlugId, {
      original: edit?.original ?? modalBase?.original ?? result,
      patch: { ...edit?.patch, ...change },
    });
    notice = undefined;
    return true;
  }

  function stageFormat(next: GatheringResponseFormat) {
    const fields = new Set(next.map(({ fieldId }) => fieldId));
    return stage({
      content: {
        ...content,
        format: next,
        responses: content.responses.map((response) => ({
          ...response,
          answers: response.answers.filter(({ fieldId }) =>
            fields.has(fieldId),
          ),
        })),
      },
    });
  }

  const saveDisabled = $derived(
    !dirty ||
      pending ||
      settings ||
      discardOpen ||
      !!modalBase ||
      linkedEditor?.blocksPublication() === true ||
      !result ||
      query.isFetching ||
      (!!keptVisibility && !visibilityEditable) ||
      (!!edit &&
        (!title.trim() ||
          (!format.success && !plannedAmendment) ||
          (!!edit.patch.content && !validatedSeeds))),
  );
  const proposal = $derived.by(() => {
    if (!edit) return;
    const {
      title: editedTitle,
      descriptionHtml,
      content: editedContent,
      ...choices
    } = edit.patch;
    const submitted: GatheringDraftChange = {
      ...choices,
      ...(editedTitle === undefined
        ? {}
        : { conversationTitle: editedTitle.trim() }),
      ...(descriptionHtml === undefined
        ? {}
        : { conversationBody: descriptionHtml }),
      ...(editedContent && format.success
        ? {
            responseSetup: {
              responseFormat: format.data,
              seedGatheringResponses: editedContent.responses.map(
                ({ answers }) => answers,
              ),
            },
          }
        : {}),
    };
    return submitted;
  });

  function review(current: Current) {
    // Visibility is staged in Settings but saved as a method field. Its
    // opening snapshot may differ from both Setup and shared Settings.
    const additional = combineDraftReviews({
      setup: keptVisibility
        ? reviewGatheringDraft({
            original: keptVisibility.original,
            current,
            mine: keptVisibility.change,
          })
        : { kind: "satisfied" },
      settings: reviewStagedSettings({ kept: keptSettings, current }),
    });
    return combineDraftReviews({
      setup:
        edit && proposal
          ? reviewGatheringDraft({
              original: edit.original,
              current,
              mine: proposal,
            })
          : { kind: "satisfied" },
      settings: additional,
    });
  }
  const previewConflict = $derived.by(() => {
    if (!result || !dirty) return false;
    const { kind } = review(result);
    return kind === "blocked" || kind === "conflict";
  });

  function reviewForSave({
    current,
    active,
  }: {
    current: Current;
    active: () => boolean;
  }) {
    const decision = review(current);
    if (decision.kind === "conflict") {
      conflict = { current, review: decision, active };
    } else if (decision.kind === "blocked") {
      notice = "conflict";
    }
    return decision;
  }

  function closeConflict(choices?: ReadonlyMap<string, EditChoice>) {
    const frozen = conflict;
    conflict = undefined;
    if (!frozen || !choices || !frozen.active() || !result) return;
    const decision = frozen.review.resolve(choices);
    if (decision.kind === "blocked" || decision.kind === "conflict") {
      notice = "conflict";
      return;
    }
    const { current } = frozen;
    const priorContent = edit?.patch.content;
    const visibility = keptVisibility?.change;
    clearDraftEdits();
    if (decision.kind === "satisfied") return;
    // Apply only stages selected changes on the reviewed snapshot. Save
    // rereads it, including any edits made while the dialog was open.
    const { change, settings: additional } = decision.changes;
    if (change) {
      getScope().edits.set(draftSlugId, {
        original: current,
        patch: {
          title: change.conversationTitle,
          descriptionHtml: change.conversationBody,
          allowNewResponses: change.allowNewResponses,
          closeSourceOnPublish: change.closeSourceOnPublish,
          content: change.responseSetup ? priorContent : undefined,
        },
      });
    }
    if (additional?.change && visibility) {
      getScope().visibility.set(draftSlugId, {
        original: current,
        change: visibility,
      });
    }
    if (additional?.settings) {
      const kept = stageReviewedSettings({
        baseline: current,
        changes: additional.settings,
      });
      if (kept) settingsEdits.set(settingsKey, kept);
    }
  }

  function submission({
    change,
    settings: additional,
  }: Ready["changes"]): GatheringDraftSubmission {
    const settings = additional?.settings;
    if (change || additional?.change)
      return { change: { ...change, ...additional?.change }, settings };
    if (settings) return { settings };
    throw new Error("Missing changes for a ready Gathering draft");
  }

  function check() {
    return save(true);
  }

  async function save(checkOnly = false) {
    const { client, userId } = session;
    if (
      !mounted ||
      !client ||
      !userId ||
      !draft ||
      busy ||
      (checkOnly ? !attempt : saveDisabled)
    )
      return;
    const { projectManagementSlugId } = draft;
    const key = settingsKey;
    const owner = getScope();
    const staged = { edit, keptVisibility, keptSettings };
    const active = () =>
      mounted &&
      getScope() === owner &&
      settingsKey === key &&
      edit === staged.edit &&
      keptVisibility === staged.keptVisibility &&
      keptSettings === staged.keptSettings;
    busy = true;
    notice = undefined;
    try {
      let receipt: GatheringDraftAttempt | undefined = attempt;
      let submitted: GatheringDraftSubmission | undefined;
      if (!checkOnly) {
        const current = await readFreshSettings();
        if (!current || !active() || attempt) return;
        const decision = reviewForSave({ current, active });
        if (decision.kind === "satisfied") {
          clearDraftEdits();
          notice = "saved";
          return;
        }
        if (decision.kind !== "ready") return;
        if (decision.changes.settings?.change) {
          // A new revision also changes the linked query key. Await that
          // review rather than treating its loading state as a restriction.
          if (!current.amendmentSource) {
            const source =
              !linked.isError &&
              linked.data?.revision === decision.expectedRevision
                ? linked.data
                : await cache.query(linkedOptions(current.draft));
            if (!active() || owner.attempts.has(draftSlugId)) return;
            if (
              source.revision !== decision.expectedRevision ||
              source.review.kind !== "none"
            ) {
              notice = "conflict";
              return;
            }
          } else if (
            current.amendmentSource.responseVisibility === "facilitators"
          ) {
            notice = "conflict";
            return;
          }
        }
        submitted = submission(decision.changes);
        receipt = {
          saveId: crypto.randomUUID(),
          expectedRevision: decision.expectedRevision,
        };
        owner.attempts.set(draftSlugId, receipt);
      }
      if (!receipt) return;
      const ownsReceipt = () =>
        active() && owner.attempts.get(draftSlugId) === receipt;
      function report(error: unknown) {
        if (!ownsReceipt()) return;
        if (hasHttpStatus(error, [401, 403, 404])) {
          clearUnavailableDraft();
          clearUnavailableDraftReads({
            cache,
            filters: { queryKey: [gatheringDraftKey, userId, draftSlugId] },
          });
          void query.refetch();
        }
        session.reportSessionError(error);
      }
      const body = submitted && { draftSlugId, ...receipt, ...submitted };
      try {
        const confirmed = await confirmDraftSave({
          client,
          draftSlugId,
          ...receipt,
          signal: lifetime.signal,
          onReadError: report,
          write: body
            ? () =>
                saveGatheringDraft({
                  client,
                  getUserId: () => (ownsReceipt() ? session.userId : undefined),
                  body,
                })
            : undefined,
        });
        if (!confirmed || !ownsReceipt()) return;
      } catch (error) {
        report(error);
        if (!ownsReceipt()) return;
        if (checkOnly || isUncertainWrite(error)) return;
        owner.attempts.delete(draftSlugId);
        if (hasHttpStatus(error, 409)) {
          notice = "conflict";
          const current = await readFreshSettings();
          if (current && active()) reviewForSave({ current, active });
        } else notice = "failed";
        return;
      }
      // The exact receipt, not the current field values, proves our save.
      clearDraftEdits();
      notice = "saved";
      refreshDraftOverview({ cache, userId, projectManagementSlugId });
      await readFreshSettings();
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      if (!attempt && !notice) notice = "failed";
    } finally {
      busy = false;
    }
  }

  function getPreview() {
    if (!result || !format.success || !validatedSeeds) return undefined;
    const source = sourceId ? copies.data : undefined;
    if (sourceId && (!source || source.kind === "changed" || copies.isError))
      return undefined;
    const restriction =
      source?.kind === "restricted" ? source.restriction : visibility;
    const preview = draftSettingsPreview({
      result: result,
      kept: keptSettings,
    });
    return activityPreviewInput({
      activitySurveyDisplays: preview.displays,
      settings: {
        title,
        description,
        participation: {
          ...participation,
          responseVisibility:
            restriction === "everyone" ? "everyone" : "facilitators",
        },
        settings: preview.settings,
      },
      project: practiceProject({
        project: result.project,
        authentication: result.project.participationMode,
      }),
      content: { ...content, format: format.data, responses: validatedSeeds },
      publicSourceResponses:
        source?.kind === "public" ? source.responses : undefined,
      preModerationEnabled:
        preview.approval ?? result.project.preModerationEnabled,
      collectionRestriction:
        restriction === "while_closed" ? "while_closed" : undefined,
      linkedSource: undefined,
      manualStatementCount: undefined,
      closed: false,
      dir,
    });
  }
</script>

<svelte:window ononline={check} onpageshow={check} />

{#if query.isError && !(query.data?.kind === "unavailable" && fallbackResolved)}
  <p role="status">{m.project_create_workspace_error()}</p>
  <Button
    class="justify-self-start"
    variant="neutral"
    onclick={() => void query.refetch()}
  >
    {m.project_create_retry()}
  </Button>
{/if}

{#if query.data?.kind === "unavailable" && wasGathering}
  <p role="status">{m.project_create_not_found()}</p>
{:else if query.data?.kind === "unavailable" || query.data?.kind === "discarded"}
  {@render fallback()}
{:else if published}
  <Button
    variant="quiet"
    class="justify-self-start"
    href={managementConversationHref(published.conversationSlugId)}
    {@attach followPublishedBookmark}>{m.settings_read_published()}</Button
  >
  {#if dirty}
    <p role="status">{m.conversation_edit_unpublished()}</p>
    <Button variant="neutral" onclick={clearDraftEdits}>
      {m.mapping_draft_use_saved()}
    </Button>
  {/if}
{:else if draft && result}
  <!-- The route is keyed by account and draft. Child query observers can
       still run after the draft is cleared but before this branch unmounts. -->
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
    title={title.trim() || m.project_workspace_activity_untitled()}
  >
    <Field
      label={m.conversation_settings_name()}
      bind:value={() => title, (value: string) => stage({ title: value })}
      readonly={pending}
      inputProps={{ maxlength: MAX_LENGTH_CONVERSATION_TITLE }}
    />
    <RichTextEditor
      label={m.conversation_settings_description()}
      value={descriptionHtml}
      onValueChange={(value: string) => stage({ descriptionHtml: value })}
      disabled={pending}
      placeholder={m.conversation_settings_add_description()}
      invalidMessage={undefined}
      countLabel=""
    />
  </ConversationSetupSummary>
  {#if result.amendmentSource}
    <h2 class="text-title-sm font-semibold">{m.gather_amend()}</h2>
    <Button
      variant="quiet"
      class="justify-self-start"
      href={managementConversationHref(
        result.amendmentSource.conversationSlugId,
      )}>{result.amendmentSource.title}</Button
    >
    <p>{m.linked_picker_all_help()}</p>
    <SettingRow
      title={m.linked_create_close_source({
        title: result.amendmentSource.title,
      })}
      icon="check"
      bind:checked={
        () => closeSourceOnPublish ?? false,
        (checked: boolean) => stage({ closeSourceOnPublish: checked })
      }
      disabled={pending}
    />
  {/if}
  {#if settings}
    <DraftSettings
      {settingsKey}
      additionalEdited={!!visibilityEdit}
      {result}
      onclose={closeSettings}
      stale={pending || query.isError || query.isFetching}
      setupDirty={!!edit || !!keptVisibility || discardOpen}
      additionalInvalid={!!visibilityEdit && !visibilityEditable}
      additionalBusy={busy}
      onstageAdditional={stageVisibility}
    >
      {#snippet additional(blocked: boolean)}
        {#if result.amendmentSource}
          <Select
            type="single"
            variant="field"
            value={visibilityEdit?.change.responseVisibility ??
              participation.responseVisibility}
            onValueChange={(value: string | undefined) => {
              if (value === "everyone" || value === "facilitators")
                changeVisibility({ responseVisibility: value });
            }}
            label={m.conversation_settings_visibility()}
            placeholder={m.conversation_settings_visibility()}
            items={[
              { value: "everyone", label: m.conversation_settings_everyone() },
              {
                value: "facilitators",
                label: m.conversation_settings_facilitators(),
              },
            ]}
            disabled={blocked ||
              pending ||
              result.amendmentSource.responseVisibility === "facilitators"}
            {dir}
          />
        {:else if linked.isError}
          <p role="status">{m.authoring_action_failed()}</p>
          <Button variant="neutral" onclick={() => void linked.refetch()}>
            {m.project_create_retry()}
          </Button>
        {:else if linked.data?.review.kind === "none"}
          <Select
            type="single"
            variant="field"
            value={visibilityEdit?.change.communityResultsVisibility ??
              visibility}
            onValueChange={(value: string | undefined) => {
              if (
                value === "everyone" ||
                value === "while_closed" ||
                value === "facilitators_only"
              )
                changeVisibility({ communityResultsVisibility: value });
            }}
            label={m.gathering_response_visibility_question()}
            placeholder={m.gathering_response_visibility_question()}
            items={[
              { value: "everyone", label: m.gathering_visibility_from_start() },
              {
                value: "while_closed",
                label: m.gathering_visibility_while_closed(),
              },
              {
                value: "facilitators_only",
                label: m.conversation_settings_facilitators(),
              },
            ]}
            disabled={blocked || pending}
            {dir}
          />
        {:else if linked.isPending}
          <Skeleton class="h-10 w-full" />
        {/if}
      {/snippet}
    </DraftSettings>
  {/if}
  {#if !plannedAmendment}
    <GatheringResponseFormatSummary fields={content.format}>
      {#if !result.amendmentSource}<GatheringResponseFormatEditor
          fields={content.format}
          onsave={stageFormat}
          oneditingchange={trackModal}
          disabled={pending}
          {dir}
        />{/if}
    </GatheringResponseFormatSummary>
  {/if}
  {#if format.success}
    <SeedContentPanel
      {content}
      {participation}
      linkedSourceId={undefined}
      preparingMappingStatements={false}
      {pending}
      status="draft"
      {dir}
      onchange={(next: AuthoringContent) => stage({ content: next })}
      oneditingchange={trackModal}
      onparticipation={(next: ParticipationSettings) =>
        next.kind === "gathering" &&
        stage({ allowNewResponses: next.allowNewResponses })}
    />
  {/if}
  {#if !validatedSeeds && content.responses.length > 0}
    <p role="status">{m.authoring_check_content()}</p>
  {/if}
  {#if conflict}
    <DraftConflictDialog
      conflicts={conflict.review.conflicts}
      onclose={closeConflict}
    />
  {/if}
  {#if attempt && !busy}
    <p role="status">{m.mapping_draft_unconfirmed()}</p>
  {:else if notice}<p role="status"
      >{notice === "saved"
        ? m.published_mapping_changes_saved()
        : notice === "conflict"
          ? m.mapping_draft_conflict()
          : m.authoring_action_failed()}</p
    >{/if}
  <LiveLinkedDraftReview
    bind:this={linkedEditor}
    value={linked.data}
    error={linked.error}
    disabled={pending || dirty}
    {projectManagementSlugId}
    targetType="gathering"
    onrefresh={async () => {
      const result = await linked.refetch();
      return result.isSuccess ? result.data : undefined;
    }}
    onsaved={() => void query.refetch()}
  />
  <div class="flex flex-wrap gap-2">
    {#if result.publicationOwners?.length}
      <DraftPublication
        method="gathering"
        {result}
        disabled={pending ||
          dirty ||
          linkedEditor?.blocksPublication() === true ||
          linked.isError ||
          !linkedDraftCanPublish(linked.data?.review) ||
          !validatedSeeds ||
          query.isFetching ||
          query.isError}
      />
    {/if}
    {#if !dirty}
      <Button variant="quiet" disabled={pending} onclick={showDiscard}>
        {m.participant_statement_draft_discard()}
      </Button>
    {/if}
    {#if attempt && !busy}
      <Button variant="neutral" loading={busy} onclick={check}>
        {m.project_create_check_again()}
      </Button>
    {/if}
  </div>
{:else if !query.isError}
  <Skeleton class="h-24 w-full rounded-xl" />
{/if}

<EditorDialog
  bind:open={discardOpen}
  dirty={false}
  busy={discardStatus === "saving" || discardStatus === "checking"}
  guardNavigation={false}
  {dir}
  headingRole="confirmation"
  title={m.participant_statement_draft_discard()}
  closeLabel={m.workspace_dialog_close()}
  footer={discardFooter}
>
  <strong dir="auto">{discardTarget?.change.conversationTitle}</strong>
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
    >
      {m.participant_statement_draft_discard()}
    </Button>
  {:else if discardStatus === "unknown" || discardStatus === "checking"}
    <Button
      variant="solid"
      loading={discardStatus === "checking"}
      onclick={() => void discard(true)}
    >
      {m.project_create_check_again()}
    </Button>
  {/if}
{/snippet}
