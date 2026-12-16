<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    type PublishedGatheringSetup,
    publishedGatheringSetupOptions,
  } from "#lib/api/published-gathering.js";
  import type { PublishedActivityRead } from "#lib/api/published-management-query.js";

  import CreateActivityDraft from "./create-activity-draft.svelte";
  import PublishedGatheringEditor from "./published-gathering-editor.svelte";
  import PublishedSetup from "./published-setup.svelte";
  import type { PublishedSetupEditor } from "./published-setup-preview.js";

  let {
    scope,
    background,
    settingsOpen,
  }: {
    scope: PublishedActivityRead;
    background: boolean;
    settingsOpen: boolean;
  } = $props();
  const conversationSlugId = $derived(scope.conversationSlugId);
  const options = $derived(publishedGatheringSetupOptions(scope));
  const query = createQuery(() => options);
</script>

<PublishedSetup
  method="gathering"
  {conversationSlugId}
  {query}
  queryKey={options.queryKey}
  {settingsOpen}
  {background}
>
  {#snippet children(editor: PublishedSetupEditor<PublishedGatheringSetup>)}
    <PublishedGatheringEditor {...editor} {background} {conversationSlugId} />
    {#if !background}
      <CreateActivityDraft
        projectSlugId={editor.setup.projectSlugId}
        userId={editor.userId}
        sourceConversationSlugId={conversationSlugId}
      />
    {/if}
  {/snippet}
</PublishedSetup>
