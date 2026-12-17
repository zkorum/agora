<script lang="ts">
  import ExploreOrganization from "$components/agora/explore-organization.svelte";

  import type { PageProps } from "./$types.js";

  let { params, data }: PageProps = $props();
</script>

<ExploreOrganization
  organizationHandle={params.organizationSlug}
  locale={data.locale}
  initial={data.initial}
/>
