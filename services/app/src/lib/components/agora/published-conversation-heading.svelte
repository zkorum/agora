<script lang="ts">
  import ConversationSetupSummary from "./conversation-setup-summary.svelte";
  import EmailUpdateLink from "./email-update-link.svelte";
  import ParticipantShareControl from "./participant-share-control.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    projectSlugId,
    conversationSlugId,
    title,
    description,
    analysisActive,
  }: {
    projectSlugId: string;
    conversationSlugId: string;
    title: string;
    description: string | null | undefined;
    analysisActive: boolean;
  } = $props();
</script>

{#snippet actions()}
  <div class="flex flex-wrap gap-2">
    <EmailUpdateLink {projectSlugId} {conversationSlugId} view="new" shortcut />
    <ParticipantShareControl {conversationSlugId} />
  </div>
{/snippet}

{#if analysisActive}
  <div class="flex flex-wrap items-center justify-between gap-3">
    <WorkspacePageHeading {title} />
    {@render actions()}
  </div>
{:else}
  <ConversationSetupSummary
    {projectSlugId}
    anchorId={conversationSlugId}
    {title}
    {description}
    {actions}
  />
{/if}
