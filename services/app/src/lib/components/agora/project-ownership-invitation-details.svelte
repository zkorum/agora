<script lang="ts">
  import type { ProjectOwnershipInvitation } from "#lib/api/project-ownership.js";
  import * as m from "#lib/paraglide/messages.js";

  import OrganizationIdentity from "./organization-identity.svelte";
  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";

  let {
    invitation,
  }: {
    invitation: ProjectOwnershipInvitation;
  } = $props();
</script>

<dl class="flex flex-wrap gap-x-8 gap-y-3">
  <div class="grid min-w-0 gap-1">
    <dt class="text-sm text-ink-light"
      >{m.project_ownership_sending_organization()}</dt
    >
    <dd><OrganizationIdentity organization={invitation.sender} /></dd>
  </div>
  {#if invitation.recipientKind === "organization"}
    <div class="grid min-w-0 gap-1">
      <dt class="text-sm text-ink-light"
        >{m.project_ownership_target_organization()}</dt
      >
      <dd><OrganizationIdentity organization={invitation.recipient} /></dd>
    </div>
  {/if}
</dl>
<OrganizationInvitationDates
  createdAt={Date.parse(invitation.createdAt)}
  expiresAt={Date.parse(invitation.expiresAt)}
/>
{#if invitation.recipientKind === "email"}
  <p>{m.project_ownership_choose_owner()}</p>
{/if}
