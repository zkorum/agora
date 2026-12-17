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
  import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";
  import { readUncachedOutcome } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import type { Locale } from "#lib/paraglide/runtime.js";
  import { getStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import ParticipantStatementComposer from "./participant-statement-composer.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type {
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
  let opening = $state(false);
  let gateOpen = $state(false);
  let registeringGuest = $state(false);
  const isCurrent = () => !lifetime.signal.aborted && writer === viewerId;
  const canPublish = () => isCurrent() && !closed && enabled;
  const currentViewer = () => viewerId;
  const ownEditor = $derived(
    writer === viewerId || gateOpen || registeringGuest,
  );

  function focusFallback() {
    return document.querySelector<HTMLElement>("[data-statement-return]");
  }

  export function isOpen() {
    return opening || !!composer?.isOpen();
  }
  export async function begin(opener: HTMLElement, opinion?: MappingOpinion) {
    if (closed || !enabled || !entry || isOpen()) return;
    opening = true;
    try {
      if (!opinion) {
        const result = await entry.requestParticipation({
          action: "contribute",
          opener,
          focusFallback,
        });
        // Onboarding may resume writing, never the submission itself.
        if (
          result.kind === "interrupted" ||
          (result.kind === "returned" && !result.completed) ||
          result.viewerId !== viewerId
        )
          return;
      }
      trigger = opener;
      editing = opinion;
      notice = undefined;
      writer = viewerId;
      await tick();
      if (canPublish()) composer?.begin();
    } finally {
      opening = false;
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
    try {
      await identifyGuest();
      if (!writer || writer !== viewerId) return false;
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
        return data.statementConfirmed && published(receipt.newSourceVersion);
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
      return data.published && published(data.opinionSlugId);
    } catch (error) {
      session.reportSessionError(error);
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
      if (result.kind === "returned" && result.viewerId === viewerId)
        writer = result.viewerId;
      if (requiresReview !== approvalRequired) {
        notice = m.submission_changed();
        return;
      }
      if (
        result.kind !== "ready" ||
        result.viewerId !== viewerId ||
        !canPublish()
      )
        return;
    } finally {
      gateOpen = false;
    }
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
        await identifyAfterSave();
        if (!isCurrent()) return false;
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
        if (!data.success) {
          refresh();
          notice = m.participant_statement_failed();
          return false;
        }
        await identifyAfterSave();
        return published(data.itemSlugId);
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
      if (!data.success) {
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
      return published(data.opinionSlugId);
    } catch (error) {
      if (!isCurrent()) return false;
      session.reportSessionError(error);
      if (!isUncertainWrite(error)) {
        refresh();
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

{#if ownEditor}
  <ParticipantStatementComposer
    bind:this={composer}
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
    {notice}
    {approvalRequired}
    canSubmit={enabled && !!entry && !!session.client}
    onsubmit={submit}
  />
{/if}
