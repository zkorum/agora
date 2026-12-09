<script lang="ts">
  import type { ParticipantProject as ParticipantProjectData } from "#lib/api/agora/participant-project.js";
  import ParticipantProject from "$components/agora/participant-project.svelte";
  import ParticipantProjectLoader from "$components/agora/participant-project-loader.svelte";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
  const { projects: workspace } = getWorkspaceProjects();
</script>

<ParticipantProjectLoader projectSlug={params.projectSlug}>
  {#snippet children(project: ParticipantProjectData)}
    {#key project.projectSlug}
      <ParticipantProject
        {project}
        conversations={workspace.getParticipantConversations(
          project.projectSlug,
        )}
      />
    {/key}
  {/snippet}
</ParticipantProjectLoader>
