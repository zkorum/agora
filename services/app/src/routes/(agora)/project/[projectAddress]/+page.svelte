<script lang="ts">
  import LiveParticipantProject from "$components/agora/live-participant-project.svelte";

  import type { PageProps } from "./$types.js";

  let { params, data }: PageProps = $props();
</script>

{#key `${data.locale}/${params.projectAddress}`}
  <LiveParticipantProject
    projectAddress={params.projectAddress}
    locale={data.locale}
    initial={data.initial}
  />
{/key}
