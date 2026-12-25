<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, onMount, tick, untrack } from "svelte";

  import {
    ApiRequestError,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import { readPendingOrganizationCreation } from "#lib/api/organization-creation.js";
  import {
    type PendingProjectCreation,
    type ProjectCreationApi,
    projectCreationOptions,
    readPendingProjectCreation,
    storePendingProjectCreation,
    submitProjectCreation,
  } from "#lib/api/project-creation.js";
  import { projectManagementOverviewOptions } from "#lib/api/project-management-overview.js";
  import { projectManagementQueryKey } from "#lib/api/project-management-query.js";
  import { projectManagementSearchOptions } from "#lib/api/project-management-search.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { goto, snapshot } from "$app/navigation";
  import { navigating } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import ProjectCollection from "$ui/agora/project-collection.svelte";
  import type { ProjectView } from "$ui/agora/view-types.js";
  import WorkspaceCreateButton from "$ui/agora/workspace-create-button.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import EmptyState from "$ui/shared/empty-state.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import SegmentedControl from "$ui/shared/segmented-control.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import { generateRandomSlugId } from "../../../../../shared/src/slugId.js";
  import CollectionReading from "./collection-reading.svelte";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import OrganizationCreateDialog from "./organization-create-dialog.svelte";
  import ProjectCreateDialog from "./project-create-dialog.svelte";
  import {
    getProjectManagementList,
    type ProjectListFilters,
    projectManagementResults,
  } from "./project-management-list.js";
  import ProjectManagementResults from "./project-management-results.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const projectManagement = getProjectManagementList();
  // Remember how this visit began after SvelteKit clears navigating.from.
  const clientNavigation = untrack(() => !!navigating.from);
  const session = getProjectManagementSession();
  const queryClient = useQueryClient();
  const creationVisit = $derived.by(() => {
    const userId = session.userId;
    if (!userId) return undefined;
    const preferredOwner: { organizationSlugId?: string } = {};
    const projectDraft: { refreshOwners?: () => void } = {};
    const state = $state({
      createOpen: false,
      projectDraft,
      organizationOpen: false,
      pendingOrganization: readPendingOrganizationCreation(userId),
      preferredOwner,
      checking: false,
      unavailable: false,
      pending: readPendingProjectCreation(userId),
    });
    return { userId, state };
  });
  type CreationVisit = NonNullable<typeof creationVisit>;
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function isActive(visit: CreationVisit) {
    return mounted && creationVisit === visit;
  }

  function returnFromOrganization(organizationSlugId: string) {
    const visit = creationVisit;
    if (!visit || !isActive(visit) || !visit.state.organizationOpen) return;
    visit.state.preferredOwner.organizationSlugId = organizationSlugId;
    visit.state.organizationOpen = false;
    visit.state.createOpen = true;
    const refreshOwners = visit.state.projectDraft.refreshOwners;
    visit.state.projectDraft.refreshOwners = undefined;
    refreshOwners?.();
  }

  async function enterCreatedProject({
    visit,
    pending,
  }: {
    visit: CreationVisit;
    pending: PendingProjectCreation;
  }) {
    if (!isActive(visit)) return;
    const href = managementProjectSlugHref(pending.projectSlugId);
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
          projectSlugId: pending.projectSlugId,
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
            organizations: options.organizations,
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
        const projectSlugId = generateRandomSlugId();
        const pending = { projectSlugId };
        storePendingProjectCreation({ userId, pending });
        try {
          if (
            await submitProjectCreation({
              client,
              projectSlugId,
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

  async function closeCreation(visit: CreationVisit) {
    visit.state.createOpen = false;
    if (!visit.state.pending) return;
    await tick();
    if (isActive(visit) && !navigating.type) checkButton?.focus();
  }

  async function closeOrganization(visit: CreationVisit) {
    visit.state.organizationOpen = false;
    visit.state.projectDraft.refreshOwners = undefined;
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
  async function updateQuery(query: string) {
    const filters = accountFilters;
    if (!filters) return;
    const main = searchInput?.closest("main");
    filters.query = query;
    if (query.trim()) {
      filters.search ??= { tab: "all", previousTop: main?.scrollTop ?? 0 };
    } else if (filters.search) {
      const { previousTop } = filters.search;
      filters.search = undefined;
      await tick();
      if (main && accountFilters === filters && !filters.query.trim())
        main.scrollTop = previousTop;
    }
  }
  function clearFilters() {
    if (!accountFilters) return;
    accountFilters.visibility = "all";
    accountFilters.access = "all";
    void updateQuery("");
    searchInput?.focus({ preventScroll: true });
  }
  const projects = $derived(projectManagement.projects ?? []);
  const filteredProjects = $derived(
    projects.filter(
      (project) =>
        (accountFilters?.access === "all" ||
          project.access === accountFilters?.access) &&
        (accountFilters.visibility === "all" ||
          project.directoryVisibility === accountFilters.visibility),
    ),
  );
  const searchEnabled = $derived(
    !!accountFilters?.search && filteredProjects.length > 0,
  );
  const searchOptions = $derived(
    projectManagementSearchOptions({
      client: session.client,
      getUserId: () => (searchEnabled ? session.userId : undefined),
      onSessionError: session.reportSessionError,
      locale: getDisplayLocale(),
    }),
  );
  const search = createQuery(() => ({
    ...searchOptions,
    enabled: searchEnabled,
  }));
  let restoring = $state<string>();
  snapshot({
    id: "project-management-search",
    capture() {
      const view = accountFilters?.search;
      const main = searchInput?.closest("main");
      const link = document.activeElement;
      if (
        !view ||
        !(link instanceof HTMLAnchorElement) ||
        !main?.contains(link)
      )
        return;
      const token = crypto.randomUUID();
      view.opener = { token, href: link.href, top: main.scrollTop };
      return token;
    },
    restore(token: string | undefined) {
      restoring = token;
    },
  });
  function restoreResult(node: HTMLElement) {
    const view = accountFilters?.search;
    if (!view?.opener) return;
    const { opener } = view;
    if (restoring !== opener.token || !projectManagement.projects) return;
    const waitingForResults =
      view.tab !== "projects" && searchEnabled && search.isPending;
    const frame = requestAnimationFrame(() => {
      const main = node.closest("main");
      const link = Array.from(node.querySelectorAll("a")).find(
        (anchor) => anchor.href === opener.href,
      );
      if (!link && waitingForResults) return;
      if (
        main &&
        link &&
        (document.activeElement === document.body ||
          document.activeElement === main ||
          document.activeElement === link)
      ) {
        main.scrollTop = opener.top;
        link.focus({ preventScroll: true });
      }
      restoring = undefined;
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
  const results = $derived(
    projectManagementResults({
      projects: filteredProjects,
      conversations:
        searchEnabled &&
        (!search.isError || isTransientReadFailure(search.error)) &&
        search.data === queryClient.getQueryData(searchOptions.queryKey)
          ? (search.data?.conversations ?? [])
          : [],
      query: accountFilters?.query ?? "",
      locale: getLocale(),
    }),
  );
  async function refresh() {
    await Promise.all([
      projectManagement.retry(),
      searchEnabled ? search.refetch({ cancelRefetch: false }) : undefined,
    ]);
  }
  const namesFormat = $derived(new Intl.ListFormat(getLocale()));
  const projectRows = $derived(
    filteredProjects.map((project) => ({
      access: project.access,
      translation: project.translation,
      project: {
        id: project.projectSlugId,
        title: project.title,
        description: project.description ?? "",
        directoryVisibility: project.directoryVisibility,
        organization: namesFormat.format(project.managingOrganizationNames),
        coverImageSrc: project.coverImageUrl,
        bannerGradient: project.bannerGradient,
        conversationCount: project.conversationCount,
      } satisfies ProjectView,
      href: managementProjectSlugHref(project.projectSlugId),
    })),
  );
</script>

{#snippet loading()}
  <div class="flex min-h-100 flex-1 items-center justify-center">
    <LoadingStatus
      label={m.project_create_loading()}
      delayMs={clientNavigation || projectManagement.rechecking ? 200 : 0}
    />
  </div>
{/snippet}

{#snippet createButton()}
  <WorkspaceCreateButton
    label={m.project_list_create()}
    mobile={projects.length
      ? { label: m.project_list_create_short() }
      : undefined}
    bind:ref={createOpener}
    disabled={!creationApi || !!creationVisit?.state.pending}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
      openCreation(event.currentTarget);
    }}
  />
{/snippet}

<svelte:head><title>{title} · Agora</title></svelte:head>
<svelte:window
  ononline={() => {
    if (creationVisit?.state.createOpen && creationVisit.state.pending)
      void checkCreation();
  }}
/>

<div
  {@attach restoreResult}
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
      count={projectManagement.projects?.length}
      onrefresh={accountFilters ? refresh : undefined}
    />
    {#if accountFilters && projects.length}
      {@render createButton()}
    {/if}
  </header>
  {#if projectManagement.sessionRecovery}
    <div class="mt-6">
      {@render projectManagement.sessionRecovery()}
    </div>
  {:else if session.identityStatus === "checking"}
    {@render loading()}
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
    {#if projectManagement.showRetry}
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
      {#if !projectManagement.showRetry}
        {@render loading()}
      {/if}
    {:else if projects.length > 0}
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
          label={m.history_search()}
          bind:query={() => accountFilters.query, updateQuery}
          hideLayout={!!accountFilters.search}
          bind:searchRef={searchInput}
          bind:filter={accountFilters.visibility}
          {filters}
          layout={layout.value}
          onlayoutchange={layout.set}
        />
      </div>
      {#if accountFilters.search}
        <ProjectManagementResults
          rows={results}
          bind:tab={accountFilters.search.tab}
          pending={searchEnabled && search.isPending}
          fetching={search.isFetching}
          retry={searchEnabled && showReadRetry(search)
            ? () => search.refetch({ cancelRefetch: false })
            : undefined}
          onclear={clearFilters}
        />
      {:else if projectRows.length}
        <ProjectCollection
          rows={projectRows}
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
                projectSlugId: row.project.id,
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
          onclick={clearFilters}>{m.history_clear()}</Button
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
        onnoowner={({
          refreshOwners,
          opener,
        }: {
          refreshOwners: () => void;
          opener?: HTMLElement;
        }) => {
          if (opener) organizationReturnFocus = opener;
          else state.createOpen = false;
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
        bind:open={
          () => state.createOpen,
          (open) => {
            if (!open) void closeCreation(creationVisit);
          }
        }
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
        userId={creationVisit.userId}
        bind:pending={state.pendingOrganization}
        projectPrerequisite
        oncreated={returnFromOrganization}
      />
    {/if}
  {/key}
{/if}
