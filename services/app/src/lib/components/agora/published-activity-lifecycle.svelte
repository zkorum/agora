<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

  import { refreshAfterActivityLifecycle } from "#lib/api/activity-report-cache.js";
  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { changePublishedActivityLifecycle } from "#lib/api/published-activity-lifecycle.js";
  import type { VisibilityMethod } from "#lib/api/results-visibility.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    showErrorToast,
    showStatusToast,
    showSuccessToast,
  } from "$ui/shared/toast.js";

  import type { ActivityLifecycleAction } from "./management-toolbar.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import PublishedActivityLifecycleDialog from "./published-activity-lifecycle-dialog.svelte";
  import { publishedRepair } from "./published-contributions.js";

  let {
    conversationSlugId,
    title,
    isClosed,
    expandsVisibility,
    method,
    readFresh,
    trigger,
  }: {
    conversationSlugId: string;
    title: string;
    isClosed: boolean;
    expandsVisibility?: boolean;
    method: VisibilityMethod;
    trigger: Snippet<[ActivityLifecycleAction]>;
    readFresh: () => Promise<
      { projectSlugId: string; isClosed: boolean } | undefined
    >;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  let busy = $state(false);
  let confirmation = $state.raw<{
    conversationSlugId: string;
    userId: string;
    closing: boolean;
  }>();
  const currentConfirmation = $derived(
    confirmation?.userId === session.userId &&
      confirmation?.conversationSlugId === conversationSlugId
      ? confirmation
      : undefined,
  );
  // Keep the original target for read-only checks, even if the cache refreshes.
  let unconfirmedClosed = $state<boolean>();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });

  function requestChange() {
    const { userId } = session;
    if (!mounted || busy || !userId) return;
    if (unconfirmedClosed !== undefined) {
      void changeLifecycle(unconfirmedClosed);
      return;
    }
    confirmation = { conversationSlugId, userId, closing: !isClosed };
  }

  function confirmChange() {
    if (currentConfirmation && currentConfirmation.closing !== isClosed)
      void changeLifecycle(currentConfirmation.closing);
  }

  async function changeLifecycle(desiredClosed: boolean) {
    const { userId, client } = session;
    if (!mounted || busy || !userId || !client) return;
    const target = conversationSlugId;
    const id = `activity-lifecycle:${target}`;
    const active = () =>
      mounted && session.userId === userId && conversationSlugId === target;
    function showFailure() {
      showErrorToast({ id, message: m.authoring_action_failed() });
    }
    busy = true;
    try {
      if (unconfirmedClosed === undefined) {
        try {
          const data = await changePublishedActivityLifecycle({
            client,
            conversationSlugId: target,
            isClosed: desiredClosed,
          });
          if (!active()) return;
          if (!data.success && data.reason === "not_allowed") {
            showFailure();
            return;
          }
        } catch (error) {
          if (!active()) return;
          if (!desiredClosed && hasHttpStatus(error, 422)) {
            showErrorToast({
              id,
              ...publishedRepair({
                conversationSlugId: target,
                method,
                cache,
                session,
              }),
            });
            return;
          }
          if (!isUncertainWrite(error)) {
            session.reportSessionError(error);
            showFailure();
            return;
          }
        }
      }
      const setup = await readFresh();
      if (setup && session.userId === userId && conversationSlugId === target)
        refreshAfterActivityLifecycle({
          cache,
          userId,
          method,
          conversationSlugId: target,
          projectSlugId: setup.projectSlugId,
          isClosed: setup.isClosed,
        });
      if (!active()) return;
      unconfirmedClosed = undefined;
      if (setup?.isClosed !== desiredClosed) {
        showFailure();
        return;
      }
      showSuccessToast({
        id,
        message: desiredClosed
          ? m.project_conversation_actions_closed()
          : m.project_conversation_actions_reopened(),
      });
    } catch (error) {
      if (!active()) return;
      session.reportSessionError(error);
      unconfirmedClosed = desiredClosed;
      showStatusToast({ id, message: m.settings_change_unconfirmed() });
    } finally {
      busy = false;
    }
  }
</script>

{@render trigger({
  status:
    unconfirmedClosed !== undefined ? "unknown" : isClosed ? "closed" : "open",
  busy,
  changeLifecycle: requestChange,
})}

{#if currentConfirmation}
  <PublishedActivityLifecycleDialog
    {conversationSlugId}
    {title}
    {method}
    closing={currentConfirmation.closing}
    {expandsVisibility}
    onconfirm={confirmChange}
    onclose={() => (confirmation = undefined)}
  />
{/if}
