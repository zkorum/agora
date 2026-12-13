<script lang="ts">
  import LiveProjectOwnershipReview from "$components/agora/live-project-ownership-review.svelte";
  import { getProjectManagementSession } from "$components/agora/project-management-session.js";

  import type { PageProps } from "./$types.js";

  let { params }: PageProps = $props();
  const session = getProjectManagementSession();
</script>

{#key params.offerId}
  {#key session.userId}
    <LiveProjectOwnershipReview invitationSlugId={params.offerId} />
  {/key}
{/key}
