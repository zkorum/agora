<script lang="ts">
  import { getProjectManagementSession } from "$components/agora/project-management-session.js";
  import PublishedActivityPage from "$components/agora/published-activity-page.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
  const session = getProjectManagementSession();
</script>

{#key `${session.userId}:${params.conversationSlugId}`}
  <PublishedActivityPage
    conversationSlugId={params.conversationSlugId}
    section={params.section}
  />
{/key}
