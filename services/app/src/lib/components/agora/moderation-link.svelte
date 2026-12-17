<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { postApiV1ConversationManagementModerationChanges } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ConversationManagementModerationChangesResponse } from "#lib/api/generated/types.gen.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import { adaptivePillLinkClass } from "$ui/shared/tabs.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { managementConversationHref } from "./management-navigation.js";
  import ModerationCount from "./moderation-count.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    conversationSlugId,
    active,
  }: { conversationSlugId: string; active: boolean } = $props();
  const session = getProjectManagementSession();
  const pending =
    createQuery<PostApiV1ConversationManagementModerationChangesResponse>(
      () => {
        const { userId, client } = session;
        const slug = conversationSlugId;
        const watchBadge = !active;
        return {
          queryKey: ["moderation-feed", userId, slug, "pending-count"],
          meta: {
            privateResultsUserId: userId,
            moderatedConversationSlugId: slug,
          },
          enabled: !!client && !!userId && !!slug,
          ...safeReadRetry,
          refetchOnMount: "always",
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
          // The open queue already watches a filtered revision every 15 seconds.
          refetchInterval: ({ state }) =>
            watchBadge && state.status === "success" ? 30_000 : false,
          queryFn: async ({ signal }) => {
            if (!client || !userId || userId !== session.userId)
              throw new SessionChangedError();
            try {
              // No feed search or watermark: this is the entire pending queue.
              const { data } =
                await postApiV1ConversationManagementModerationChanges({
                  client,
                  signal,
                  throwOnError: true,
                  body: { conversationSlugId: slug },
                });
              throwIfAborted(signal);
              if (userId !== session.userId) throw new SessionChangedError();
              return data;
            } catch (error) {
              if (!signal.aborted && userId === session.userId)
                session.reportSessionError(error);
              throw error;
            }
          },
        };
      },
    );
  const retryable = $derived(
    showReadRetry(pending) &&
      (!pending.isError || isTransientReadFailure(pending.error)),
  );
</script>

<Button
  variant="unstyled"
  class={adaptivePillLinkClass}
  aria-current={active ? "page" : undefined}
  href={managementConversationHref(conversationSlugId, "moderation")}
>
  <span class="min-w-0">{m.opinion_feed_title()}</span>
  {#if pending.isEnabled && (!pending.isError || retryable) && pending.data}
    {#if pending.data.count}<ModerationCount
        count={pending.data.count}
        label={m.submission_pending()}
      />{/if}
    {#if pending.data.reported}<ModerationCount
        count={pending.data.reported}
        label={m.abuse_reported()}
      />{/if}
  {/if}
</Button>
{#if retryable}
  <span role="status" class="sr-only">{m.submission_updates_failed()}</span>
  <Button
    variant="quiet"
    size="icon"
    aria-label={m.project_create_retry()}
    title={m.submission_updates_failed()}
    loading={pending.isFetching}
    onclick={() => void pending.refetch()}
  >
    <span class="icon-[lucide--refresh-cw] size-4" aria-hidden="true"></span>
  </Button>
{/if}
