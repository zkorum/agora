<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import LiveOrganizationProfileEditor from "$components/agora/live-organization-profile-editor.svelte";
  import OrganizationHandleEditor from "$components/agora/organization-handle-editor.svelte";
  import { getProjectManagementSession } from "$components/agora/project-management-session.js";
  import WorkspacePageHeading from "$components/agora/workspace-page-heading.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
  const session = getProjectManagementSession();
</script>

<svelte:head><title>{m.org_profile_edit()} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid w-full max-w-3xl gap-5 p-4
    md:p-10
  "
>
  <WorkspacePageHeading title={m.org_profile_edit()} />
  {#key `${session.userId}:${params.organizationSlug}`}
    <LiveOrganizationProfileEditor
      organizationSlugId={params.organizationSlug}
    />
    <OrganizationHandleEditor organizationSlugId={params.organizationSlug} />
  {/key}
</div>
