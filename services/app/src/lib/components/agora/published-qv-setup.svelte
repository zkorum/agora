<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import type { PublishedActivityRead } from "#lib/api/published-management-query.js";
  import {
    type PublishedQvSetup,
    publishedQvSetupOptions,
  } from "#lib/api/published-qv.js";

  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import PublishedPrioritizationEditor from "./published-prioritization-editor.svelte";
  import PublishedQvResults from "./published-qv-results.svelte";
  import PublishedSetup from "./published-setup.svelte";
  import type {
    PublishedDetailsEditor,
    PublishedSetupEditor,
  } from "./published-setup-preview.js";

  let {
    scope,
    background,
    analysisActive,
    settingsOpen,
  }: {
    scope: PublishedActivityRead;
    background: boolean;
    analysisActive: boolean;
    settingsOpen: boolean;
  } = $props();
  const conversationSlugId = $derived(scope.conversationSlugId);
  let editor = $state<PublishedDetailsEditor>();
  const preview = $derived(editor?.previewContent());
  const options = $derived(publishedQvSetupOptions(scope));
  const query = createQuery(() => options);
</script>

<PublishedSetup
  method="qv"
  {conversationSlugId}
  {query}
  queryKey={options.queryKey}
  {settingsOpen}
  {background}
>
  {#snippet children(props: PublishedSetupEditor<PublishedQvSetup>)}
    {@const { setup } = props}
    <PublishedConversationHeading
      {background}
      {analysisActive}
      {conversationSlugId}
      kind="prioritizing"
      method="qv"
      status={setup.isClosed ? "closed" : "open"}
      projectSlugId={setup.projectSlugId}
      title={analysisActive
        ? setup.conversationTitle
        : (preview?.title ?? setup.conversationTitle)}
      description={preview?.description ?? setup.conversationBody}
    />
    {#if analysisActive}
      <PublishedQvResults
        isClosed={setup.isClosed}
        scope={{ ...scope, audience: "management" }}
      />
    {/if}
    <div class={analysisActive ? "hidden" : "contents"}>
      <PublishedPrioritizationEditor
        bind:this={editor}
        {...props}
        {conversationSlugId}
        stale={query.isError || query.isFetching}
      />
    </div>
  {/snippet}
</PublishedSetup>
