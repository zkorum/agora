<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { postApiV1ConversationManagementModerationChanges } from "#lib/api/generated/sdk.gen.js";
  import {
    isTransientReadFailure,
    safeReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import { managementConversationHref } from "./management-navigation.js";
  import ModerationCount from "./moderation-count.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let { conversationSlugId }: { conversationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const pending = createQuery(() => {
    const { userId, client } = session;
    const slug = conversationSlugId;
    return {
      queryKey: ["moderation-feed", userId, slug, "pending-count"],
      meta: { privateResultsUserId: userId, moderatedConversationSlugId: slug },
      enabled: !!client && !!userId && !!slug,
      ...safeReadRetry,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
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
          signal.throwIfAborted();
          if (userId !== session.userId) throw new SessionChangedError();
          return data;
        } catch (error) {
          if (!signal.aborted && userId === session.userId)
            session.reportSessionError(error);
          throw error;
        }
      },
    };
  });
  const retryable = $derived(
    pending.isError && isTransientReadFailure(pending.error),
  );
</script>

<Button
  variant="neutral"
  href={managementConversationHref(conversationSlugId, "moderation")}
>
  {m.opinion_feed_title()}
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
  <span role="status" class="self-center text-sm"
    >{m.submission_updates_failed()}</span
  >
  <Button
    variant="quiet"
    loading={pending.isFetching}
    onclick={() => void pending.refetch()}
  >
    {m.project_create_retry()}
  </Button>
{/if}
