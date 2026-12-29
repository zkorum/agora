<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { receivedOrganizationInvitationsOptions } from "#lib/api/organization-invitation-review.js";
  import {
    incomingProjectOwnershipOptions,
    visibleOwnershipData,
  } from "#lib/api/project-ownership.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { observeWorkspaceStickyRow } from "$ui/agora/workspace-action-placement.js";
  import Button from "$ui/shared/button.svelte";
  import { observePinnedHeight } from "$ui/shared/observe-pinned-height.js";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import Tabs from "$ui/shared/tabs.svelte";

  import LiveProjectOwnershipInvitations from "./live-project-ownership-invitations.svelte";
  import OrganizationCreateAction from "./organization-create-action.svelte";
  import OrganizationInvitationDates from "./organization-invitation-dates.svelte";
  import {
    organizationInvitationHref,
    profileHref,
    roleLabel,
  } from "./organization-links.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    membershipCount,
    memberships,
    refreshMemberships,
  }: {
    membershipCount: number | undefined;
    memberships: Snippet;
    refreshMemberships: (() => Promise<unknown>) | undefined;
  } = $props();

  const session = getProjectManagementSession();
  const received = createQuery(() =>
    receivedOrganizationInvitationsOptions({
      session,
      locale: getDisplayLocale(),
    }),
  );
  const personal = $derived(
    session.userId &&
      (!received.isError || isTransientReadFailure(received.error))
      ? received.data?.invitations
      : undefined,
  );
  const ownership = createQuery(() =>
    incomingProjectOwnershipOptions({ session, locale: getDisplayLocale() }),
  );
  const invitations = $derived(
    visibleOwnershipData({ query: ownership, userId: session.userId }),
  );
  const tab = $derived(
    page.url.searchParams.get("tab") === "invitations"
      ? "invitations"
      : "memberships",
  );
  const tabs = $derived([
    {
      value: "memberships",
      label: m.org_mine(),
      count:
        membershipCount === undefined
          ? undefined
          : formatExactAmount(membershipCount),
    },
    {
      value: "invitations",
      label: m.org_invitations_tab(),
      count:
        personal &&
        invitations &&
        formatExactAmount(personal.length + invitations.length),
    },
  ] as const);

  let pinnedHeight = $state(0);
  const observePinning = observePinnedHeight(
    (height) => (pinnedHeight = height),
  );
  let retainMemberships = $state(false);

  const invitationQueries = $derived(
    [received, ownership].filter((query) => query.isEnabled),
  );
  const onrefresh = $derived(
    tab === "memberships"
      ? refreshMemberships
      : invitationQueries.length
        ? refreshInvitations
        : undefined,
  );
  function refreshInvitations() {
    return Promise.all(
      invitationQueries.map((query) => query.refetch({ cancelRefetch: false })),
    );
  }

  function selectTab(next: typeof tab) {
    if (next === tab) return;
    const url = new URL(page.url.href);
    if (next === "invitations") {
      retainMemberships = true;
      url.searchParams.set("tab", next);
    } else url.searchParams.delete("tab");
    void goto(url, { replace: true, reset: false, state: page.state });
  }
</script>

<WorkspacePageHeading title={m.app_account_organizations()} {onrefresh} />
<Tabs
  value={tab}
  {tabs}
  label={m.app_account_organizations()}
  rootProps={{ dir: getTextDirection() }}
  onValueChange={selectTab}
  keepMounted={retainMemberships ? ["memberships"] : []}
>
  {#snippet layout(list: Snippet, panels: Snippet)}
    <div
      data-workspace-sticky
      {@attach pinnedHeight > 0 && observeWorkspaceStickyRow}
      {@attach observePinning}
      class={[
        `
          flex flex-wrap items-center justify-end gap-x-3 border-b
          border-sky-lighter bg-sky-off-white
        `,
        pinnedHeight > 0 && "sticky top-0 z-10",
      ]}
    >
      <div
        class="
          -mb-px grid min-w-0 flex-auto grid-cols-1
          md:min-h-14
          max-sm:**:[[role=tab]]:px-1.5
          max-sm:**:[[role=tablist]]:px-0
        "
      >
        {@render list()}
      </div>
      {#if session.userId && session.client}
        <OrganizationCreateAction
          userId={session.userId}
          toolbar
          oncreated={(organizationSlugId: string) =>
            void goto(profileHref(organizationSlugId))}
        />
      {/if}
    </div>
    <div
      class="
        @container
        [&_:is(a,button,input,[tabindex])]:scroll-mt-[calc(var(--tab-bar-height)+0.5rem)]
      "
      style:--tab-bar-height={`${pinnedHeight}px`}
    >
      {@render panels()}
    </div>
  {/snippet}
  {#snippet panel(selected)}
    <div class="grid min-w-0 grid-cols-1 gap-5 pt-5">
      {#if selected === "memberships"}
        {@render memberships()}
      {:else}
        <section class="grid grid-cols-1 gap-3 wrap-anywhere">
          <h2 class="text-lg font-semibold">{m.org_invitations_for_you()}</h2>
          {#if showReadRetry(received) || received.data === null}
            <div class="flex flex-wrap items-center gap-2">
              <p role="status">{m.authoring_action_failed()}</p>
              <Button
                variant="neutral"
                size="control"
                loading={received.isFetching}
                onclick={() => void received.refetch({ cancelRefetch: false })}
                >{m.auth_retry()}</Button
              >
            </div>
          {:else if !personal}
            <div role="progressbar" aria-label={m.org_invitations_for_you()}>
              <Skeleton class="h-20 w-full rounded-xl" />
            </div>
          {/if}
          {#if personal?.length}
            <ul class="grid gap-3">
              {#each personal as invitation (invitation.invitationSlugId)}
                <li
                  class="
                    grid justify-items-start gap-2 rounded-xl border
                    border-sky-lighter p-4
                  "
                >
                  <h3 dir="auto" class="font-semibold"
                    >{invitation.organizationName}</h3
                  >
                  <p
                    >{m.org_invited_role({
                      role: roleLabel[invitation.role](),
                    })}</p
                  >
                  <OrganizationInvitationDates
                    createdAt={Date.parse(invitation.createdAt)}
                    expiresAt={Date.parse(invitation.expiresAt)}
                  />
                  <Button
                    variant="neutral"
                    size="control"
                    class="max-w-full"
                    href={organizationInvitationHref(
                      invitation.invitationSlugId,
                    )}
                  >
                    <span class="whitespace-normal">{m.org_review()}</span>
                  </Button>
                </li>
              {/each}
            </ul>
          {:else if personal && !received.isError}
            <p role="status">{m.org_no_pending()}</p>
          {/if}
        </section>
        <LiveProjectOwnershipInvitations
          {invitations}
          failed={showReadRetry(ownership)}
          fetching={ownership.isFetching}
          retry={() => void ownership.refetch({ cancelRefetch: false })}
        />
      {/if}
    </div>
  {/snippet}
</Tabs>
