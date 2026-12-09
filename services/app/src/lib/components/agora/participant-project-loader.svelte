<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import ProjectWorkspaceStatus from "./project-workspace-status.svelte";

  let {
    projectSlug,
    children,
  }: {
    projectSlug: string;
    children: Snippet<[ParticipantProject]>;
  } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const project = $derived(workspace.getParticipantProject(projectSlug));
</script>

{#if workspace.status.kind !== "ready"}
  <div class="p-6"><ProjectWorkspaceStatus {workspace} /></div>
{:else if project}
  {@render children(project)}
{:else}
  <p class="p-6" role="status">{m.project_create_not_found()}</p>
{/if}
