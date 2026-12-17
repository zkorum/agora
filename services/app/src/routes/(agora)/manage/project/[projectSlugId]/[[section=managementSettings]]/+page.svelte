<script lang="ts">
  import ProjectManagementPage from "$components/agora/project-management-page.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

<ProjectManagementPage
  projectSlugId={params.projectSlugId}
  settingsOpen={params.section === "settings"}
/>
