<script lang="ts">
  import { createSignedConversationExports } from "#lib/api/conversation-exports.js";

  import ConversationExportDialog from "./conversation-export-dialog.svelte";
  import ConversationExportTrigger from "./conversation-export-trigger.svelte";
  import NotificationExportDialog from "./notification-export-dialog.svelte";
  import { getProjectManagementList } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    conversationSlugId,
    activityTitle,
    audience,
  }: {
    conversationSlugId: string;
    activityTitle: string;
    audience: "management" | "participant";
  } = $props();
  const session = getProjectManagementSession();
  const triggerId = $props.id();
  const auth = getProjectManagementList();
  let loginButton = $state<HTMLElement | null>(null);
  const source = $derived.by(() => {
    const { userId, client } = session;
    if (!userId || !client) return undefined;
    return createSignedConversationExports({
      client,
      userId,
      conversationSlugId,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
    });
  });
</script>

{#if source}
  {#key source}
    <ConversationExportDialog {source} {activityTitle} {triggerId} {audience} />
  {/key}
{:else if audience === "participant"}
  <ConversationExportTrigger
    id={triggerId}
    bind:ref={loginButton}
    loading={loginButton !== null && loginButton === auth.loginOpener}
    disabled={!auth.login}
    onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
      auth.login?.({ opener: event.currentTarget, returnTo: "current" })}
  />
{/if}
<NotificationExportDialog
  destination={{ conversationSlugId, triggerId, audience }}
/>
