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
  import type { PostApiV1VoteWithdrawOutcomeData } from "#lib/api/generated/types.gen.js";
  import {
    boundedBallotRequest,
    confirmWrite,
  } from "#lib/api/write-recovery.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Button from "$ui/shared/button.svelte";

  import { getProjectManagementSession } from "./project-management-session.js";
  import VoteConfirmation from "./vote-confirmation.svelte";

  type Request = PostApiV1VoteWithdrawOutcomeData["body"];
  type Selection =
    | Extract<Request["target"], { kind: "mapping" }>
    | Omit<Extract<Request["target"], { kind: "comparison" }>, "operationId">;

  let {
    activityTitle,
    method,
    enabled,
    client,
    viewerId,
    conversationSlugId,
    onwithdrawn,
    ondenied,
    refresh,
  }: {
    activityTitle: string;
    method: "mapping" | "comparisons";
    enabled: boolean;
    client: Client;
    viewerId: string;
    conversationSlugId: string;
    onwithdrawn: (target: Selection) => void;
    ondenied: () => void;
    refresh: () => void;
  } = $props();
  const session = getProjectManagementSession();
  const workspace = getWorkspaceProjects();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
  });
  const status = createQuery(() => ({
    ...withdrawalStatusOptions({
      client,
      conversationSlugId,
      queryKey: [`${method}-withdrawal`, conversationSlugId, viewerId],
    }),
    // On the completion screen there is no selected control reading data yet.
    // Keep the result current until the participant navigates back to one.
    notifyOnChangeProps: ["data", "isError"],
    enabled,
  }));
  let pending = $state.raw<Request>();
  let busy = $state(false);
  let uncertain = $state(false);
  let failed = $state(false);
  let trigger: HTMLElement | undefined;
  let fallback: HTMLElement | undefined;
  function current() {
    return (
      !controller.signal.aborted &&
      viewerId === workspace.participantSession.owner.userId
    );
  }
  export function canWithdraw() {
    return (
      enabled &&
      current() &&
      !status.isError &&
      !!status.data?.available &&
      !busy
    );
  }
  export function request(selection: Selection) {
    if (!canWithdraw() || !status.data?.available || pending) return;
    trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    fallback =
      trigger?.parentElement?.closest<HTMLElement>("[tabindex='-1']") ??
      undefined;
    failed = false;
    uncertain = false;
    pending = {
      conversationSlugId,
      expectedViewerId: viewerId,
      closeEpoch: status.data.closeEpoch,
      target:
        selection.kind === "comparison"
          ? { ...selection, operationId: crypto.randomUUID() }
          : selection,
    };
  }
  async function withdraw() {
    const body = pending;
    if (!body || !current() || busy || failed) return;
    const { signal } = controller;
    busy = true;
    try {
      const confirmed = await confirmWrite({
        signal,
        write: uncertain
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
          if (hasHttpStatus(error, 409)) {
            failed = true;
            refresh();
            void status.refetch();
          }
        },
      });
      if (!current()) return;
      uncertain = !confirmed;
      if (confirmed) {
        pending = undefined;
        onwithdrawn(body.target);
      }
    } catch (error) {
      if (!current()) return;
      session.reportSessionError(error);
      failed = true;
      if (hasHttpStatus(error, 401) || hasHttpStatus(error, 403)) ondenied();
      refresh();
      void status.refetch();
    } finally {
      busy = false;
    }
  }
</script>

{#if enabled && status.isError}
  <div class="grid justify-items-start gap-2">
    <p role="status">{m.participant_mapping_votes_load_error()}</p>
    <Button
      size="control"
      variant="neutral"
      onclick={() => void status.refetch()}>{m.auth_retry()}</Button
    >
  </div>
{/if}
<VoteConfirmation
  open={pending !== undefined}
  title={method === "mapping"
    ? m.participant_mapping_withdraw_title()
    : m.participant_comparison_withdraw_title()}
  description={m.participant_vote_withdraw_help()}
  {busy}
  {failed}
  {uncertain}
  oncancel={() => (pending = undefined)}
  onconfirm={() => void withdraw()}
  onclosefocus={(event: Event) => {
    event.preventDefault();
    if (trigger?.isConnected && !trigger.matches(":disabled"))
      trigger.focus({ preventScroll: true });
    else fallback?.focus({ preventScroll: true });
    trigger = undefined;
    fallback = undefined;
  }}
>
  <p dir="auto" class="font-semibold wrap-anywhere">{activityTitle}</p>
  {#if failed}
    <p role="status">{m.authoring_action_failed()}</p>
  {:else if uncertain}
    <p role="status">{m.settings_change_unconfirmed()}</p>
  {/if}
</VoteConfirmation>
