<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount, tick } from "svelte";

  import {
    ApiRequestError,
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    type OrganizationCreationCheck,
    type OrganizationCreationForm,
    readPendingOrganizationCreation,
    storePendingOrganizationCreation,
    submitOrganizationCreation,
  } from "#lib/api/organization-creation.js";
  import { organizationMembershipsKey } from "#lib/api/organization-management-cache.js";
  import { organizationMembershipsQueryOptions } from "#lib/api/organization-roster.js";
  import {
    type PendingProjectCreation,
    type ProjectCreationApi,
    projectCreationOptions,
    projectCreationOptionsKey,
    readPendingProjectCreation,
    storePendingProjectCreation,
    submitProjectCreation,
  } from "#lib/api/project-creation.js";
  import { projectManagementOverviewOptions } from "#lib/api/project-management-overview.js";
  import { projectManagementQueryKey } from "#lib/api/project-management-query.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import type { ProjectView } from "$ui/agora/view-types.js";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import CollectionReading from "./collection-reading.svelte";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import OrganizationCreateDialog from "./organization-create-dialog.svelte";
  import ProjectCreateDialog from "./project-create-dialog.svelte";
  import {
    getProjectManagementList,
    type ProjectListFilters,
  } from "./project-management-list.js";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const projectManagement = getProjectManagementList();
  const session = getProjectManagementSession();
  const queryClient = useQueryClient();
  const creationVisit = $derived.by(() => {
    const userId = session.userId;
    if (!userId) return undefined;
    const preferredOwner: { organizationSlugId?: string } = {};
    const projectDraft: { refreshOwners?: () => void } = {};
    const organization = $state<{
      check: OrganizationCreationCheck;
      occupiedId?: string;
    }>({ check: "idle" });
    const state = $state({
      createOpen: false,
      projectDraft,
      organizationOpen: false,
      organizationBusy: false,
      pendingOrganization: readPendingOrganizationCreation(userId),
      preferredOwner,
      checking: false,
      unavailable: false,
      pending: readPendingProjectCreation(userId),
    });
    return { userId, state, organization };
  });
  type CreationVisit = NonNullable<typeof creationVisit>;
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function isActive(visit: CreationVisit) {
    return mounted && creationVisit === visit;
  }

  function setPendingOrganization({
    visit,
    pending,
  }: {
    visit: CreationVisit;
    pending: string | undefined;
  }) {
    storePendingOrganizationCreation({ userId: visit.userId, pending });
    if (isActive(visit)) visit.state.pendingOrganization = pending;
  }

  async function returnFromOrganization({
    visit,
    organizationSlugId,
    membershipsFresh,
  }: {
    visit: CreationVisit;
    organizationSlugId: string;
    membershipsFresh: boolean;
  }) {
    if (!isActive(visit)) return;
    setPendingOrganization({ visit, pending: undefined });
    if (!membershipsFresh)
      void queryClient.invalidateQueries({
        queryKey: organizationMembershipsKey(visit.userId),
      });
    const options = {
      queryKey: [projectCreationOptionsKey, visit.userId],
      exact: true,
    };
    await queryClient.cancelQueries(options);
    await queryClient.invalidateQueries({ ...options, refetchType: "none" });
    if (!isActive(visit)) return;
    visit.state.preferredOwner.organizationSlugId = organizationSlugId;
    if (!visit.state.organizationOpen) return;
    visit.state.organizationOpen = false;
    visit.state.createOpen = true;
    const refreshOwners = visit.state.projectDraft.refreshOwners;
    visit.state.projectDraft.refreshOwners = undefined;
    refreshOwners?.();
  }

  async function checkOrganization({
    visit,
    organizationSlugId,
  }: {
    visit: CreationVisit;
    organizationSlugId: string;
  }) {
    const { client } = session;
    if (!client || !isActive(visit)) return;
    visit.organization.check = "idle";
    try {
      const options = organizationMembershipsQueryOptions({
        client,
        getUserId: () => (isActive(visit) ? visit.userId : undefined),
        onSessionError: session.reportSessionError,
      });
      await queryClient.cancelQueries({
        queryKey: options.queryKey,
        exact: true,
      });
      if (!isActive(visit)) return;
      const memberships = await queryClient.query({ ...options, staleTime: 0 });
      if (!isActive(visit)) return;
      if (!memberships) {
        visit.organization.check = "failed";
      } else if (
        memberships.organizations.some(
          (org) => org.organizationSlugId === organizationSlugId,
        )
      ) {
        await returnFromOrganization({
          visit,
          organizationSlugId,
          membershipsFresh: true,
        });
      } else if (visit.organization.occupiedId === organizationSlugId) {
        // The ID is occupied, but the primary confirms no current membership.
        // Retrying it can never create an organization. End this attempt here.
        setPendingOrganization({ visit, pending: undefined });
        visit.organization.check = "unavailable";
      } else {
        // A missing membership does not prove that the write failed. Any
        // explicitly requested retry must use the same unique organization ID.
        visit.organization.check = "retry";
      }
    } catch {
      if (isActive(visit)) visit.organization.check = "failed";
    }
  }

  async function checkPendingOrganization() {
    const visit = creationVisit;
    const organizationSlugId = visit?.state.pendingOrganization;
    if (!visit || !organizationSlugId || visit.state.organizationBusy) return;
    visit.state.organizationBusy = true;
    try {
      await checkOrganization({ visit, organizationSlugId });
    } finally {
      if (isActive(visit)) visit.state.organizationBusy = false;
    }
  }

  async function createOrganization(input: OrganizationCreationForm) {
    const visit = creationVisit;
    const { client } = session;
    if (!visit || !client || visit.state.organizationBusy) return;
    const existing =
      visit.state.pendingOrganization ??
      readPendingOrganizationCreation(visit.userId);
    if (existing && visit.organization.check !== "retry") return;
    const organizationSlugId = existing ?? generateRandomSlugId(16);
    visit.state.organizationBusy = true;
    visit.organization.check = "idle";
    setPendingOrganization({ visit, pending: organizationSlugId });
    try {
      await submitOrganizationCreation({
        client,
        body: { ...input, organizationSlugId },
      });
      await returnFromOrganization({
        visit,
        organizationSlugId,
        membershipsFresh: false,
      });
    } catch (error) {
      if (!isActive(visit)) return;
      if (hasHttpStatus(error, 409) || isUncertainWrite(error)) {
        if (hasHttpStatus(error, 409))
          visit.organization.occupiedId = organizationSlugId;
        await checkOrganization({ visit, organizationSlugId });
      } else {
        if (!existing) setPendingOrganization({ visit, pending: undefined });
        session.reportSessionError(error);
        visit.organization.check = "failed";
      }
    } finally {
      if (isActive(visit)) visit.state.organizationBusy = false;
    }
  }

  async function enterCreatedProject({
    visit,
    pending,
  }: {
    visit: CreationVisit;
    pending: PendingProjectCreation;
  }) {
    if (!isActive(visit)) return;
    const href = managementProjectSlugHref(pending.projectManagementSlugId);
    visit.state.createOpen = false;
    await tick();
    if (!isActive(visit)) return;
    void queryClient.invalidateQueries({
      queryKey: projectManagementQueryKey(visit.userId),
    });
    try {
      await goto(href);
      storePendingProjectCreation({ userId: visit.userId, pending: undefined });
      if (isActive(visit)) visit.state.pending = undefined;
    } catch {
      if (isActive(visit)) visit.state.pending = pending;
    }
  }

  async function checkCreation() {
    const visit = creationVisit;
    const client = session.client;
    const pending = visit?.state.pending;
    if (!client || !visit || !pending || visit.state.checking) return;
    visit.state.checking = true;
    try {
      await queryClient.infiniteQuery({
        ...projectManagementOverviewOptions({
          client,
          getUserId: () => (isActive(visit) ? visit.userId : undefined),
          onSessionError: session.reportSessionError,
          projectManagementSlugId: pending.projectManagementSlugId,
          locale: getLocale(),
        }),
        staleTime: 0,
      });
      await enterCreatedProject({ visit, pending });
    } catch (error) {
      // A missing or inaccessible project is not proof that the write failed.
      // Let the creator explicitly leave this check and start a separate project.
      if (isActive(visit))
        visit.state.unavailable =
          error instanceof ApiRequestError &&
          error.failure.kind === "http" &&
          [403, 404].includes(error.failure.status);
    } finally {
      if (isActive(visit)) visit.state.checking = false;
    }
  }

  async function stopChecking() {
    const visit = creationVisit;
    if (!visit?.state.unavailable || visit.state.checking) return;
    storePendingProjectCreation({ userId: visit.userId, pending: undefined });
    visit.state.pending = undefined;
    visit.state.unavailable = false;
    await tick();
    if (isActive(visit) && !visit.state.createOpen) createOpener?.focus();
  }

  const creationApi = $derived.by(() => {
    const visit = creationVisit;
    const { client } = session;
    if (!visit || !client) return undefined;
    const { userId } = visit;
    return {
      async getCreationOptions() {
        try {
          const options = await queryClient.query(
            projectCreationOptions({ client, userId }),
          );
          if (!isActive(visit)) throw new Error("Session changed");
          if (options === null)
            throw new Error("Project creation options unavailable");
          const preferredOwner = visit.state.preferredOwner.organizationSlugId;
          return {
            organizations: options.organizations.map(
              ({ organizationSlugId, name }) => ({
                value: organizationSlugId,
                label: name,
              }),
            ),
            defaultOwner:
              preferredOwner ?? options.defaultOwnerOrganizationSlugId,
          };
        } catch (error) {
          if (isActive(visit)) session.reportSessionError(error);
          throw error;
        }
      },
      async create(form) {
        if (
          !isActive(visit) ||
          readPendingProjectCreation(userId) ||
          visit.state.pending
        )
          return { success: false, reason: "check" };
        const projectManagementSlugId = generateRandomSlugId(16);
        const pending = { projectManagementSlugId };
        storePendingProjectCreation({ userId, pending });
        try {
          if (
            await submitProjectCreation({
              client,
              projectManagementSlugId,
              form,
            })
          )
            return { success: true, project: { visit, pending } };
        } catch (error) {
          if (!isUncertainWrite(error)) {
            storePendingProjectCreation({ userId, pending: undefined });
            if (isActive(visit)) session.reportSessionError(error);
            throw error;
          }
        }
        if (isActive(visit)) {
          visit.state.pending = pending;
          await checkCreation();
        }
        return { success: false, reason: "check" };
      },
    } satisfies ProjectCreationApi<{
      visit: CreationVisit;
      pending: PendingProjectCreation;
    }>;
  });
  const title = $derived(m.project_create_projects_heading());
  let createOpener = $state<HTMLButtonElement | null>(null);
  let checkButton = $state<HTMLButtonElement | null>(null);
  let organizationReturnFocus: HTMLElement | null = null;
  function openCreation(button: HTMLElement) {
    if (creationVisit?.state.pending) {
      checkButton?.focus();
      return;
    }
    // Navigation from another screen may have replaced its opener.
    const opener =
      button.isConnected && button.getClientRects().length
        ? button
        : createOpener;
    opener?.focus({ preventScroll: true });
    if (creationVisit && creationApi) {
      organizationReturnFocus = opener;
      const { state, userId } = creationVisit;
      state.preferredOwner.organizationSlugId = undefined;
      state.pendingOrganization ??= readPendingOrganizationCreation(userId);
      if (state.pendingOrganization) state.organizationOpen = true;
      else state.createOpen = true;
    } else if (opener) projectManagement.login?.({ opener });
  }

  async function closeOrganization(visit: CreationVisit) {
    visit.state.organizationOpen = false;
    visit.state.projectDraft.refreshOwners = undefined;
    visit.organization.check = "idle";
    await tick();
    if (!isActive(visit)) return;
    const opener = organizationReturnFocus;
    if (opener?.isConnected && opener.getClientRects().length) opener.focus();
    else createOpener?.focus();
  }
  onMount(() => {
    projectManagement.openCreation = openCreation;
    return () => {
      if (projectManagement.openCreation === openCreation)
        projectManagement.openCreation = undefined;
    };
  });
  const accountFilters = $derived(projectManagement.accountFilters);
  let searchInput = $state<HTMLInputElement | null>(null);
  const layout = createCollectionLayout("projects");
  const filters = $derived([
    { value: "all", label: m.resources_filter_all() },
    { value: "listed", label: m.project_workspace_published() },
    { value: "unlisted", label: m.collection_unlisted() },
  ] as const satisfies readonly {
    value: ProjectListFilters["visibility"];
    label: string;
  }[]);
  const normalizedQuery = $derived(
    accountFilters?.query.trim().toLocaleLowerCase(getLocale()) ?? "",
  );
  const namesFormat = $derived(new Intl.ListFormat(getLocale()));
  const projectRows = $derived(
    (projectManagement.projects ?? []).map((project) => ({
      access: project.access,
      translation: project.translation,
      searchTerms: [project.title, ...project.managingOrganizationNames].map(
        (text) => text.toLocaleLowerCase(getLocale()),
      ),
      project: {
        id: project.projectManagementSlugId,
        title: project.title,
        description: project.description ?? "",
        directoryVisibility: project.directoryVisibility,
        organization: namesFormat.format(project.managingOrganizationNames),
        coverImageSrc: project.coverImageUrl,
        conversationCount: project.conversationCount,
      } satisfies ProjectView,
      href: managementProjectSlugHref(project.projectManagementSlugId),
    })),
  );
  const filteredProjects = $derived(
    projectRows.filter(
      (row) =>
        (accountFilters?.access === "all" ||
          row.access === accountFilters?.access) &&
        (accountFilters.visibility === "all" ||
          row.project.directoryVisibility === accountFilters.visibility) &&
        row.searchTerms.some((text) => text.includes(normalizedQuery)),
    ),
  );
