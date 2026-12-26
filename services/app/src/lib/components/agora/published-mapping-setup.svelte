<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import type { PublishedActivityRead } from "#lib/api/published-management-query.js";
  import {
    type PublishedMappingSetup,
    publishedMappingSetupOptions,
  } from "#lib/api/published-mapping-setup.js";

  import LiveConversationExport from "./live-conversation-export.svelte";
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import PublishedMappingEditor from "./published-mapping-editor.svelte";
  import PublishedMappingReport from "./published-mapping-report.svelte";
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
  let editor = $state<PublishedDetailsEditor>();
  const preview = $derived(editor?.previewContent());
  const conversationSlugId = $derived(scope.conversationSlugId);
  const options = $derived(publishedMappingSetupOptions(scope));
  const query = createQuery(() => options);
</script>

<PublishedSetup
  method="polis"
  {conversationSlugId}
  {query}
  queryKey={options.queryKey}
  {settingsOpen}
  {background}
>
  {#snippet children(props: PublishedSetupEditor<PublishedMappingSetup>)}
    {@const { setup } = props}
    <PublishedConversationHeading
      {background}
      {analysisActive}
      {conversationSlugId}
      kind="polis"
      status={setup.isClosed ? "closed" : "open"}
      projectSlugId={setup.projectSlugId}
      title={analysisActive
        ? setup.conversationTitle
        : (preview?.title ?? setup.conversationTitle)}
      description={preview?.description ?? setup.conversationBody}
    />
    {#if analysisActive}
      <PublishedMappingReport
        scope={{ ...scope, audience: "management" }}
        {background}
      >
        {#snippet exportAction()}
          <LiveConversationExport
            {conversationSlugId}
            activityTitle={setup.conversationTitle}
            audience="management"
          />
        {/snippet}
      </PublishedMappingReport>
    {/if}
    <div class={analysisActive ? "hidden" : "contents"}>
      <PublishedMappingEditor
        bind:this={editor}
        {...props}
        {conversationSlugId}
      />
    </div>
  {/snippet}
</PublishedSetup>
