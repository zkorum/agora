<script lang="ts">
  import OrganizationManagement from "$components/agora/organization-management.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
</script>

{#key params.organizationSlug}<OrganizationManagement
    organizationSlug={params.organizationSlug}
  />{/key}
