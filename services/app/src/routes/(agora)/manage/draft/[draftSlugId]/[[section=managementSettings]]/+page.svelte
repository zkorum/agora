<script lang="ts">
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

{#snippet qv()}
  <QvDraftEditor
    bind:this={qvEditor}
    draftSlugId={params.draftSlugId}
    settings={params.section === "settings"}
  />
{/snippet}

{#snippet comparison()}
  <ComparisonDraftEditor
    bind:this={comparisonEditor}
    draftSlugId={params.draftSlugId}
    fallback={qv}
    fallbackResolved={qvResolved}
  />
{/snippet}

{#snippet gathering()}
  <GatheringDraftEditor
    draftSlugId={params.draftSlugId}
    settings={params.section === "settings"}
    fallbackResolved={prioritizingResolved}
    fallback={comparison}
  />
{/snippet}

{#key `${session.userId}:${params.draftSlugId}:${params.section ?? ""}`}
  <MappingDraftEditor
    draftSlugId={params.draftSlugId}
    settings={params.section === "settings"}
    fallbackResolved={prioritizingResolved}
    fallback={gathering}
  />
{/key}
