<script lang="ts">
  import { browser } from "$app/env";
  import type { ParticipantDestination } from "$logic/agora/participant-paths.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import ParticipantLiveLink from "./participant-live-link.svelte";
  import ParticipantShareActions from "./participant-share-actions.svelte";

  let {
    destination,
    source,
    projectCard = false,
    open,
    onclose,
  }: {
    destination: ParticipantDestination | undefined;
    source: "participant" | "workspace";
    projectCard?: boolean;
    open: boolean;
    onclose: () => void;
  } = $props();
  const { projects: workspace } = getWorkspaceProjects();
  const url = $derived.by(() => {
    if (!browser || !destination) return undefined;
    const href = workspace.participantShareHref({ ...destination, source });
    if (!href?.startsWith("/") || href.startsWith("//")) return undefined;
    const target = new URL(href, location.origin);
    // Share only the resolver's clean same-origin route, never a preview
    // capability or data from the current tab's address.
    return target.origin === location.origin && !target.hash && !target.search
      ? target.href
      : undefined;
  });
</script>

<div class="grid gap-0.5">
  {#if projectCard && destination}
    <ParticipantLiveLink {destination} {source} variant="project-card" />
  {/if}
  {#if url !== undefined || source === "workspace"}
    {#key url}
      <ParticipantShareActions
        {url}
        {open}
        variant={projectCard ? "project-card" : source}
        {onclose}
      />
    {/key}
  {/if}
  {#if !projectCard && destination && (source === "workspace" || !url)}
    <ParticipantLiveLink
      {destination}
      {source}
      variant={source === "workspace" ? "row" : "button"}
    />
  {/if}
</div>
