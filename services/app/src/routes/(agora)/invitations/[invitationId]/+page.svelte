<script lang="ts">
  import LiveOrganizationInvitationReview from "$components/agora/live-organization-invitation-review.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
</script>

{#key params.invitationId}
  <LiveOrganizationInvitationReview invitationReference={params.invitationId} />
{/key}
