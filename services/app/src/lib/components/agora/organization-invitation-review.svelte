<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";

  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import { membershipHref, roleLabel } from "./organization-links.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { invitationId }: { invitationId: string } = $props();
  const read = getOrganizationWorkspace();
  const workspace = $derived(read());
  const reviewScope = $derived({ workspace, invitationId });
  const invitation = $derived(workspace?.getInvitationReview(invitationId));
  // A decline is a confirmation of the action just taken, not a readable
  // historical invitation when the link is opened again.
  let declined = $state.raw<typeof reviewScope>();
</script>

<svelte:head><title>{m.org_review()} · Agora</title></svelte:head>
<div
  class="
    mx-auto grid w-full max-w-3xl justify-items-start gap-5 p-4
    md:p-10
  "
>
  <WorkspacePageHeading title={m.org_review()} />
  {#if invitation}
    <div class="w-full">
      <Panel title={invitation.organizationName}>
        <div class="grid justify-items-start gap-4">
          {#if invitation.status === "pending"}
            <p class="wrap-anywhere"
              >{m.org_invited_role({ role: roleLabel[invitation.role]() })} ·
              <bdi>{invitation.email}</bdi></p
            >
            <OrganizationInvitationDates
              createdAt={invitation.createdAt}
              expiresAt={invitation.expiresAt}
            />
            <p>{m.org_accept_notice()}</p>
            <div class="flex flex-wrap gap-3">
              <Button
                variant="solid"
                onclick={() =>
                  workspace?.respond({ id: invitationId, accept: true })}
                >{m.org_accept()}</Button
              >
              <Button
                variant="neutral"
                onclick={() => {
                  if (workspace?.respond({ id: invitationId, accept: false }))
                    declined = reviewScope;
                }}>{m.org_decline()}</Button
              >
            </div>
          {:else}
            <p role="status">{m.org_accepted()}</p>
            <Button
              variant="neutral"
              href={membershipHref(invitation.organizationSlug)}
              >{m.org_view()}</Button
            >
          {/if}
        </div>
      </Panel>
    </div>
  {:else if declined === reviewScope}
    <p role="status">{m.org_declined()}</p>
  {:else}
    <p role="status">{m.org_invitation_unavailable()}</p>
  {/if}
</div>
