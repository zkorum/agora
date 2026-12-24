<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    postApiV1ConversationSubmissionChange,
    postApiV1ConversationSubmissionRead,
    postApiV1ConversationSubmissionSave,
  } from "#lib/api/generated/sdk.gen.js";
  import type {
    PostApiV1ConversationSubmissionReadResponse,
    PostApiV1ConversationSubmissionSaveData,
  } from "#lib/api/generated/types.gen.js";
  import type { ParticipationEntry } from "#lib/api/participation-onboarding.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getStatementDraftSession } from "$state/agora/statement-draft-session.svelte.js";
  import ParticipantOpinionMenu from "$ui/agora/participant-opinion-menu.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import HighlightedText from "$ui/shared/highlighted-text.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { normalizeUserRichTextHtml } from "../../../../../shared/src/richTextHtml.js";
  import HighlightedRichText from "./highlighted-rich-text.svelte";
  import ParticipantStatementComposer from "./participant-statement-composer.svelte";
  import type { getParticipationAccess } from "./participation-access.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import type {
    StatementAdmission,
    StatementComposerHandle,
  } from "./view-types.js";

  type Receipt =
    PostApiV1ConversationSubmissionReadResponse["submissions"][number];
  type Body = Exclude<
    PostApiV1ConversationSubmissionSaveData["body"]["body"],
    { kind: "gatheringResponse" }
  >;
  let {
    conversationSlugId,
    viewerId,
    facilitator = false,
    receipts,
    search = "",
    refresh,
    allowStatements = false,
    access,
    entry,
    fields = [],
    closed = false,
  }: {
    facilitator?: boolean;
    receipts: readonly Receipt[];
    refresh: () => Promise<void>;
    search?: string;
    conversationSlugId: string;
    viewerId: string | undefined;
    allowStatements?: boolean;
    access?: ReturnType<typeof getParticipationAccess>;
    entry?: ParticipationEntry;
    fields?: readonly {
      fieldId: string;
      label: string;
    }[];
    closed?: boolean;
  } = $props();
  const session = getProjectManagementSession();
  const drafts = getStatementDraftSession();
  let composer = $state.raw<StatementComposerHandle>();
  let trigger: HTMLElement | undefined;
  let withdrawal = $state.raw<{
    row: Receipt;
    owner: string | undefined;
    opener: HTMLElement;
  }>();
  const cache = useQueryClient();
  const lifetime = new AbortController();
  const disposed = () => lifetime.signal.aborted;
  onDestroy(() => {
    lifetime.abort();
  });
  interface Attempt {
    submissionSlugId: string;
    revision: number;
    body: Body;
  }
  function createEditor(owner: string | undefined) {
    const state = $state<{
      editing?: Receipt;
      uncertain?: Attempt;
      checkDecision?: () => Promise<void>;
      failed: boolean;
      busy: boolean;
    }>({ busy: false, failed: false });
    return { owner, state };
  }
  const editor = $derived(createEditor(viewerId));
  let rejecting = $state.raw<{
    row: Receipt;
    owner: string | undefined;
    slug: string;
  }>();
  let reason = $state("");
  const form = $derived(editor.state);
  const editing = $derived(form.editing);
  function canRevise() {
    return (
      allowStatements &&
      editing !== undefined &&
      receipts.some(
        (row) =>
          row.submissionSlugId === editing.submissionSlugId &&
          row.revision === editing.revision &&
          row.status === "pending",
      )
    );
  }
  function canSend() {
    return !closed && access?.canContribute && canRevise();
  }
  const uncertain = $derived(form.uncertain);
  const busy = $derived(form.busy);
  const failed = $derived(form.failed);
  function confirmsSave(row: Receipt) {
    if (
      row.submissionSlugId !== uncertain?.submissionSlugId ||
      row.revision !== uncertain.revision
    )
      return false;
    const sent = uncertain.body;
    const saved = row.body;
    return (
      saved.kind === sent.kind &&
      normalizeUserRichTextHtml(saved.content) ===
        normalizeUserRichTextHtml(sent.content)
    );
  }
  async function openEditor(row: Receipt, opener: HTMLElement) {
    if (!allowStatements || !access?.canContribute || closed) return;
    trigger = opener;
    edit(row);
    await tick();
    if (canSend()) composer?.begin();
  }
  function edit(row?: Receipt) {
    form.editing = row;
  }
  async function retryCheck() {
    if (form.checkDecision) {
      await form.checkDecision();
      return;
    }
    const active = editor;
    active.state.busy = true;
    try {
      await check();
    } finally {
      active.state.busy = false;
    }
  }
  async function check() {
    if (lifetime.signal.aborted) return;
    const active = editor;
    const client = session.client;
    if (!client || !viewerId) return;
    if (uncertain) {
      // The submitted revision may be outside the loaded pages.
      const { submissionSlugId } = uncertain;
      const slug = conversationSlugId;
      const confirmed = await confirmWrite({
        signal: lifetime.signal,
        read: async () => {
          const { data } = await postApiV1ConversationSubmissionRead({
            client,
            body: {
              conversationSlugId: slug,
              audience: "author",
              submissionSlugId,
            },
            signal: lifetime.signal,
            throwOnError: true,
          });
          return active === editor && data.submissions.some(confirmsSave);
        },
        onReadError: (error) => {
          if (active === editor) session.reportSessionError(error);
        },
      });
      if (disposed() || active !== editor || !confirmed) return;
      edit();
      form.failed = false;
      form.uncertain = undefined;
    }
    await refresh();
    if (active === editor) form.failed = false;
  }
  async function submit(
    content: { html: string },
    admission: StatementAdmission,
  ) {
    const client = session.client;
    if (
      !client ||
      !entry ||
      !editing ||
      editing.body.kind === "gatheringResponse" ||
      !canSend() ||
      busy ||
      uncertain ||
      form.checkDecision
    )
      return;
    const active = editor;
    active.state.busy = true;
    active.state.failed = false;
    try {
      const gate = await entry.requestParticipation({
        action: "contribute",
        ...admission,
      });
      if (disposed()) return;
      if (
        active !== editor ||
        !canSend() ||
        gate.kind !== "ready" ||
        gate.viewerId !== viewerId
      )
        return;
      admission.onadmitted();
      const { submissionSlugId, revision: expectedRevision } = editing;
      const body: Body = { kind: editing.body.kind, content: content.html };
      form.uncertain = {
        submissionSlugId,
        revision: expectedRevision + 1,
        body,
      };
      await postApiV1ConversationSubmissionSave({
        client,
        throwOnError: true,
        body: { conversationSlugId, submissionSlugId, expectedRevision, body },
      });
      await tick();
      if (disposed() || active !== editor) return;
      edit();
      form.uncertain = undefined;
      await refresh();
    } catch (error) {
      if (disposed() || active !== editor) return;
      session.reportSessionError(error);
      if (access?.reportRestriction(error)) {
        form.uncertain = undefined;
        return;
      }
      form.failed = true;
      if (isUncertainWrite(error)) await check();
      else {
        form.uncertain = undefined;
        if (viewerId) await refresh();
      }
    } finally {
      active.state.busy = false;
    }
    if (disposed() || active !== editor) return;
    if (active.state.uncertain)
      return {
        check: async () => {
          if (active !== editor) return false;
          await check();
          return active === editor && !form.editing;
        },
      };
    return !form.editing;
  }
  async function change(
    row: Receipt,
    action: "approve" | "reject" | "withdraw",
    explanation?: string,
  ) {
    const client = session.client;
    if (!client || busy || form.checkDecision) return;
    const active = editor;
    const slug = conversationSlugId;
    const { submissionSlugId, revision } = row;
    const current = () =>
      !disposed() && active === editor && slug === conversationSlugId;
    const write = () =>
      boundedBallotRequest({
        signal: lifetime.signal,
        request: (signal) =>
          postApiV1ConversationSubmissionChange({
            client,
            signal,
            throwOnError: true,
            body: {
              conversationSlugId: slug,
              submissionSlugId,
              expectedRevision: revision,
              change:
                action === "reject"
                  ? { action, reason: explanation }
                  : { action },
            },
          }),
      });
    const read = async () => {
      if (!current()) return false;
      const { data } = await boundedBallotRequest({
        signal: lifetime.signal,
        request: (signal) =>
          postApiV1ConversationSubmissionRead({
            client,
            signal,
            cache: "no-store",
            throwOnError: true,
            body: {
              conversationSlugId: slug,
              submissionSlugId,
              audience: action === "withdraw" ? "author" : "facilitator",
            },
          }),
      });
      const status =
        action === "approve"
          ? "approved"
          : action === "reject"
            ? "rejected"
            : "withdrawn";
      return (
        data.resolution?.revision === revision &&
        data.resolution.status === status
      );
    };
    async function resolve(send: boolean) {
      if (!current() || active.state.busy) return;
      active.state.busy = true;
      active.state.failed = false;
      try {
        const confirmed = await confirmWrite({
          write: send ? write : undefined,
          read,
          signal: lifetime.signal,
          onReadError: (error) => {
            if (current()) session.reportSessionError(error);
          },
        });
        if (!current()) return;
        active.state.checkDecision = confirmed
          ? undefined
          : () => resolve(false);
        if (confirmed) {
          if (action === "withdraw" && row.body.kind !== "gatheringResponse")
            showSuccessToast({
              id: submissionSlugId,
              message: m.submission_withdrawn(),
            });
          if (editing?.submissionSlugId === submissionSlugId) edit();
        }
      } catch (error) {
        if (disposed() || active !== editor) return;
        session.reportSessionError(error);
        active.state.failed = true;
      } finally {
        // Approval can commit even if its response is lost. Refresh both sides
        // of the publication boundary without replaying the decision.
        if (current() && action !== "withdraw")
          await cache.invalidateQueries({
            predicate: (q) =>
              q.queryKey[0] !== "moderation-feed" && q.queryKey.includes(slug),
          });
        if (current()) await refresh();
        active.state.busy = false;
      }
    }
    await resolve(true);
  }
