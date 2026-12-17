<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import LiveOrganizationProfileEditor from "$components/agora/live-organization-profile-editor.svelte";
  import { getProjectManagementSession } from "$components/agora/project-management-session.js";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
  const session = getProjectManagementSession();
</script>

<svelte:head><title>{m.org_profile_edit()} · Agora</title></svelte:head>

<div
  class="
    mx-auto w-full max-w-3xl p-4
    md:p-8
    lg:p-10
  "
>
  {#key `${session.userId}:${params.organizationSlug}`}
    <LiveOrganizationProfileEditor
      organizationSlugId={params.organizationSlug}
    />
  {/key}
</div>
