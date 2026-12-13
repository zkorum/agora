<script lang="ts">
  import LiveEmailUpdateWorkspace from "$components/agora/live-email-update-workspace.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

<LiveEmailUpdateWorkspace
  projectManagementSlugId={params.projectManagementSlugId}
  view={params.updateSlugId}
/>