</script>

{#snippet projectCardsSkeleton(status: string)}
  <p class="sr-only" role="status">{status}</p>
  <div
    class="
      mt-7 grid grid-cols-2 gap-6
      max-md:grid-cols-1
    "
    aria-hidden="true"
  >
    {#each [1, 2] as placeholder (placeholder)}
      <Skeleton class="min-h-(--project-card-min-height) rounded-xl" />
    {/each}
  </div>
{/snippet}

{#snippet createButton()}
  <Button
    variant="solid"
    size="control"
    bind:ref={createOpener}
    disabled={!creationApi || !!creationVisit?.state.pending}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
      openCreation(event.currentTarget);
    }}><Icon name="plus" size={20} />{m.project_list_create()}</Button
  >
{/snippet}

<svelte:head><title>{title} · Agora</title></svelte:head>
<svelte:window
  ononline={() => {
    if (creationVisit?.state.createOpen && creationVisit.state.pending)
      void checkCreation();
    if (
      creationVisit?.state.organizationOpen &&
      creationVisit.state.pendingOrganization
    )
      void checkPendingOrganization();
  }}
/>

<div
  class="
    flex min-h-full flex-col p-10 [--project-card-min-height:360px]
    max-md:px-4 max-md:py-7
  "
>
  <header
    class="
      flex items-center justify-between gap-4
      max-md:flex-wrap
    "
  >
    <WorkspacePageHeading
      {title}
      count={projectManagement.projects ? projectRows.length : undefined}
    />
    {#if accountFilters && projectRows.length}
      {@render createButton()}
    {/if}
  </header>
  {#if projectManagement.sessionRecovery}
    <div class="mt-6">
      {@render projectManagement.sessionRecovery()}
    </div>
  {:else if session.identityStatus === "checking"}
    {@render projectCardsSkeleton(m.auth_session_checking())}
  {:else if session.identityStatus === "unavailable"}
    <p class="mt-6" role="status">{m.auth_session_error()}</p>
  {:else if !accountFilters}
    <div class="flex min-h-100 flex-1 items-center justify-center">
      <EmptyState
        title={m.project_list_create()}
        description={m.project_list_sign_in_description()}
      >
        {#snippet actions()}
          <Button
            variant="solid"
            size="control"
            bind:ref={createOpener}
            disabled={!projectManagement.login}
            loading={!!createOpener &&
              projectManagement.loginOpener === createOpener}
            onclick={(
              event: MouseEvent & { currentTarget: HTMLButtonElement },
            ) => {
              openCreation(event.currentTarget);
            }}>{m.project_list_create()}</Button
          >
        {/snippet}
      </EmptyState>
    </div>
  {:else}
    {#if creationVisit?.state.pending && !creationVisit.state.createOpen}
      <div class="mt-6 flex flex-wrap items-center gap-3">
        <p role="status">{m.project_create_check_pending()}</p>
        <Button
          variant="neutral"
          bind:ref={checkButton}
          loading={creationVisit.state.checking}
          onclick={checkCreation}>{m.project_create_check_again()}</Button
        >
        {#if creationVisit.state.unavailable}
          <Button
            variant="quiet"
            disabled={creationVisit.state.checking}
            onclick={stopChecking}
          >
            {m.project_create_stop_checking()}
          </Button>
        {/if}
      </div>
    {/if}
    {#if projectManagement.failed}
      <div class="mt-6 flex flex-wrap items-center gap-3">
        <p role="status">{m.project_create_workspace_error()}</p>
        <Button
          variant="neutral"
          loading={projectManagement.fetching}
          onclick={projectManagement.retry}>{m.project_create_retry()}</Button
        >
      </div>
    {/if}
    {#if !projectManagement.projects}
      {#if !projectManagement.failed}
        {@render projectCardsSkeleton(m.project_create_loading())}
      {/if}
    {:else if projectRows.length > 0}
      <div
        class="
          mt-7 mb-6 grid max-w-full gap-4 border-b border-sky-lighter pb-6
        "
      >
        <SegmentedControl
          appearance="filter"
          label={m.project_create_projects_heading()}
          value={accountFilters.access}
          items={[
            { value: "all", label: m.resources_filter_all() },
            { value: "managing", label: m.project_list_managing() },
            { value: "moderating", label: m.project_list_moderating() },
          ]}
          onchange={(value: string) => {
            if (
              value === "all" ||
              value === "managing" ||
              value === "moderating"
            )
              accountFilters.access = value;
          }}
        />
        <CollectionToolbar
          label={m.project_create_search()}
          bind:query={accountFilters.query}
          bind:searchRef={searchInput}
          bind:filter={accountFilters.visibility}
          {filters}
          layout={layout.value}
          onlayoutchange={layout.set}
        />
      </div>
      {#if filteredProjects.length}
        <ProjectCollection
          rows={filteredProjects}
          layout={layout.value}
          creditLabel={m.project_create_owner_heading()}
        >
          {#snippet organization(row: (typeof projectRows)[number])}
            <bdi>{row.project.organization}</bdi>
            {#if row.access === "moderating"}
              · {m.org_moderator()}
            {/if}
          {/snippet}
          {#snippet reading(
            row: (typeof projectRows)[number],
            renderText: CollectionTextSnippet,
          )}
            <CollectionReading
              text={{
                title: row.project.title,
                bodyPlainText: row.project.description,
              }}
              translation={row.translation}
              subject={{
                kind: "managed_project",
                projectManagementSlugId: row.project.id,
              }}
              locale={getDisplayLocale()}
              readScope={JSON.stringify(["managed-list", session.userId])}
              refresh={projectManagement.retry}
              {renderText}
            />
          {/snippet}
        </ProjectCollection>
      {:else}<p class="m-0 text-ink-light" role="status">
          {m.project_create_search_empty()}
        </p>
        <Button
          variant="neutral"
          size="control"
          class="mt-3 self-start"
          onclick={() => {
            accountFilters.query = "";
            accountFilters.visibility = "all";
            accountFilters.access = "all";
            searchInput?.focus();
          }}>{m.history_clear()}</Button
        >
      {/if}
    {:else}
      <div class="flex min-h-100 flex-1 items-center justify-center">
        <EmptyState
          title={m.project_create_empty()}
          description={m.project_create_empty_description()}
        >
          {#snippet actions()}
            {@render createButton()}
          {/snippet}
        </EmptyState>
      </div>
    {/if}
  {/if}
</div>

{#if creationApi && creationVisit}
  {@const { state } = creationVisit}
  {#key creationVisit}
    {#if state.createOpen || state.projectDraft.refreshOwners}
      <ProjectCreateDialog
        api={creationApi}
        oncreated={enterCreatedProject}
        onnoowner={(refreshOwners: () => void) => {
          state.createOpen = false;
          state.projectDraft.refreshOwners = refreshOwners;
          state.organizationOpen = true;
        }}
        recovery={state.pending
          ? {
              checking: state.checking,
              check: checkCreation,
              stop: state.unavailable ? stopChecking : undefined,
            }
          : undefined}
        bind:open={state.createOpen}
      />
    {/if}
    {#if state.organizationOpen}
      <OrganizationCreateDialog
        bind:open={
          () => state.organizationOpen,
          (open) => {
            if (!open) void closeOrganization(creationVisit);
          }
        }
        pending={state.pendingOrganization !== undefined}
        busy={state.organizationBusy}
        check={creationVisit.organization.check}
        oncreate={createOrganization}
        oncheck={checkPendingOrganization}
      />
    {/if}
  {/key}
{/if}
