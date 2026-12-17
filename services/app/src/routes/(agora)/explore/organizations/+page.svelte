<script lang="ts">
  import OrganizationPage from "$components/agora/explore-organization.svelte";

  import type { PageProps } from "./$types.js";
  let { data }: PageProps = $props();
</script>

<OrganizationPage locale={data.locale} initial={data.initial} />
