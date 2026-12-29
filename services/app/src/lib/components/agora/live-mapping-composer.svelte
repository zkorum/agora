<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { refreshActiveSession } from "#lib/api/active-session.js";
  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import { apiLanguageHeaders } from "#lib/api/create-api-client.js";
  import {
    postApiV1ConversationParticipantComparisonsRead,
    postApiV1ConversationParticipantMappingOpinionOutcome,
    postApiV1ConversationParticipantMappingOpinionPublish,
    postApiV1ConversationSubmissionRead,
    postApiV1ConversationSubmissionSave,
    postApiV1PrioritizationComparisonsStatementsCreate,
  } from "#lib/api/generated/sdk.gen.js";
  import type { MappingOpinion } from "#lib/api/mapping-vote.js";
  import {
    forgetParticipationStatus,
    type ParticipationEntry,
  } from "#lib/api/participation-onboarding.js";
  import { readUncachedOutcome } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { readStatementDraft } from "$state/agora/participant-statement-draft.js";
  import { getStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import { participantRestrictionNotice } from "./participant-moderation.js";
  import ParticipantStatementComposer from "./participant-statement-composer.svelte";
  import { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type {
    ParticipantStatementControls,
    StatementAdmission,
    StatementComposerHandle,
  } from "./view-types.js";

  let {
    method = "polis",
    conversationSlugId,
    viewerId,
    locale,
    entry,
    closed,
    enabled,
    onpublished,
    approvalRequired,
    refresh,
  }: {
    method?: "polis" | "comparisons";
    conversationSlugId: string;
    viewerId: string | undefined;
    locale: Locale;
    entry: ParticipationEntry | undefined;
    closed: boolean;
    enabled: boolean;
    onpublished: (publication: {
      slug: string;
      previousSourceVersion: string | undefined;
    }) => void;
    approvalRequired: boolean;
    refresh: () => void;
  } = $props();

  const session = getProjectManagementSession();
  const access = getParticipationAccess();
  const drafts = getStatementDraftSession();
  const cache = useQueryClient();
  const lifetime = new AbortController();
  onDestroy(() => {
    lifetime.abort();
  });
  let composer = $state.raw<StatementComposerHandle>();
  let trigger: HTMLElement | undefined;
  let editing = $state.raw<MappingOpinion>();
  let writer = $state<string>();
  let notice = $state<string>();
  let opening = $state<"pending" | "checking">();
  let gateOpen = $state(false);
  let registeringGuest = $state(false);
  const isCurrent = () => !lifetime.signal.aborted && writer === viewerId;
  const canSubmit = $derived(
    enabled && access.canContribute && !!entry && !!session.client,
  );
  const canPublish = () => isCurrent() && !closed && canSubmit;
  const currentViewer = () => viewerId;
  const ownEditor = $derived(
    writer === viewerId || gateOpen || registeringGuest,
  );

  function savedDraftExists() {
    const owner = drafts.identity;
    if (
      session.identityStatus !== "ready" ||
      typeof owner !== "object" ||
      (owner.kind === "user" ? owner.userId : undefined) !== viewerId
    )
      return false;
    try {
      return !!readStatementDraft({
        owner,
        conversationId: conversationSlugId,
      });
    } catch {
      // Storage is optional. The editor reports a failed restore on open.
      return false;
    }
  }

  let hasDraft = $derived(savedDraftExists());
  function refreshDraft() {
    hasDraft = savedDraftExists();
  }
  onDestroy(
    drafts.onMerge((draft) => {
      if (draft.conversationId === conversationSlugId) refreshDraft();
      if (gateOpen && writer === draft.guestUserId)
        composer?.acceptMergedDraft(draft);
    }),
  );

  export function addControl(): ParticipantStatementControls["add"] {
    if (!hasDraft && (!enabled || (closed && method === "comparisons")))
      return undefined;
    return {
      disabled: !hasDraft && (closed || !canSubmit),
      busy: opening === "checking",
      open: (opener) => void begin(opener),
    };
  }

  function focusFallback() {
    if (hasDraft) {
      const statementTrigger = document.querySelector<HTMLElement>(
        "[data-statement-trigger]:enabled",
      );
      if (statementTrigger) return statementTrigger;
    }
    return document.querySelector<HTMLElement>("[data-statement-return]");
  }

  export function isOpen() {
    return opening !== undefined || !!composer?.isOpen();
  }
  export async function begin(opener: HTMLElement, opinion?: MappingOpinion) {
    if (isOpen()) return;
    const resume = !opinion && hasDraft;
    if (!resume && (closed || !canSubmit)) return;
    opening = "pending";
    try {
      if (!opinion && !resume && entry) {
        const result = await entry.requestParticipation({
          action: "contribute",
          allowRecentStatus: true,
          oncheckingchange: (checking) => {
            opening = checking ? "checking" : "pending";
          },
          opener,
          focusFallback,
        });
        if (result.kind !== "ready" || result.viewerId !== viewerId) return;
      }
      trigger = opener;
      editing = opinion;
      notice = undefined;
      writer = viewerId;
      await tick();
      if (!isCurrent()) return;
      if (resume) {
        // Another tab may have discarded the draft since the button appeared.
        refreshDraft();
        if (!hasDraft) return;
      } else if (!canPublish()) return;
      composer?.begin();
    } finally {
      opening = undefined;
    }
  }

  async function identifyGuest() {
    const client = session.client;
    if (!client || viewerId !== undefined || writer !== undefined) return;
    registeringGuest = true;
    try {
      const current = await refreshActiveSession({
        client,
        queryClient: cache,
      });
      await tick();
      if (current.kind === "guest" && current.userId === currentViewer())
        writer = current.userId;
    } finally {
      registeringGuest = false;
    }
  }

  function published(slug: string) {
    if (!isCurrent()) return false;
    showSuccessToast({
      id: `statement-${slug}`,
      message: editing
        ? m.participant_statement_updated()
        : m.participant_statement_published(),
    });
    onpublished({
      slug,
      previousSourceVersion: editing?.displayContent.sourceVersion,
    });
    return true;
  }

  async function identifyAfterSave() {
    // A session refresh failure cannot undo an acknowledged submission.
    try {
      await identifyGuest();
    } catch (error) {
      session.reportSessionError(error);
    }
  }

  type Receipt =
    | { kind: "submission"; submissionSlugId: string }
    | { kind: "publication"; newSourceVersion: string };

  async function check(receipt: Receipt) {
    const client = session.client;
    if (!client || !isCurrent()) return false;
    const active = composer;
    try {
      await identifyGuest();
      if (!writer || active !== composer || !isCurrent()) return false;
      if (receipt.kind === "submission") {
        const { data } = await readUncachedOutcome({
          signal: lifetime.signal,
          read: () =>
            postApiV1ConversationSubmissionRead({
              client,
              throwOnError: true,
              signal: lifetime.signal,
              body: {
                conversationSlugId,
                audience: "author",
                submissionSlugId: receipt.submissionSlugId,
              },
            }),
        });
        if (
          active !== composer ||
          !isCurrent() ||
          !data.submissions.some(
            (row) => row.submissionSlugId === receipt.submissionSlugId,
          )
        )
          return false;
        submitted(receipt.submissionSlugId);
        return true;
      }
      if (method === "comparisons") {
        const { data } = await readUncachedOutcome({
          signal: lifetime.signal,
          read: () =>
            postApiV1ConversationParticipantComparisonsRead({
              client,
              body: {
                conversationSlugId,
                statementSourceVersion: receipt.newSourceVersion,
              },
              signal: lifetime.signal,
              cache: "no-store",
              throwOnError: true,
            }),
        });
        return (
          active === composer &&
          data.statementConfirmed &&
          published(receipt.newSourceVersion)
        );
      }
      const { data } = await readUncachedOutcome({
        signal: lifetime.signal,
        read: () =>
          postApiV1ConversationParticipantMappingOpinionOutcome({
            client,
            body: {
              conversationSlugId,
              newSourceVersion: receipt.newSourceVersion,
            },
            throwOnError: true,
            signal: lifetime.signal,
            cache: "no-store",
          }),
      });
      return (
        active === composer && data.published && published(data.opinionSlugId)
      );
    } catch (error) {
      if (active === composer && isCurrent()) session.reportSessionError(error);
      return false;
    }
  }

  async function submit(
    content: { html: string },
    admission: StatementAdmission,
  ) {
    const client = session.client;
    if (!client || !entry || !canPublish()) return;
    // Admission can outlive a settings update. A click on Send for review
    // must never become permission to publish immediately.
    const requiresReview = approvalRequired;
    notice = undefined;
    gateOpen = true;
    try {
      const result = await entry.requestParticipation({
        action: "contribute",
        ...admission,
      });
      if (result.kind === "interrupted" || result.viewerId !== viewerId) return;
      // Keep this editor mounted for both a completed and a cancelled handoff.
      writer = result.viewerId;
      if (result.kind !== "ready" || !canPublish()) return;
      if (requiresReview !== approvalRequired) {
        notice = m.submission_changed();
        return;
      }
    } finally {
      gateOpen = false;
    }
    admission.onadmitted();
    const active = composer;
    const current = () => active === composer && isCurrent();
    const receipt: Receipt = requiresReview
      ? { kind: "submission", submissionSlugId: generateRandomSlugId(16) }
      : { kind: "publication", newSourceVersion: crypto.randomUUID() };
    try {
      if (receipt.kind === "submission") {
        await postApiV1ConversationSubmissionSave({
          client,
          throwOnError: true,
          signal: lifetime.signal,
          headers: apiLanguageHeaders(locale),
          body: {
            conversationSlugId,
            submissionSlugId: receipt.submissionSlugId,
            expectedRevision: 0,
            body:
              method === "comparisons"
                ? { kind: "prioritizationItem", content: content.html }
                : {
                    kind: "opinion",
                    content: content.html,
                    sourceVersion: editing?.displayContent.sourceVersion,
                  },
          },
        });
        if (!current()) return;
        await identifyAfterSave();
        if (!current()) return;
        submitted(receipt.submissionSlugId);
        return true;
      }
      if (method === "comparisons") {
        const { data } =
          await postApiV1PrioritizationComparisonsStatementsCreate({
            client,
            headers: apiLanguageHeaders(locale),
            throwOnError: true,
            signal: lifetime.signal,
            body: {
              conversationSlugId,
              newSourceVersion: receipt.newSourceVersion,
              statementBody: content.html,
            },
          });
        if (!current()) return;
        if (!data.success) {
          forgetParticipationStatus({ cache, conversationSlugId });
          refresh();
          notice = m.participant_statement_failed();
          return false;
        }
        await identifyAfterSave();
        return current() && published(data.itemSlugId);
      }
      const { data } =
        await postApiV1ConversationParticipantMappingOpinionPublish({
          client,
          headers: apiLanguageHeaders(locale),
          throwOnError: true,
          signal: lifetime.signal,
          body: {
            conversationSlugId,
            newSourceVersion: receipt.newSourceVersion,
            opinionBody: content.html,
            target: editing
              ? {
                  kind: "edit",
                  opinionSlugId: editing.opinionSlugId,
                  sourceVersion: editing.displayContent.sourceVersion,
                }
              : { kind: "create" },
          },
        });
      if (!current()) return;
      if (!data.success) {
        forgetParticipationStatus({ cache, conversationSlugId });
        refresh();
        notice =
          data.reason === "conversation_closed"
            ? m.moderation_submissions_closed()
            : data.reason === "changed"
              ? m.published_comparison_stale_edit()
              : editing
                ? m.participant_statement_unavailable()
                : m.participant_statement_failed();
        return false;
      }
      await identifyAfterSave();
      return current() && published(data.opinionSlugId);
    } catch (error) {
      if (!current()) return;
      session.reportSessionError(error);
      if (!isUncertainWrite(error)) {
        forgetParticipationStatus({ cache, conversationSlugId });
        if (access.reportRestriction(error)) return;
        notice = participantRestrictionNotice(error);
        if (!notice) refresh();
        return false;
      }
      if (await check(receipt)) return true;
      return { check: () => check(receipt) };
    }
  }
  function submitted(id: string) {
    showSuccessToast({ id, message: m.submission_sent() });
    void cache.invalidateQueries({
      queryKey: ["contribution-submissions", viewerId, conversationSlugId],
    });
  }
</script>

<svelte:window onstorage={refreshDraft} />

{#if ownEditor}
  <ParticipantStatementComposer
    bind:this={composer}
    ondraftchange={refreshDraft}
    {method}
    original={editing?.opinion}
    draftScope={typeof drafts.identity === "object"
      ? {
          conversationId: editing
            ? `${conversationSlugId}:${editing.opinionSlugId}:${editing.displayContent.sourceVersion}`
            : conversationSlugId,
          owner: drafts.identity,
        }
      : drafts.identity === "cleanup-failed"
        ? "cleanup-failed"
        : "unavailable"}
    focusTarget={() =>
      trigger?.isConnected && !trigger.matches(":disabled")
        ? trigger
        : (focusFallback() ?? undefined)}
    {closed}
    notice={access.notice ?? notice}
    {approvalRequired}
    {canSubmit}
    onsubmit={submit}
  />
{/if}
