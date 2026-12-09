<script lang="ts">
  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import ParticipantActivity from "$components/agora/participant-activity.svelte";
  import ParticipantProjectLoader from "$components/agora/participant-project-loader.svelte";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
  const { projects: workspace } = getWorkspaceProjects();
</script>

<ParticipantProjectLoader projectSlug={params.projectSlug}>
  {#snippet children(project: ParticipantProject)}
    {@const conversation = workspace.getParticipantConversation(params)}
    {#if conversation}
      {#key `${project.projectSlug}/${conversation.id}`}
        <ParticipantActivity {project} {conversation} />
      {/key}
    {:else}
      <p class="p-6" role="status">{m.participant_conversation_not_found()}</p>
    {/if}
  {/snippet}
</ParticipantProjectLoader>
