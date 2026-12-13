<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import { postApiV1NotificationDecision } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1NotificationDecisionResponse as Decision } from "#lib/api/generated/types.gen.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getGatheringResponseFields } from "$logic/agora/gathering-format.js";
  import GatheringAnswerList from "$ui/agora/gathering-answer-list.svelte";
  import PrioritizationItemContent from "$ui/agora/prioritization-item-content.svelte";
  import RichTextDisplay from "$ui/agora/rich-text-display.svelte";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { decisionTitles } from "./notification-presentation.js";
  import { moderationReasons } from "./opinion-moderation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    userId,
    conversationSlugId,
    notificationSlugId,
  }: {
    userId: string | undefined;
    conversationSlugId: string;
    notificationSlugId: string;
  } = $props();
  const session = getProjectManagementSession();
  const query = createQuery<Decision | null>(() => {
    const owner = userId;
    const client = session.client;
    const body = { conversationSlugId, notificationSlugId };
    return {
      queryKey: [
        "contribution-submissions",
        owner,
        conversationSlugId,
        "decision",
        notificationSlugId,
      ],
      enabled: !!client && !!owner,
      gcTime: 0,
      refetchInterval: ({ state }) =>
        state.status === "success" && state.data ? 30_000 : false,
      ...safeReadRetry,
      queryFn: async ({ signal }) => {
        if (!client || !owner) throw new SessionChangedError();
        try {
          const { data } = await postApiV1NotificationDecision({
            client,
            body,
            signal,
            cache: "no-store",
            throwOnError: true,
          });
          signal.throwIfAborted();
          if (owner !== userId) throw new SessionChangedError();
          return data;
        } catch (error) {
          if (signal.aborted || owner !== userId) throw error;
          if ([401, 403, 404, 410].some((code) => hasHttpStatus(error, code)))
            return null;
          session.reportSessionError(error);
          throw error;
        }
      },
    };
  });
  const result = $derived(
    userId && (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );

  function focusDestination(node: HTMLElement) {
    if (document.activeElement !== document.body) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center" });
  }
</script>

<section
  id={`decision-${notificationSlugId}`}
  tabindex="-1"
  {@attach focusDestination}
  class="
    grid min-w-0 gap-3 rounded-xl border border-sky-lighter bg-sky-white p-4
    wrap-anywhere
    focus-visible:outline-2 focus-visible:outline-primary-base
  "
>
  {#if result}
    <h2 class="text-lg font-semibold">{decisionTitles[result.decision]()}</h2>
    {#if result.body.kind === "gatheringResponse"}
      <GatheringAnswerList fields={getGatheringResponseFields(result.body)} />
    {:else if result.body.kind === "prioritizationItem"}
      <PrioritizationItemContent content={result.body.content} lines={10} />
    {:else}
      <RichTextDisplay html={result.body.content} presentation="statement" />
    {/if}
    {#if result.decision === "moved" && (result.moderationReason ?? result.reason)}
      <p class="font-medium">{m.notification_current_reason()}</p>
    {/if}
    {#if result.moderationReason}<p
        >{moderationReasons[result.moderationReason]()}</p
      >{/if}
    {#if result.reason}<p dir="auto">{result.reason}</p>{/if}
  {/if}
  {#if !userId || result === null}
    <p role="status">{m.notification_contribution_unavailable()}</p>
  {:else if query.isPending}
    <Skeleton class="h-24 w-full rounded-xl" />
  {:else if query.isError}
    <p role="status">{m.participant_conversation_load_error()}</p>
    <Button
      variant="neutral"
      disabled={query.isFetching}
      onclick={() => void query.refetch()}>{m.auth_retry()}</Button
    >
  {/if}
</section>
