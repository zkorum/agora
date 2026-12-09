<script lang="ts">
  import type { CreatedProjectConversation } from "#lib/api/agora/conversation-setup.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import ConversationExportDialog from "./conversation-export-dialog.svelte";

  let {
    conversation,
    source,
  }: {
    conversation: CreatedProjectConversation;
    source: "participant" | "workspace";
  } = $props();
  const context = getWorkspaceProjects();
  const conversationExports = $derived(
    context.projects.getConversationExports({
      conversation,
      source,
      requester: context.participantSession.owner,
    }),
  );
</script>

{#if conversationExports}
  <!-- Discard open details, downloads and pending UI when the requester or activity changes. -->
  {#key conversationExports}
    <ConversationExportDialog
      source={conversationExports}
      activityTitle={conversation.setup.title}
    />
  {/key}
{/if}
