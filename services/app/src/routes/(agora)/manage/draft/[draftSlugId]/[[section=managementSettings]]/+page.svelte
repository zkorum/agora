<script lang="ts">
  import { untrack } from "svelte";

  import ComparisonDraftEditor from "$components/agora/comparison-draft-editor.svelte";
  import GatheringDraftEditor from "$components/agora/gathering-draft-editor.svelte";
  import MappingDraftEditor from "$components/agora/mapping-draft-editor.svelte";
  import { getProjectManagementSession } from "$components/agora/project-management-session.js";
  import QvDraftEditor from "$components/agora/qv-draft-editor.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
  const session = getProjectManagementSession();
  let comparisonEditor = $state<{ hasDraft: () => boolean }>();
  let qvEditor = $state<{ hasDraft: () => boolean }>();
  const qvResolved = $derived(qvEditor?.hasDraft() ?? false);
  const prioritizingResolved = $derived(
    qvResolved || (comparisonEditor?.hasDraft() ?? false),
  );
</script>

{#key `${session.userId}:${params.draftSlugId}:${params.section ?? ""}`}
  <!-- SvelteKit can clear params before the outgoing editors are destroyed. -->
  {@const draftSlugId = untrack(() => params.draftSlugId)}
  {#snippet qv()}
    <QvDraftEditor
      bind:this={qvEditor}
      {draftSlugId}
      settings={params.section === "settings"}
    />
  {/snippet}

  {#snippet comparison()}
    <ComparisonDraftEditor
      bind:this={comparisonEditor}
      {draftSlugId}
      fallback={qv}
      fallbackResolved={qvResolved}
    />
  {/snippet}

  {#snippet gathering()}
    <GatheringDraftEditor
      {draftSlugId}
      settings={params.section === "settings"}
      fallbackResolved={prioritizingResolved}
      fallback={comparison}
    />
  {/snippet}

  <MappingDraftEditor
    {draftSlugId}
    settings={params.section === "settings"}
    fallbackResolved={prioritizingResolved}
    fallback={gathering}
  />
{/key}
