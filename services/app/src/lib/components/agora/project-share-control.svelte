<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ShareSettings } from "#lib/api/project-share.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";

  import ManagementSharePopover from "./management-share-popover.svelte";

  let {
    project,
    projectTitle,
    feedback,
    onopen,
  }: {
    project: Extract<ShareSettings, { shareable: true }> | undefined;
    projectTitle: string;
    feedback: Snippet;
    onopen: () => void;
  } = $props();

  let popover = $state.raw<{
    activeSurface(): "menu" | "qr" | undefined;
  }>();
  export function activeSurface() {
    return popover?.activeSurface();
  }

  const address = $derived(
    project &&
      (project.publicSlug ?? projectInvitationAddress(project.projectSlugId)),
  );
</script>

<ManagementSharePopover
  title={projectTitle}
  destination={{ kind: "project", address }}
  bind:this={popover}
  {onopen}
>
  {#snippet children(links: Snippet)}
    {@render feedback()}
    {#if project}
      <div class="grid gap-0.5 p-1 wrap-anywhere">
        {@render links()}
      </div>
    {/if}
  {/snippet}
</ManagementSharePopover>
