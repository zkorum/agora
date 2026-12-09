<script lang="ts">
  import type { OrganizationWorkspace } from "#lib/api/agora/organization-workspace.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import { invitationHref, roleLabel } from "./organization-links.js";

  let { pending }: { pending: OrganizationWorkspace["incomingInvitations"] } =
    $props();
  const id = $props.id();
</script>

<ul
  aria-label={m.org_invitations()}
  class="
    divide-y divide-sky-lighter rounded-xl border border-sky-lighter
    bg-sky-white
  "
>
  {#each pending as invitation (invitation.id)}
    <li class="flex flex-wrap items-center justify-between gap-3 p-4">
      <div class="grid min-w-0 gap-1">
        <p
          id={`${id}-${invitation.id}`}
          dir="auto"
          class="font-semibold wrap-anywhere">{invitation.organizationName}</p
        >
        <p class="text-sm text-ink-light">
          {m.org_invited_role({ role: roleLabel[invitation.role]() })}
        </p>
        <OrganizationInvitationDates
          createdAt={invitation.createdAt}
          expiresAt={invitation.expiresAt}
        />
      </div>
      <Button
        aria-describedby={`${id}-${invitation.id}`}
        size="control"
        variant="neutral"
        href={invitationHref(invitation.id)}>{m.org_review()}</Button
      >
    </li>
  {/each}
</ul>
