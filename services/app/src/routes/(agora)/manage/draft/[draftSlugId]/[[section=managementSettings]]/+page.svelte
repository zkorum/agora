<script lang="ts">
  import type { CreateQueryResult } from "@tanstack/svelte-query";
  import { untrack } from "svelte";

  import GatheringDraftEditor from "$components/agora/gathering-draft-editor.svelte";
  import MappingDraftEditor from "$components/agora/mapping-draft-editor.svelte";
  import PrioritizingDraftEditor from "$components/agora/prioritizing-draft-editor.svelte";
  import { getProjectManagementSession } from "$components/agora/project-management-session.js";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
  const session = getProjectManagementSession();
</script>

{#key `${session.userId}:${params.draftSlugId}:${params.section ?? ""}`}
  <!-- SvelteKit can clear params before the outgoing editors are destroyed. -->
  {@const draftSlugId = untrack(() => params.draftSlugId)}
  {#snippet prioritizing(failedLookup: CreateQueryResult | undefined)}
    <PrioritizingDraftEditor {draftSlugId} {failedLookup} />
  {/snippet}

  {#snippet gathering(failedLookup: CreateQueryResult | undefined)}
    <GatheringDraftEditor
      {draftSlugId}
      {failedLookup}
      settings={params.section === "settings"}
      fallback={prioritizing}
    />
  {/snippet}

  <MappingDraftEditor
    {draftSlugId}
    settings={params.section === "settings"}
    fallback={gathering}
  />
{/key}
