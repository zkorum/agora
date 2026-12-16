<script lang="ts">
  import type { PostApiV1ProjectManagementOwnershipIncomingResponse } from "#lib/api/generated/types.gen.js";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { projectOwnershipOfferHref } from "./organization-links.js";
  import ProjectOwnershipInvitationDetails from "./project-ownership-invitation-details.svelte";

  let {
    invitations,
    failed,
    fetching,
    retry,
  }: {
    invitations:
      PostApiV1ProjectManagementOwnershipIncomingResponse | undefined;
    failed: boolean;
    fetching: boolean;
    retry: () => void;
  } = $props();
</script>

<section class="grid grid-cols-1 gap-3 wrap-anywhere">
  <h2 class="text-lg font-semibold">{m.org_invitations_for_organizations()}</h2>
  <p class="text-sm text-ink-light">{m.project_ownership_invitations()}</p>
  {#if failed}
    <div class="flex flex-wrap items-center gap-2">
      <p role="status">{m.authoring_action_failed()}</p>
      <Button
        variant="neutral"
        size="control"
        loading={fetching}
        onclick={retry}>{m.auth_retry()}</Button
      >
    </div>
  {:else if !invitations}
    <div role="progressbar" aria-label={m.project_ownership_invitations()}>
      <Skeleton class="h-20 w-full rounded-xl" />
    </div>
  {/if}
  {#if invitations?.length}
    <ul class="grid gap-3">
      {#each invitations as invitation (invitation.invitationSlugId)}
        <li
          class="
            grid grid-cols-1 justify-items-start gap-3 rounded-xl border
            border-sky-lighter p-4
          "
        >
          <h3 dir="auto" class="font-semibold">{invitation.projectTitle}</h3>
          <ProjectOwnershipInvitationDetails {invitation} />
          <Button
            variant="neutral"
            size="control"
            class="max-w-full"
            href={projectOwnershipOfferHref(invitation.invitationSlugId)}
          >
            <span class="whitespace-normal">{m.project_ownership_review()}</span
            >
          </Button>
        </li>
      {/each}
    </ul>
  {:else if invitations && !failed}
    <p role="status">{m.project_ownership_no_pending()}</p>
  {/if}
</section>