</script>

{#if form.checkDecision !== undefined || (uncertain && !busy)}
  <p role="status">{m.settings_change_unconfirmed()}</p>
  <Button variant="neutral" disabled={busy} onclick={retryCheck}
    >{m.org_check_again()}</Button
  >
  <Button
    variant="quiet"
    disabled={busy}
    onclick={() => {
      form.checkDecision = undefined;
      form.uncertain = undefined;
      form.failed = false;
    }}>{m.project_create_cancel()}</Button
  >
{:else if failed}
  <p role="status">{m.submission_changed()}</p>
  <Button
    class="justify-self-start"
    variant="neutral"
    disabled={busy}
    onclick={retryCheck}>{m.project_create_retry()}</Button
  >
{/if}
{#if !facilitator && editing && editing.body.kind !== "gatheringResponse"}
  {@const target = editing}
  <ParticipantStatementComposer
    bind:this={composer}
    method={editing.body.kind === "opinion" ? "polis" : "comparisons"}
    original={editing.body.content}
    {closed}
    canSubmit={!!access?.canContribute && canRevise()}
    notice={access?.notice ??
      (canRevise() ? undefined : m.submission_changed())}
    approvalRequired
    draftScope={typeof drafts.identity === "object"
      ? {
          owner: drafts.identity,
          conversationId: `${conversationSlugId}:${target.submissionSlugId}:${target.revision}`,
        }
      : drafts.identity === "cleanup-failed"
        ? "cleanup-failed"
        : "unavailable"}
    focusTarget={() => trigger}
    onsubmit={submit}
  />
{/if}
{#if rejecting && rejecting.owner === viewerId && rejecting.slug === conversationSlugId}
  {@const target = rejecting.row}
  <Dialog
    variant="participant-action"
    headingRole="confirmation"
    title={m.submission_reject()}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    bind:open={
      () => !!rejecting,
      (value) => {
        if (!value) rejecting = undefined;
      }
    }
  >
    <p class="mb-3">{m.submission_reject_notice()}</p>
    <Field
      label={m.opinion_feed_explanation()}
      multiline
      textareaProps={{ maxlength: 500 }}
      bind:value={reason}
    />
    {#snippet footer()}
      <Button variant="neutral" onclick={() => (rejecting = undefined)}
        >{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        disabled={busy || reason.trim().length > 500}
        onclick={() => {
          void change(target, "reject", reason.trim() || undefined);
          rejecting = undefined;
        }}>{m.submission_reject()}</Button
      >
    {/snippet}
  </Dialog>
{/if}
{#if withdrawal && withdrawal.owner === viewerId}
  {@const { row: target, opener } = withdrawal}
  {@const current = receipts.some(
    (row) =>
      row.submissionSlugId === target.submissionSlugId &&
      row.revision === target.revision &&
      row.status === "pending",
  )}
  <Dialog
    variant="participant-action"
    headingRole="confirmation"
    title={m.submission_withdraw()}
    description={m.submission_withdraw_help()}
    contentProps={{
      onCloseAutoFocus(event: Event) {
        event.preventDefault();
        opener.focus({ preventScroll: true });
      },
    }}
    closeLabel={m.workspace_dialog_close()}
    dir={getTextDirection()}
    bind:open={
      () => !!withdrawal,
      (value) => {
        if (!value) withdrawal = undefined;
      }
    }
  >
    {#if !current}
      <p role="status">{m.submission_changed()}</p>
    {:else if target.body.kind !== "gatheringResponse"}<RichTextDisplay
        html={target.body.content}
        presentation="statement"
      />{/if}
    {#snippet footer()}
      <Button variant="neutral" onclick={() => (withdrawal = undefined)}
        >{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        disabled={!current || busy}
        onclick={() => {
          void change(target, "withdraw");
          withdrawal = undefined;
        }}>{m.submission_withdraw()}</Button
      >
    {/snippet}
  </Dialog>
{/if}
{#if viewerId && receipts.length}
  <section class={["grid", facilitator ? "gap-3" : "gap-[inherit]"]}>
    {#each receipts as row (row.submissionSlugId)}
      <article class="grid gap-2 rounded-xl border border-sky-lighter p-4">
        <strong
          >{row.status === "pending"
            ? m.submission_pending()
            : row.status === "rejected"
              ? m.submission_rejected()
              : m.submission_approved()}</strong
        >
        {#if row.body.kind === "gatheringResponse"}
          {#each row.body.answers as answer (answer.fieldId)}
            {@const label = fields.find(
              (field) => field.fieldId === answer.fieldId,
            )?.label}
            {#if label}<strong dir="auto">{label}</strong>{/if}
            <p class="whitespace-pre-wrap" dir="auto"
              ><HighlightedText text={answer.value} {search} /></p
            >
          {/each}
        {:else}
          {@const content = row.body.content}
          <HighlightedRichText source={content} {search}>
            <RichTextDisplay html={content} presentation="statement" />
          </HighlightedRichText>
        {/if}
        {#if row.rejectionReason}<p>{row.rejectionReason}</p>{/if}
        {#if row.status === "pending"}
          <div class="flex flex-wrap gap-2">
            {#if facilitator}
              <Button
                disabled={busy || closed || !!form.checkDecision}
                onclick={() => change(row, "approve")}
                >{m.submission_approve()}</Button
              >
              <Button
                variant="neutral"
                disabled={busy || !!form.checkDecision}
                onclick={() => {
                  reason = "";
                  rejecting = {
                    row,
                    owner: viewerId,
                    slug: conversationSlugId,
                  };
                }}>{m.submission_reject()}</Button
              >
            {:else}
              {#if !busy && !uncertain && !form.checkDecision}
                <ParticipantOpinionMenu
                  items={[
                    ...(!closed && allowStatements && access?.canContribute
                      ? [
                          {
                            kind: "edit" as const,
                            open: (opener: HTMLElement) =>
                              void openEditor(row, opener),
                          },
                        ]
                      : []),
                    {
                      kind: "withdraw",
                      open: (opener: HTMLElement) => {
                        withdrawal = { row, owner: viewerId, opener };
                      },
                    },
                  ]}
                />
              {/if}
            {/if}
          </div>
        {/if}
      </article>
    {/each}
  </section>
{/if}
