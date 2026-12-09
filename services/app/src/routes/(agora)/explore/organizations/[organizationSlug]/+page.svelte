<script lang="ts">
  import ExploreOrganization from "$components/agora/explore-organization.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

<ExploreOrganization organizationSlug={params.organizationSlug} />
