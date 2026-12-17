<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { comparisonReportKey } from "#lib/api/comparison-report.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    postApiV1ConversationParticipantStatementRemovalStatus,
    postApiV1ConversationParticipantStatementRemove,
  } from "#lib/api/generated/sdk.gen.js";
  import { linkedOpinionKey } from "#lib/api/linked-opinion.js";
  import { mappingReportKey } from "#lib/api/mapping-report.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import { getProjectManagementSession } from "./project-management-session.js";
  import type { RemovalReview } from "./statement-removal.js";

  let {
    client,
    review,
    invalidated,
    onclose,
  }: {
    client: Client;
    review: RemovalReview;
    invalidated: boolean;
    onclose: () => void;
  } = $props();
  const session = getProjectManagementSession();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  const cache = useQueryClient();
  let busy = $state(false);
  let uncertain = $state(false);
  let failed = $state(false);
  async function close() {
    const trigger = review.trigger;
    onclose();
    await tick();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
    else if (document.activeElement === document.body)
      document
        .querySelector<HTMLElement>("[data-statement-return]")
        ?.focus({ preventScroll: true });
  }
  function refresh() {
    const { target, conversationSlugId, expectedViewerId } = review.body;
    if (target.kind === "prioritizationItem" || !review.removed || failed)
      void cache.resetQueries({
        queryKey: [
          "contribution-submissions",
          expectedViewerId,
          conversationSlugId,
        ],
      });
    if (target.kind === "opinion") {
      void cache.resetQueries({
        queryKey: [linkedOpinionKey],
        predicate: (q) =>
          q.queryKey[3] === conversationSlugId &&
          q.queryKey[4] === target.opinionSlugId,
      });
      void cache.resetQueries({
        queryKey: [mappingReportKey, conversationSlugId],
      });
    } else {
      void cache.resetQueries({
        queryKey: ["comparison-ballot", conversationSlugId],
      });
      void cache.resetQueries({
        queryKey: [comparisonReportKey, conversationSlugId],
      });
    }
  }
  async function remove() {
    if (busy || (invalidated && !uncertain)) return;
    const { signal } = controller;
    const { body } = review;
    busy = true;
    failed = false;
    try {
      const confirmed = await confirmWrite({
        signal,
        write: uncertain
          ? undefined
          : () =>
              boundedBallotRequest({
                signal,
                request: (signal) =>
                  postApiV1ConversationParticipantStatementRemove({
                    client,
                    body,
                    signal,
                    throwOnError: true,
                  }),
              }),
        read: async () =>
          (
            await boundedBallotRequest({
              signal,
              request: (signal) =>
                postApiV1ConversationParticipantStatementRemovalStatus({
                  client,
                  body,
                  signal,
                  cache: "no-store",
                  throwOnError: true,
                }),
            })
          ).data.deleted,
        onReadError: session.reportSessionError,
      });
      if (signal.aborted) return;
      uncertain = !confirmed;
      if (confirmed) {
        const { target } = body;
        showSuccessToast({
          id: `statement-${target.kind === "opinion" ? target.opinionSlugId : target.itemSlugId}`,
          message: m.participant_statement_deleted(),
        });
        review.removed?.();
        refresh();
        await close();
      }
    } catch (error) {
      if (signal.aborted) return;
      session.reportSessionError(error);
      failed = true;
      refresh();
    } finally {
      busy = false;
    }
  }
</script>

<Dialog
  open
  rootProps={{
    onOpenChange: (value) => {
      if (!value && !busy) void close();
    },
  }}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
    },
    escapeKeydownBehavior: busy ? "ignore" : "close",
    interactOutsideBehavior: busy ? "ignore" : "close",
  }}
  variant="participant-action"
  headingRole="confirmation"
  title={m.participant_statement_delete_confirm()}
  closeLabel={m.workspace_dialog_close()}
  closeDisabled={busy}
  dir={getTextDirection()}
>
  <div class="grid min-w-0 gap-4">
    {#if !invalidated && !failed && !uncertain}
      <div
        dir="auto"
        class="
          max-h-60 overflow-auto rounded-lg bg-sky-lightest p-3 wrap-anywhere
        "
        ><RichTextDisplay html={review.content} presentation="statement" /></div
      >
      <p>{m.participant_statement_delete_help()}</p>
      {#if review.body.target.kind === "opinion"}<p
          >{m.submission_withdraw_revision_help()}</p
        >{/if}
    {/if}
    {#if uncertain}<p role="status">{m.settings_change_unconfirmed()}</p>
    {:else if failed || (invalidated && !busy)}<p role="status"
        >{m.submission_changed()}</p
      >{/if}
    <div class="flex flex-wrap justify-end gap-2">
      <Button variant="neutral" disabled={busy} onclick={() => void close()}
        >{m.project_create_cancel()}</Button
      >
      <Button
        variant="danger"
        loading={busy}
        disabled={failed || (invalidated && !uncertain)}
        onclick={() => void remove()}
        >{uncertain
          ? m.org_check_again()
          : m.authoring_delete_statement()}</Button
      >
    </div>
  </div>
</Dialog>
