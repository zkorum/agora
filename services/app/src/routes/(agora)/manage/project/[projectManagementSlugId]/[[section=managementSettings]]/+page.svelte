<script lang="ts">
  import ProjectManagementPage from "$components/agora/project-management-page.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

<ProjectManagementPage
  projectManagementSlugId={params.projectManagementSlugId}
  settingsOpen={params.section === "settings"}
/>
