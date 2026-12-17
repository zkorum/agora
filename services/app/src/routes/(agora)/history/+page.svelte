<script lang="ts">
  import ParticipationHistory from "$components/agora/participation-history.svelte";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  const workspace = getWorkspaceProjects();
</script>

{#key workspace.participationHistory}<ParticipationHistory />{/key}
