<script lang="ts">
  import LiveOrganizationRoster from "$components/agora/live-organization-roster.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
</script>

{#key params.organizationSlug}
  <LiveOrganizationRoster organizationSlugId={params.organizationSlug} />
{/key}
