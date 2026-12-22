<script lang="ts">
  import { createSignedConversationExports } from "#lib/api/conversation-exports.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getNotifications } from "$state/agora/notifications.svelte.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import Dialog from "$ui/shared/dialog.svelte";

  import ConversationExportDetails from "./conversation-export-details.svelte";
  import NotificationExportAnalysis from "./notification-export-analysis.svelte";
  import { resolveExportNotification } from "./notification-presentation.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    destination,
  }: {
    destination?: {
      conversationSlugId: string;
      triggerId: string;
      audience: "management" | "participant";
    };
  } = $props();

  const session = getProjectManagementSession();
  const workspace = getWorkspaceProjects();
  const readInbox = getNotifications();
  const token = $derived(page.state.notificationExport);
  const item = $derived(
    resolveExportNotification({ inbox: readInbox(), token }),
  );
  const conversationSlugId = $derived(item?.routeTarget.conversationSlugId);
  const getUserId = () => workspace.participantSession.owner.userId;
  const source = $derived.by(() => {
    // Both guests and registered requesters can have a signed receipt. A
    // receipt does not give a guest permission to use management operations.
    const userId = getUserId();
    const client = session.client;
    if (
      !userId ||
      !client ||
      !conversationSlugId ||
      (destination && destination.conversationSlugId !== conversationSlugId)
    )
      return;
    return createSignedConversationExports({
      client,
      userId,
      conversationSlugId,
      getUserId,
      onSessionError: session.reportSessionError,
    });
  });

  function restoreFocusOnClose(event: Event) {
    // The inbox restores its opener through history. Only Analysis needs
    // a different target, since the original row is on the previous page.
    if (!destination) return;
    event.preventDefault();
    document
      .getElementById(destination.triggerId)
      ?.focus({ preventScroll: true });
  }

  function close() {
    if (!destination) {
      history.back();
      return;
    }
    // The Analysis entry replaced the inbox dialog. Closing it
    // leaves Analysis in place; Back still returns to the original row.
    void goto(page.url.href, {
      replace: true,
      shallow: true,
      reset: false,
      state: { ...page.state, notificationExport: undefined },
    });
  }
</script>

{#if source && item && token}
  <!-- A new visit can supersede Back before the closed dialog unmounts. -->
  {#key token}
    <Dialog
      open
      dir={getTextDirection()}
      title={m.conversation_export_details()}
      closeLabel={m.workspace_dialog_close()}
      rootProps={{
        onOpenChange: (open) => {
          if (!open) close();
        },
      }}
      contentProps={{ onCloseAutoFocus: restoreFocusOnClose }}
    >
      <ConversationExportDetails
        {source}
        audience={destination?.audience}
        exportSlugId={item.routeTarget.exportSlugId}
        activityTitle={item.conversationTitle}
      >
        {#snippet analysis()}
          {#if !destination}
            <NotificationExportAnalysis
              {token}
              conversationSlugId={item.routeTarget.conversationSlugId}
              publicSlug={item.publicSlug}
              {getUserId}
            />
          {/if}
        {/snippet}
      </ConversationExportDetails>
    </Dialog>
  {/key}
{/if}
