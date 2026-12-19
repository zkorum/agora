<script lang="ts">
  import {
    createQuery,
    type CreateQueryResult,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick, untrack } from "svelte";

  import { defaultGatheringResponseFormat } from "#lib/api/agora/draft-authoring.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableDraftReads,
    refreshDraftOverview,
  } from "#lib/api/draft-cache.js";
  import {
    confirmDraftSave,
    type DraftSaveReceipt,
    isDraftAccessDenied,
  } from "#lib/api/draft-save-recovery.js";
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
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { reviewGatheringDraft } from "$logic/agora/draft-edit-review.js";
  import { combineDraftReviews } from "$logic/agora/draft-save-review.js";
  import type { GatheringResponseFormat } from "$logic/agora/gathering-format.js";
  import {
    getProjectBodyStatus,
    projectBodyCharacterLimit,
  } from "$logic/agora/project-rich-text.js";
  import type { EditChoice } from "$logic/shared/compare-edit.js";
  import {
    formatCharacterCount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";
  import type { DraftSaveOperation } from "$state/agora/draft-save.js";
  import {
    getDraftSettingsEdits,
    reviewStagedSettings,
    stageReviewedSettings,
  } from "$state/agora/draft-settings.js";
  import {
    type GatheringDraftPatch,
    type GatheringDraftSnapshot,
    type GatheringVisibilityChange,
    type GatheringVisibilityEdit,
    getGatheringDraftEdits,
  } from "$state/agora/gathering-draft-edits.svelte.js";
  import DeletionConfirmationBody from "$ui/agora/deletion-confirmation-body.svelte";
  import GatheringResponseFormatSummary from "$ui/agora/gathering-response-format-summary.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Select from "$ui/shared/select.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import {
    createGatheringAnswerParser,
    gatheringResponseFormat,
  } from "../../../../../shared/src/gathering.js";
  import { participationIssue } from "../../../../../shared/src/participationRequirements.js";
  import { htmlToCountedText } from "../../../../../shared/src/richText.js";
  import { MAX_LENGTH_CONVERSATION_TITLE } from "../../../../../shared/src/shared.js";
  import { activityPreviewInput } from "./activity-preview-input.js";
  import { getActivityPreviewVisit } from "./activity-preview-visit.svelte.js";
  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import type { AuthoringContent } from "./conversation-authoring.js";
  import type { ParticipationSettings } from "./conversation-settings.js";
  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import DraftConflictDialog from "./draft-conflict-dialog.svelte";
  import DraftMethodGuide from "./draft-method-guide.svelte";
  import DraftSaveCheck from "./draft-save-check.svelte";
  import DraftSettings from "./draft-settings.svelte";
  import { draftSettingsPreview } from "./draft-settings-preview.js";
  import EditorDialog from "./editor-dialog.svelte";
  import GatheringResponseFormatEditor from "./gathering-response-format-editor.svelte";
  import LiveLinkedDraftReview from "./live-linked-draft-review.svelte";
  import {
    managementConversationHref,
    managementProjectSlugHref,
  } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import ManagementUnavailable from "./management-unavailable.svelte";
  import DraftPublication from "./mapping-draft-publication.svelte";
  import { practiceProject } from "./practice-project.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import SeedContentPanel from "./seed-content-panel.svelte";

  let {
    draftSlugId,
    settings,
    fallback,
    failedLookup,
  }: {
    draftSlugId: string;
    settings: boolean;
    fallback: Snippet<[CreateQueryResult | undefined]>;
    failedLookup: CreateQueryResult | undefined;
  } = $props();
  const session = getProjectManagementSession();
  const toolbar = getManagementToolbar();
  const cache = useQueryClient();
  const settingsEdits = getDraftSettingsEdits();
  const settingsKey = $derived(`gathering:${session.userId}:${draftSlugId}`);
  const keptSettings = $derived(settingsEdits.get(settingsKey));
  async function readFreshSettings() {
    const key = settingsKey;
    const project = draft?.projectSlugId;
    const { data } = await query.refetch({
      throwOnError: true,
      cancelRefetch: true,
    });
    return mounted &&
      key === settingsKey &&
      data?.kind === "draft" &&
      project === data.draft.projectSlugId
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
    details = undefined;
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
  let linkedEditor = $state.raw<{
    blocksPublication(): boolean;
    selectGatheringMode(mode: "new" | "amend"): void;
  }>();
  function linkedOptions(snapshot: typeof draft) {
    return linkedReviewOptions({
      projectSlugId: snapshot?.projectSlugId,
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
  const unresolvedAmendment = $derived(
    linked.data?.review.kind === "planned" ||
      linked.data?.review.kind === "source_unavailable",
  );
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
  const detailsFormId = $props.id();
  let details = $state<{
    opener: HTMLElement;
    focusDescription: boolean;
    initialTitle: string;
    initialDescription: string;
    title: string;
    descriptionHtml: string;
  }>();
  const detailsChanged = $derived(
    !!details &&
      (details.title !== details.initialTitle ||
        details.descriptionHtml !== details.initialDescription),
  );
  const bodyStatus = $derived(
    getProjectBodyStatus(details?.descriptionHtml ?? ""),
  );
  const detailsValid = $derived(
    !!details?.title.trim() &&
      details.title.length <= MAX_LENGTH_CONVERSATION_TITLE &&
      !bodyStatus.failure,
  );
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
      result?.amendmentSource || unresolvedAmendment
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
  const missingFormat = $derived(
    !unresolvedAmendment &&
      !draft?.change.responseFormat.length &&
      !edit?.patch.content,
  );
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
  const missingResponses = $derived(
    !unresolvedAmendment &&
      participationIssue({
        method: "gathering",
        count:
          (validatedSeeds?.length ?? 0) +
          (result?.amendmentSource?.eligibleResponseCount ?? 0),
        allowSubmissions: participation.allowNewResponses,
      }) !== undefined,
  );
  let operation = $state<DraftSaveOperation>();
  const busy = $derived(operation !== undefined);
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
    visibility === "everyone" && previewReview && !unresolvedAmendment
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
        !details &&
        !previewConflict &&
        !!previewReview &&
        !pending &&
        !!validatedSeeds,
      isDirty: () => dirty,
      draftSave: {
        save: () => void save(),
        disabled: () => saveDisabled,
        operation: () => operation,
      },
      discard: () => {
        if (!busy) clearDraftEdits();
      },
      getInput: getPreview,
      getPreparation: () => {
        if (!sourceId) return undefined;
        if (showReadRetry(copies) || copies.data?.kind === "changed")
          return {
            kind: "unavailable",
            message: showReadRetry(copies)
              ? m.authoring_action_failed()
              : m.mapping_draft_conflict(),
            recovery: {
              loading: linked.isFetching || copies.isFetching,
              retry: () => {
                void linked.refetch();
                void copies.refetch();
              },
            },
          };
        if (!copies.data) return { kind: "loading" };
      },
    }),
  );
  const savingDraft = $derived(busy || !!attempt || !!conflict);
  const pending = $derived(
    savingDraft || linkedEditor?.blocksPublication() === true,
  );
  const sourceDisabled = $derived(
    savingDraft || dirty || settings || query.isError || !!modalBase,
  );
  let discardTarget = $state.raw<NonNullable<typeof draft>>();
  let discardOpen = $state(false);
  let discardStatus = $state<
    "review" | "saving" | "checking" | "unknown" | "failed"
  >("review");
  const discardBusy = $derived(
    discardStatus === "saving" || discardStatus === "checking",
  );
  let mounted = true;
  const lifetime = new AbortController();
  onDestroy(() => {
    mounted = false;
    lifetime.abort();
  });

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
    return () => {
      if (store !== getScope().visibility || !result) return;
      if (previous) store.set(draftSlugId, previous);
      else store.delete(draftSlugId);
      visibilityEdit = change;
    };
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
        projectSlugId: target.projectSlugId,
      });
      discardOpen = false;
      await goto(managementProjectSlugHref(target.projectSlugId), {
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
    const original = edit?.original ?? modalBase?.original ?? result;
    const patch = { ...edit?.patch, ...change };
    const mine = gatheringProposal(patch);
    const edits = getScope().edits;
    if (
      mine &&
      reviewGatheringDraft({ original, current: original, mine }).kind ===
        "satisfied"
    )
      edits.delete(draftSlugId);
    else edits.set(draftSlugId, { original, patch });
    notice = undefined;
    return true;
  }

  function startDetails({
    event,
    focusDescription,
  }: {
    event: MouseEvent;
    focusDescription: boolean;
  }) {
    if (
      !result ||
      pending ||
      settings ||
      !(event.currentTarget instanceof HTMLElement)
    )
      return;
    trackModal(true);
    details = {
      opener: event.currentTarget,
      focusDescription,
      initialTitle: title,
      initialDescription: descriptionHtml,
      title,
      descriptionHtml,
    };
  }

  async function closeDetails() {
    const opener = details?.opener;
    details = undefined;
    trackModal(false);
    await tick();
    if (mounted && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  function keepDetails(event: SubmitEvent) {
    event.preventDefault();
    if (!details || pending || !detailsChanged || !detailsValid) return;
    const patch: GatheringDraftPatch = {};
    if (details.title !== details.initialTitle)
      patch.title = details.title.trim();
    if (details.descriptionHtml !== details.initialDescription)
      patch.descriptionHtml = bodyStatus.html;
    if (stage(patch)) void closeDetails();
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
      !result ||
      query.isFetching ||
      (!!keptVisibility && !visibilityEditable) ||
      (!!edit &&
        (!title.trim() ||
          (!format.success && !unresolvedAmendment) ||
          (!!edit.patch.content && !validatedSeeds))),
  );
  function gatheringProposal({
    title,
    descriptionHtml,
    content,
    ...choices
  }: GatheringDraftPatch): GatheringDraftChange | undefined {
    const format = content && gatheringResponseFormat.safeParse(content.format);
    if (format && !format.success) return;
    return {
      ...choices,
      ...(title === undefined ? {} : { conversationTitle: title.trim() }),
      ...(descriptionHtml === undefined
        ? {}
        : { conversationBody: descriptionHtml }),
      ...(content && format
        ? {
            responseSetup: {
              responseFormat: format.data,
              seedGatheringResponses: content.responses.map(
                ({ answers }) => answers,
              ),
            },
          }
        : {}),
    };
  }
  const proposal = $derived(edit && gatheringProposal(edit.patch));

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
    const { projectSlugId } = draft;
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
    // Keep the submitted values visible until the saved revision (or a later
    // one) replaces them. A failed refresh only needs another Setup read.
    async function refreshConfirmed(receipt: DraftSaveReceipt) {
      const latest = await readFreshSettings();
      if (
        !active() ||
        owner.attempts.get(draftSlugId)?.receipt !== receipt ||
        (query.data?.kind !== "published" &&
          (!latest || latest.draft.revision <= receipt.expectedRevision))
      )
        return;
      clearDraftEdits();
      notice = "saved";
    }
    operation = checkOnly ? "checking" : "saving";
    notice = undefined;
    try {
      if (attempt?.kind === "refreshing") {
        await refreshConfirmed(attempt.receipt);
        return;
      }
      let receipt = attempt?.receipt;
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
          draftSlugId,
          saveId: crypto.randomUUID(),
          expectedRevision: decision.expectedRevision,
        };
        owner.attempts.set(draftSlugId, { kind: "unconfirmed", receipt });
      }
      if (!receipt) return;
      const ownsReceipt = () =>
        active() && owner.attempts.get(draftSlugId)?.receipt === receipt;
      const body = submitted && { ...receipt, ...submitted };
      try {
        const confirmed = await confirmDraftSave({
          client,
          ...receipt,
          signal: lifetime.signal,
          onReadError(error) {
            if (ownsReceipt()) session.reportSessionError(error);
          },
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
        if (!ownsReceipt()) return;
        session.reportSessionError(error);
        if (isDraftAccessDenied(error)) {
          clearUnavailableDraft();
          clearUnavailableDraftReads({
            cache,
            filters: { queryKey: [gatheringDraftKey, userId, draftSlugId] },
          });
          void query.refetch();
          return;
        }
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
      owner.attempts.set(draftSlugId, { kind: "refreshing", receipt });
      refreshDraftOverview({ cache, userId, projectSlugId });
      await refreshConfirmed(receipt);
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      if (!attempt && !notice) notice = "failed";
    } finally {
      operation = undefined;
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
        participation,
        settings: preview.settings,
      },
      project: practiceProject({
        project: result.project,
        authentication: result.project.participationMode,
      }),
      content: { ...content, format: format.data, responses: validatedSeeds },
      draftCollection:
        restriction === "everyone"
          ? {
              visibility: "everyone",
              responses: source?.kind === "public" ? source.responses : [],
            }
          : { visibility: restriction },
      preModerationEnabled:
        preview.approval ?? result.project.preModerationEnabled,
      linkedSource: undefined,
      manualStatementCount: undefined,
      closed: false,
      dir,
    });
  }
</script>

<svelte:window ononline={check} onpageshow={check} />

{#if query.data?.kind === "unavailable" && wasGathering}
  {#if query.isError}
    <ActivityReadFeedback {query} />
  {:else}
    <ManagementUnavailable />
  {/if}
{:else if query.data?.kind === "unavailable" || query.data?.kind === "discarded"}
  {@render fallback(query.isError ? query : failedLookup)}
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
  {@const projectSlugId = untrack(() => draft.projectSlugId)}
  {#if !settings && !attempt}
    <ActivityReadFeedback {query} />
  {/if}
  <div
    class="min-w-0"
    {@attach toolbar.register({ projectSlugId: () => projectSlugId })}
  >
    <ConversationSetupSummary
      {projectSlugId}
      anchorId={draftSlugId}
      kind="gathering"
      status="draft"
      disabled={pending || settings}
      title={title.trim() || m.project_workspace_activity_untitled()}
      description={descriptionHtml}
      oneditname={(event: MouseEvent) => {
        startDetails({ event, focusDescription: false });
      }}
      oneditdescription={(event: MouseEvent) => {
        startDetails({ event, focusDescription: true });
      }}
    />
  </div>
  {#if details}
    <EditorDialog
      bind:open={
        () => true,
        (next) => {
          if (!next) void closeDetails();
        }
      }
      dirty={detailsChanged}
      busy={pending}
      title={details.focusDescription
        ? m.conversation_settings_edit_description()
        : m.conversation_settings_edit_name()}
      {dir}
      closeLabel={m.workspace_dialog_close()}
      variant="composer"
    >
      <form id={detailsFormId} class="grid gap-3" onsubmit={keepDetails}>
        <Field
          label={m.conversation_settings_name()}
          bind:value={details.title}
          readonly={pending}
          inputProps={{
            maxlength: MAX_LENGTH_CONVERSATION_TITLE,
            required: true,
            dir: "auto",
          }}
          error={!details.title.trim()
            ? m.conversation_settings_name_required()
            : undefined}
        />
        <RichTextEditor
          label={m.conversation_settings_description()}
          value={details.descriptionHtml}
          onValueChange={(value: string) => {
            if (details) details.descriptionHtml = value;
          }}
          onready={(field: HTMLElement) => {
            if (details?.focusDescription) field.focus();
          }}
          disabled={pending}
          placeholder={m.conversation_settings_add_description()}
          invalidMessage={bodyStatus.failure === "html_too_long"
            ? m.project_body_html_too_long()
            : bodyStatus.failure
              ? m.conversation_settings_description_too_long({
                  limit: formatExactAmount(projectBodyCharacterLimit),
                })
              : undefined}
          countLabel={formatCharacterCount({
            count: bodyStatus.characterCount,
            limit: projectBodyCharacterLimit,
          })}
        />
      </form>
      {#snippet footer(requestCancel: () => void)}
        <Button variant="neutral" onclick={requestCancel}
          >{m.project_create_cancel()}</Button
        >
        <Button
          type="submit"
          form={detailsFormId}
          variant="solid"
          disabled={pending || !detailsChanged || !detailsValid}
          >{m.authoring_done()}</Button
        >
      {/snippet}
    </EditorDialog>
  {/if}
  <DraftMethodGuide
    kind="gathering"
    selected={result.amendmentSource || unresolvedAmendment
      ? "amend"
      : previewReview?.kind === "none"
        ? "new"
        : undefined}
    disabled={sourceDisabled ||
      pending ||
      linked.isError ||
      linked.data?.revision !== draft.revision}
    onselect={(mode: "new" | "amend") => {
      linkedEditor?.selectGatheringMode(mode);
    }}
    {dir}
  />
  {#snippet amendmentControls()}
    {#if result.amendmentSource}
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
  {/snippet}
  <LiveLinkedDraftReview
    bind:this={linkedEditor}
    query={linked}
    disabled={sourceDisabled}
    {projectSlugId}
    targetType="gathering"
    gathering={{
      hasSeeds: draft.change.seedGatheringResponses.length > 0,
      controls: amendmentControls,
    }}
    onsaved={() => void query.refetch()}
  />
  {#if settings}
    <DraftSettings
      {settingsKey}
      additionalEdited={!!visibilityEdit}
      {result}
      {query}
      {pending}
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
        {:else if showReadRetry(linked)}
          <ReadRetry
            message={m.authoring_action_failed()}
            loading={linked.isFetching}
            retry={() => void linked.refetch()}
          />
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
  {#if !unresolvedAmendment}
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
  {#if format.success && !unresolvedAmendment}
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
  {#if missingFormat || (!validatedSeeds && content.responses.length > 0)}
    <p role="status">{m.authoring_check_content()}</p>
  {:else if missingResponses}
    <p role="status">{m.authoring_gathering_min()}</p>
  {/if}
  {#if conflict}
    <DraftConflictDialog
      conflicts={conflict.review.conflicts}
      onclose={closeConflict}
    />
  {/if}
  {#if attempt}
    <DraftSaveCheck status={attempt.kind} {operation} {check} />
  {:else if notice}<p role="status"
      >{notice === "saved"
        ? m.published_mapping_changes_saved()
        : notice === "conflict"
          ? m.mapping_draft_conflict()
          : m.authoring_action_failed()}</p
    >{/if}
  <div class="flex flex-wrap gap-2">
    {#if result.publicationOwners?.length}
      <DraftPublication
        method="gathering"
        {result}
        disabled={pending ||
          dirty ||
          missingFormat ||
          missingResponses ||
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
  </div>
{:else}
  <ActivityReadFeedback {query} pending />
{/if}

<EditorDialog
  bind:open={discardOpen}
  dirty={false}
  busy={discardBusy}
  guardNavigation={false}
  {dir}
  headingRole="confirmation"
  title={m.participant_statement_draft_discard()}
  closeLabel={m.workspace_dialog_close()}
  footer={discardFooter}
>
  <DeletionConfirmationBody
    targetTitle={discardTarget?.change.conversationTitle}
    description={m.conversation_delete_draft()}
  />
  {#if discardStatus === "failed" || discardStatus === "unknown"}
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
  {#if discardStatus !== "failed"}
    {@const checkOnly =
      discardStatus === "unknown" || discardStatus === "checking"}
    <Button
      variant={checkOnly ? "neutral" : "danger"}
      size="control"
      loading={discardBusy}
      onclick={() => void discard(checkOnly)}
    >
      {checkOnly
        ? m.project_create_check_again()
        : m.participant_statement_draft_discard()}
    </Button>
  {/if}
{/snippet}
