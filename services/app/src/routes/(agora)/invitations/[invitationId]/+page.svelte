<script lang="ts">
  import OrganizationInvitationReview from "$components/agora/organization-invitation-review.svelte";

  import type { PageProps } from "./$types.js";
  let { params }: PageProps = $props();
</script>

<OrganizationInvitationReview invitationId={params.invitationId} />
