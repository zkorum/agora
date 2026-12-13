<script lang="ts">
  import ParticipantCatalog from "$components/agora/participant-catalog.svelte";

  import type { PageProps } from "./$types.js";
  let { data }: PageProps = $props();
</script>

<ParticipantCatalog shelf="active" initialProjects={data.initialProjects} />
