<script lang="ts">
  import { untrack } from "svelte";

  import LiveEmailUpdateWorkspace from "$components/agora/live-email-update-workspace.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

{#key params.projectSlugId}
  {@const projectSlugId = untrack(() => params.projectSlugId)}
  <LiveEmailUpdateWorkspace {projectSlugId} view={params.updateSlugId} />
{/key}
