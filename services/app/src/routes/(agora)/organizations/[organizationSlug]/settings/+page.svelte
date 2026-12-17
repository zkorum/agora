<script lang="ts">
  import LiveOrganizationMemberships from "$components/agora/live-organization-memberships.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

<LiveOrganizationMemberships
  organizationSlugId={params.organizationSlug}
  settings
/>
