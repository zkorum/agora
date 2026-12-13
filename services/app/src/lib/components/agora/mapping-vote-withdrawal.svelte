<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { withdrawalStatusOptions } from "#lib/api/closed-vote-withdrawal.js";
  import type { Client } from "#lib/api/generated/client/index.js";
  import {
    postApiV1VoteWithdraw,
    postApiV1VoteWithdrawOutcome,
  } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ConversationParticipantMappingVotesResponse } from "#lib/api/generated/types.gen.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";

  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    activityTitle,
    ballot,
    client,
    viewerId,
    conversationSlugId,
    onwithdrawn,
    ondenied,
    refresh,
  }: {
    activityTitle: string;
    ballot:
      | {
          method: "mapping";
          votes:
            PostApiV1ConversationParticipantMappingVotesResponse | undefined;
        }
      | { method: "comparisons"; answerCount: number };
    client: Client;
    viewerId: string;
    conversationSlugId: string;
    onwithdrawn: () => void;
    ondenied: () => void;
    refresh: () => void;
  } = $props();
  const session = getProjectManagementSession();
  const triggerId = $props.id();
  const workspace = getWorkspaceProjects();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  const status = createQuery(() =>
    withdrawalStatusOptions({
      client,
      conversationSlugId,
      queryKey: [`${ballot.method}-withdrawal`, conversationSlugId, viewerId],
    }),
  );
  let epoch = $state<string>();
  let phase = $state<
    "idle" | "sending" | "checking" | "unknown" | "failed" | "done"
  >("idle");
  function current() {
    return (
      !controller.signal.aborted &&
      viewerId === workspace.participantSession.owner.userId
    );
  }
  let pendingEpoch: string | undefined;
  async function withdraw(checkOnly = false) {
    const closeEpoch = checkOnly ? pendingEpoch : epoch;
    if (
      !closeEpoch ||
      !current() ||
      phase === "sending" ||
      phase === "checking"
    )
      return;
    const body = { conversationSlugId, closeEpoch, expectedViewerId: viewerId };
    const { signal } = controller;
    pendingEpoch = closeEpoch;
    epoch = undefined;
    phase = checkOnly ? "checking" : "sending";
    try {
      const confirmed = await confirmWrite({
        signal,
        write: checkOnly
          ? undefined
          : () =>
              boundedBallotRequest({
                signal,
                request: (signal) =>
                  postApiV1VoteWithdraw({
                    client,
                    body,
                    signal,
                    throwOnError: true,
                  }),
              }),
        read: async () => {
          phase = "checking";
          const { data } = await boundedBallotRequest({
            signal,
            request: (signal) =>
              postApiV1VoteWithdrawOutcome({
                client,
                body,
                signal,
                cache: "no-store",
                throwOnError: true,
              }),
          });
          return data.withdrawn;
        },
        onReadError: (error) => {
          if (!current()) return;
          session.reportSessionError(error);
          if (hasHttpStatus(error, 401) || hasHttpStatus(error, 403))
            ondenied();
          if (hasHttpStatus(error, 409)) refresh();
        },
      });
      if (!current()) return;
      phase = confirmed ? "done" : "unknown";
      if (confirmed) onwithdrawn();
    } catch (error) {
      if (!current()) return;
      session.reportSessionError(error);
      phase = "failed";
      refresh();
      void status.refetch();
    }
  }
</script>

<div class="grid justify-items-start gap-2">
  {#if phase === "done"}
    <p role="status">{m.participant_qv_withdrawn()}</p>
  {:else if phase === "unknown"}
    <p role="status">{m.settings_change_unconfirmed()}</p>
    <Button
      id={triggerId}
      size="control"
      variant="neutral"
      onclick={() => void withdraw(true)}
      >{m.project_create_check_again()}</Button
    >
  {:else if status.isError}
    <p role="status">{m.participant_mapping_votes_load_error()}</p>
    <Button
      size="control"
      variant="neutral"
      onclick={() => void status.refetch()}>{m.auth_retry()}</Button
    >
  {:else if status.data?.available}
    <Button
      id={triggerId}
      variant="neutral"
      size="control"
      disabled={phase === "sending" ||
        phase === "checking" ||
        status.isFetching}
      onclick={() => {
        if (status.data.available) epoch = status.data.closeEpoch;
      }}>{m.participant_qv_withdraw()}</Button
    >
    {#if phase === "failed"}<p role="status">{m.authoring_action_failed()}</p
      >{/if}
  {/if}
</div>
<Dialog
  variant="participant-action"
  headingRole="confirmation"
  bind:open={
    () => epoch !== undefined,
    (next) => {
      if (!next) epoch = undefined;
    }
  }
  title={m.participant_qv_withdraw_title()}
  description={ballot.method === "mapping"
    ? m.participant_mapping_withdraw_help()
    : m.participant_qv_withdraw_help()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      event.preventDefault();
      document.getElementById(triggerId)?.focus({ preventScroll: true });
    },
  }}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
>
  <p dir="auto" class="font-semibold wrap-anywhere">{activityTitle}</p>
  {#if ballot.method === "comparisons"}
    <p
      >{m.comparison_checkpoint_comparisons({
        count: formatExactAmount(ballot.answerCount),
      })}</p
    >
  {:else if ballot.votes?.length}
    {@const votes = ballot.votes}
    <dl class="grid grid-cols-2 gap-1">
      {#each [{ choice: "agree", label: m.authoring_agree() }, { choice: "disagree", label: m.authoring_disagree() }, { choice: "pass", label: m.authoring_unsure() }] as row (row.choice)}
        <dt>{row.label}</dt>
        <dd
          >{formatExactAmount(
            votes.filter((vote) => vote.votingAction === row.choice).length,
          )}</dd
        >
      {/each}
    </dl>
  {/if}
  {#snippet footer()}
    <Button variant="neutral" size="control" onclick={() => (epoch = undefined)}
      >{m.project_create_cancel()}</Button
    >
    <Button variant="solid" size="control" onclick={() => void withdraw()}
      >{m.participant_qv_withdraw()}</Button
    >
  {/snippet}
</Dialog>
