<script lang="ts">
  import OrganizationManagement from "$components/agora/organization-management.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
</script>

<OrganizationManagement
  organizationSlug={params.organizationSlug}
  section="members"
/>
