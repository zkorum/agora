<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

  import type { PostApiV1OrganizationMembershipsListResponse } from "#lib/api/generated/types.gen.js";
  import {
    clearOrganizationProfileAccess,
    organizationMembershipsKey,
  } from "#lib/api/organization-management-cache.js";
  import { reconcileOrganizationProjectAccess } from "#lib/api/organization-project-access.js";
  import {
    organizationPendingInvitationsQueryOptions,
    type OrganizationRoster,
    organizationRosterQueryOptions,
  } from "#lib/api/organization-roster.js";
  import { projectManagementListKey } from "#lib/api/project-management-cache.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { goto } from "$app/navigation";
  import { navigating } from "$app/state";
  import Button from "$ui/shared/button.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import type { OrganizationRole } from "../../../../../shared/src/organizationAccess.js";
  import LiveOrganizationRosterActions from "./live-organization-roster-actions.svelte";
  import { organizationsHref, roleLabel } from "./organization-links.js";
  import OrganizationUnavailable from "./organization-unavailable.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  type RosterMember = OrganizationRoster["members"][number];

  let { organizationSlugId }: { organizationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const options = $derived(organizationRosterQueryOptions(scope()));
  function scope() {
    return {
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      organizationSlugId,
    };
  }
  const query = createQuery(() => options);
  const roster = $derived(
    session.userId &&
      query.data === cache.getQueryData(options.queryKey) &&
      (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const pendingOptions = $derived(
    organizationPendingInvitationsQueryOptions({
      ...scope(),
      client: roster?.viewerRole === "admin" ? session.client : undefined,
    }),
  );
  const pendingQuery = createQuery(() => pendingOptions);
  const pending = $derived(
    roster?.viewerRole === "admin" &&
      pendingQuery.data === cache.getQueryData(pendingOptions.queryKey) &&
      (pendingQuery.data === null ||
        !pendingQuery.isError ||
        isTransientReadFailure(pendingQuery.error))
      ? pendingQuery.data
      : undefined,
  );
  let actions = $state.raw<{ blocksRefresh(): boolean }>();
  const refreshBlocked = $derived(actions?.blocksRefresh() ?? false);
  const failed = $derived(showReadRetry(query));
  const denied = $derived(
    roster === null &&
      query.isSuccess &&
      (!query.isFetching || query.isFetchedAfterMount),
  );

  function refresh() {
    return Promise.all([
      query.refetch({ cancelRefetch: false }),
      pendingQuery.isEnabled && pendingQuery.refetch({ cancelRefetch: false }),
    ]);
  }

  let active = true;
  onDestroy(() => {
    active = false;
  });
  let selfRoleSavedFor = $state<string>();

  function recheckSelfAccess({
    userId,
    organizationSlugId: expectedOrganizationSlugId,
    role,
  }: {
    userId: string;
    organizationSlugId: string;
    role?: OrganizationRole;
  }) {
    if (
      session.userId !== userId ||
      organizationSlugId !== expectedOrganizationSlugId
    )
      return;
    const membership = { queryKey: organizationMembershipsKey(userId) };
    void cache.cancelQueries(membership);
    if (role === undefined) {
      // On an unclear self-update, stale management rights are unsafe.
      void cache.resetQueries(membership);
    } else {
      const previousRole = cache
        .getQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
          membership,
        )
        .flatMap(([, data]) => data?.organizations ?? [])
        .find(
          (organization) =>
            organization.organizationSlugId === organizationSlugId,
        )?.role;
      cache.setQueriesData<PostApiV1OrganizationMembershipsListResponse | null>(
        membership,
        (previous) =>
          previous && {
            organizations: previous.organizations.map((organization) =>
              organization.organizationSlugId === organizationSlugId
                ? { ...organization, role }
                : organization,
            ),
          },
      );
      void cache.invalidateQueries(membership);
      if (
        (role === "admin" && previousRole !== "admin") ||
        (role === "manager" && previousRole === "moderator")
      ) {
        void cache.invalidateQueries({
          queryKey: [projectManagementListKey, userId],
        });
      }
      if (active) selfRoleSavedFor = userId;
    }

    reconcileOrganizationProjectAccess({
      cache,
      userId,
      organizationSlugId,
      role,
    });
  }

  function clearAfterDenial({
    userId,
    organizationSlugId: expectedOrganizationSlugId,
    left = false,
  }: {
    userId: string;
    organizationSlugId: string;
    left?: boolean;
  }) {
    if (
      !active ||
      session.userId !== userId ||
      organizationSlugId !== expectedOrganizationSlugId
    )
      return;
    const rosterFilter = { queryKey: options.queryKey, exact: true };
    const pendingFilter = { queryKey: pendingOptions.queryKey, exact: true };
    void cache.cancelQueries(pendingFilter);
    cache.setQueryData(pendingFilter.queryKey, null);
    if (left) {
      void cache.cancelQueries(rosterFilter);
      cache.setQueryData(rosterFilter.queryKey, null);
    } else void cache.resetQueries(rosterFilter);
    clearOrganizationProfileAccess({
      cache,
      userId,
      unavailable: (id) => id === organizationSlugId,
    });
    recheckSelfAccess({ userId, organizationSlugId });
    if (left && navigating.type === null) {
      showSuccessToast({ id: "organization-left", message: m.org_left() });
      void goto(organizationsHref(), { replace: true });
    }
  }
</script>

{#snippet members(
  current: OrganizationRoster,
  control: Snippet<[RosterMember]> | undefined,
)}
  <Panel description={m.org_roster_hint()}>
    <ul aria-label={m.org_members()} class="divide-y divide-sky-lighter">
      {#each current.members as member (member.username)}
        <li class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div class="min-w-0 wrap-anywhere">
            <p class="font-semibold">
              <bdi>@{member.username}</bdi>
              {#if member.isViewer}
                · {m.org_you()}{/if}
            </p>
            {#if member.email}
              <p><bdi>{member.email}</bdi></p>
            {/if}
          </div>
          {#if control}
            {@render control(member)}
          {:else}
            <p class="text-end">{roleLabel[member.role]()}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </Panel>
{/snippet}

<svelte:head><title>{m.org_members()} · Agora</title></svelte:head>

<div
  class="
    mx-auto grid w-full max-w-4xl gap-5 p-4
    md:p-10
  "
>
  {#if !denied}
    <div class="grid min-w-0 gap-1">
      {#if roster}
        <bdi class="text-sm wrap-anywhere text-ink-light">{roster.name}</bdi>
      {/if}
      <WorkspacePageHeading
        title={m.org_members()}
        parentTitle={roster?.name}
        onrefresh={query.isEnabled && !refreshBlocked ? refresh : undefined}
      />
    </div>
  {/if}
  {#if failed}
    <div class="flex flex-wrap items-center gap-3">
      <p role="status">{m.org_roster_load_error()}</p>
      <Button
        variant="neutral"
        size="control"
        loading={query.isFetching}
        disabled={refreshBlocked}
        onclick={() => void query.refetch({ cancelRefetch: false })}
        >{m.auth_retry()}</Button
      >
    </div>
  {/if}
  {#if roster}
    {#if session.userId && selfRoleSavedFor === session.userId}
      <p role="status">{m.org_role_saved()}</p>
    {/if}
    {#if roster.viewerRole === "admin" && pending !== null && session.userId}
      {#key `${session.userId}:${organizationSlugId}`}
        <LiveOrganizationRosterActions
          bind:this={actions}
          {roster}
          userId={session.userId}
          {pending}
          pendingFailed={showReadRetry(pendingQuery)}
          pendingLoading={pendingQuery.isFetching}
          {recheckSelfAccess}
          onleft={(scope: { userId: string; organizationSlugId: string }) => {
            clearAfterDenial({ ...scope, left: true });
          }}
          ondenied={clearAfterDenial}
        >
          {#snippet children(control: Snippet<[RosterMember]>)}
            {@render members(roster, control)}
          {/snippet}
        </LiveOrganizationRosterActions>
      {/key}
    {:else}
      {@render members(roster, undefined)}
      {#if roster.viewerRole === "admin"}
        <Panel title={m.org_pending()}>
          <div class="flex flex-wrap items-center gap-3">
            <p role="status">{m.org_pending_load_error()}</p>
            <Button
              variant="neutral"
              size="control"
              loading={pendingQuery.isFetching}
              onclick={() =>
                void pendingQuery.refetch({ cancelRefetch: false })}
              >{m.auth_retry()}</Button
            >
          </div>
        </Panel>
      {/if}
    {/if}
  {:else if denied}
    <OrganizationUnavailable
      {organizationSlugId}
      rechecking={query.isFetching}
    />
  {:else if !failed}
    <p class="sr-only" role="status">{m.project_create_options_loading()}</p>
    <div aria-hidden="true" class="grid gap-3">
      <Skeleton class="h-14 w-full rounded-xl" />
      <Skeleton class="h-14 w-full rounded-xl" />
    </div>
  {/if}
</div>
