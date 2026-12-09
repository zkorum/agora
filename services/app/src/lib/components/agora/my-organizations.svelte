<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";

  import OrganizationCollections from "./organization-collections.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const read = getOrganizationWorkspace();
  const workspace = $derived(read());
</script>

<svelte:head><title>{m.org_mine()} · Agora</title></svelte:head>
<div
  class="
    @container grid min-w-0 grid-cols-1 content-start gap-6 p-4
    md:p-10
  "
>
  <WorkspacePageHeading title={m.org_mine()} />
  {#if workspace}
    {#key workspace}<OrganizationCollections {workspace} />{/key}
  {:else}
    <p role="status">{m.org_unavailable()}</p>
  {/if}
</div>
