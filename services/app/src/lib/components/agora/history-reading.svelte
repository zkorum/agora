<script lang="ts">
  import { createPublicConversationPageClient } from "#lib/api/conversation-page-query.js";
  import { browser } from "$app/env";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import HistoryConversationReading from "./history-conversation-reading.svelte";
  import HistoryProjectReading from "./history-project-reading.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    address,
    title,
    renderText,
  }: {
    address: { projectAddress: string } | { conversationSlugId: string };
    title: string;
    renderText: CollectionTextSnippet;
  } = $props();
  const workspace = getWorkspaceProjects();
  const session = getProjectManagementSession();
  const unsigned = browser
    ? createPublicConversationPageClient(window.fetch.bind(window))
    : undefined;
  const userId = $derived(workspace.participantSession.owner.userId);
  const client = $derived(userId ? session.client : unsigned);
  const locale = $derived(getDisplayLocale());
  const readScope = $derived(
    JSON.stringify([
      "history",
      workspace.participationHistory.matchScope,
      userId,
      locale,
      address,
    ]),
  );
  let visible = $state(false);
  function observe(node: HTMLElement) {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) {
        visible = true;
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }
</script>

<div class="grid min-w-0 justify-items-start gap-1" {@attach observe}>
  {#if client}
    {#key readScope}
      {#if "projectAddress" in address}
        <HistoryProjectReading
          projectAddress={address.projectAddress}
          {client}
          {visible}
          {userId}
          {locale}
          {title}
          {readScope}
          {renderText}
        />
      {:else}
        <HistoryConversationReading
          conversationSlugId={address.conversationSlugId}
          {client}
          {visible}
          {userId}
          {locale}
          {title}
          {readScope}
          {renderText}
        />
      {/if}
    {/key}
  {:else}
    {@render renderText(title)}
  {/if}
</div>
