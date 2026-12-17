<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import {
    type PublishedComparisonSetup,
    publishedComparisonSetupOptions,
  } from "#lib/api/published-comparison.js";
  import type { PublishedActivityRead } from "#lib/api/published-management-query.js";

  import PublishedComparisonReport from "./published-comparison-report.svelte";
  import PublishedConversationHeading from "./published-conversation-heading.svelte";
  import PublishedPrioritizationEditor from "./published-prioritization-editor.svelte";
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
  const options = $derived(publishedComparisonSetupOptions(scope));
  const query = createQuery(() => options);
</script>

<PublishedSetup
  method="comparisons"
  {conversationSlugId}
  {query}
  queryKey={options.queryKey}
  {settingsOpen}
  {background}
>
  {#snippet children(props: PublishedSetupEditor<PublishedComparisonSetup>)}
    {@const { setup } = props}
    <PublishedConversationHeading
      {background}
      {analysisActive}
      {conversationSlugId}
      kind="prioritizing"
      method={setup.comparisonMethod}
      status={setup.isClosed ? "closed" : "open"}
      projectSlugId={setup.projectSlugId}
      title={analysisActive
        ? setup.conversationTitle
        : (preview?.title ?? setup.conversationTitle)}
      description={preview?.description ?? setup.conversationBody}
    />
    {#if analysisActive}
      <PublishedComparisonReport scope={{ ...scope, audience: "management" }} />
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
