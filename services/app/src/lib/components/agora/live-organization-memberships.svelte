<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { organizationMembershipsQueryOptions } from "#lib/api/organization-roster.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import DirectorySkeleton from "$ui/agora/directory-skeleton.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbarSkeleton from "$ui/shared/collection-toolbar-skeleton.svelte";
  import NavigationRow from "$ui/shared/navigation-row.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { organizationRoleHasCapability } from "../../../../../shared/src/organizationAccess.js";
  import OrganizationDeletion from "./organization-deletion.svelte";
  import {
    membersHref,
    organizationSettingsHref,
    profileHref,
  } from "./organization-links.js";
  import OrganizationMembershipList from "./organization-membership-list.svelte";
  import OrganizationMembershipRole from "./organization-membership-role.svelte";
  import OrganizationUnavailable from "./organization-unavailable.svelte";
  import OrganizationWorkspaceTabs from "./organization-workspace-tabs.svelte";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    organizationSlugId,
    settings = false,
  }: { organizationSlugId?: string; settings?: boolean } = $props();
  const session = getProjectManagementSession();
  const layout = createCollectionLayout("my-organizations");
  const query = createQuery(() =>
    organizationMembershipsQueryOptions({
      client: session.client,
      locale: getDisplayLocale(),
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
    }),
  );
  let list = $state.raw<{
    blocksRefresh(): boolean;
    refreshOptions(): Promise<unknown>;
  }>();
  const refreshBlocked = $derived(list?.blocksRefresh() ?? false);

  function refresh() {
    return Promise.all([
      query.refetch({ cancelRefetch: false }),
      list?.refreshOptions(),
    ]);
  }

  const memberships = $derived(
    session.userId && (!query.isError || isTransientReadFailure(query.error))
      ? query.data
      : undefined,
  );
  const showRetry = $derived(showReadRetry(query) || memberships === null);
  const organization = $derived(
    memberships?.organizations.find(
      (org) => org.organizationSlugId === organizationSlugId,
    ),
  );
  const canDelete = $derived(
    organization &&
      organizationRoleHasCapability({
        role: organization.role,
        capability: "organization_delete",
      }),
  );
  const denied = $derived(
    organizationSlugId &&
      memberships &&
      !showRetry &&
      (!query.isFetching || query.isFetchedAfterMount) &&
      (settings ? !canDelete : !organization),
  );
  const title = $derived(
    settings
      ? m.org_settings()
      : (organization?.name ?? m.app_account_organizations()),
  );
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

{#snippet membershipContent()}
  {#if showRetry}
    <div class="flex flex-wrap items-center gap-3">
      <p role="status">{m.project_create_options_error()}</p>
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
  {#if settings && organizationSlugId && session.userId}
    {#if canDelete && organization}
      <p dir="auto" class="wrap-anywhere">{organization.name}</p>
    {:else if !showRetry && !denied}
      <p class="sr-only" role="status">{m.project_create_options_loading()}</p>
      <Skeleton class="h-14 w-full rounded-xl" />
    {/if}
    {#key `${session.userId}:${organizationSlugId}`}
      <OrganizationDeletion
        {organizationSlugId}
        userId={session.userId}
        allowed={!!canDelete}
      >
        {#snippet unavailable()}
          {#if denied}
            <OrganizationUnavailable
              {organizationSlugId}
              rechecking={query.isFetching}
              mode={organization ? "admin-required" : "check-admin"}
            />
          {/if}
        {/snippet}
      </OrganizationDeletion>
    {/key}
  {:else if organization}
    <div class="flex min-w-0 items-center gap-3">
      <ParticipantCreditMark
        credit={{ name: organization.name, image: organization.imageUrl }}
        size="tile"
      />
      <div class="grid min-w-0 justify-items-start gap-1 wrap-anywhere">
        {#if organization.organizationHandle}
          <bdi dir="ltr">@{organization.organizationHandle}</bdi>
        {/if}
        <OrganizationMembershipRole role={organization.role} />
      </div>
    </div>
    {#if organization.description}
      <p dir="auto" class="wrap-anywhere whitespace-pre-line"
        >{organization.description}</p
      >
    {/if}
    <ul class="rounded-xl border border-sky-lighter bg-sky-white p-1">
      {#if organization.publicProfile}
        <li>
          <NavigationRow
            href={exploreOrganizationHref(
              organization.publicProfile.organizationHandle,
            )}
            title={m.org_view_public()}
          />
        </li>
      {/if}
      <li>
        <NavigationRow
          href={membersHref(organization.organizationSlugId)}
          title={m.org_members()}
        />
      </li>
      {#if organizationRoleHasCapability( { role: organization.role, capability: "organization_manage_profile" } )}
        <li>
          <NavigationRow
            href={profileHref(organization.organizationSlugId)}
            title={m.org_profile()}
          />
        </li>
      {/if}
      {#if canDelete}
        <li>
          <NavigationRow
            href={organizationSettingsHref(organization.organizationSlugId)}
            title={m.org_settings()}
          />
        </li>
      {/if}
    </ul>
  {:else if denied && organizationSlugId}
    <OrganizationUnavailable
      {organizationSlugId}
      rechecking={query.isFetching}
    />
  {:else if !organizationSlugId && memberships && session.client && session.userId}
    {#if memberships.organizations.length}
      {#key session.userId}
        <OrganizationMembershipList
          bind:this={list}
          {layout}
          organizations={memberships.organizations}
          client={session.client}
          userId={session.userId}
          refreshMemberships={() => void query.refetch()}
        />
      {/key}
    {:else if !showRetry}
      <p role="status">{m.org_no_memberships()}</p>
    {/if}
  {:else if !showRetry}
    <p class="sr-only" role="status">{m.project_create_options_loading()}</p>
    {#if organizationSlugId === undefined}
      <CollectionToolbarSkeleton />
      <DirectorySkeleton view="organizations" layout={layout.value} />
    {:else}
      <Skeleton class="h-14 w-full rounded-xl" />
    {/if}
  {/if}
{/snippet}

<div
  class={[
    `
      mx-auto grid w-full min-w-0 grid-cols-1 content-start gap-5 p-4
      md:p-10
    `,
    organizationSlugId && "@container max-w-4xl",
  ]}
>
  {#if !organizationSlugId && session.userId}
    {#key session.userId}
      <OrganizationWorkspaceTabs
        membershipCount={memberships?.organizations.length}
        memberships={membershipContent}
        refreshMemberships={query.isEnabled && !refreshBlocked
          ? refresh
          : undefined}
      />
    {/key}
  {:else}
    {#if !denied}
      <WorkspacePageHeading
        {title}
        parentTitle={settings ? organization?.name : undefined}
        onrefresh={!settings && query.isEnabled ? refresh : undefined}
      />
    {/if}
    {@render membershipContent()}
  {/if}
</div>
