<script lang="ts">
  import EmailUpdateWorkspace from "$components/agora/email-update-workspace.svelte";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
</script>

<EmailUpdateWorkspace projectSlug={params.projectSlug} view={params.view} />
