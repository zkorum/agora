<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";

  import { ApiRequestError } from "#lib/api/api-request-error.js";
  import type { OrganizationMemberships } from "#lib/api/organization-roster.js";
  import { projectCreationOptions } from "#lib/api/project-creation.js";
  import {
    projectOwnerPreferenceOptions,
    saveProjectOwnerPreference,
  } from "#lib/api/project-owner-preference.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import type { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import { collectionGrid } from "$ui/agora/directory-grid.js";
  import OrganizationDefaultBadge from "$ui/agora/organization-default-badge.svelte";
  import OrganizationDefaultMenu from "$ui/agora/organization-default-menu.svelte";
  import Button from "$ui/shared/button.svelte";
  import { collectionFilter } from "$ui/shared/collection-filter.js";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import CollectionTable from "$ui/shared/collection-table.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";

  import { organizationRoleHasCapability } from "../../../../../shared/src/organizationAccess.js";
  import { membershipHref, roleLabel } from "./organization-links.js";
  import OrganizationLogo from "./organization-logo.svelte";
  import OrganizationMembershipRole from "./organization-membership-role.svelte";
  import OrganizationTile from "./organization-tile.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    layout,
    organizations,
    client,
    userId,
    refreshMemberships,
  }: {
    layout: ReturnType<typeof createCollectionLayout>;
    organizations: OrganizationMemberships;
    client: NonNullable<
      ReturnType<typeof getProjectManagementSession>["client"]
    >;
    userId: string;
    refreshMemberships: () => void;
  } = $props();
  const cache = useQueryClient();
  const session = getProjectManagementSession();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const isActive = () => mounted && session.userId === userId;
  type Membership = OrganizationMemberships[number];
  type Filter = Membership["role"] | "all";
  const roleItems = $derived([
    { value: "all", label: m.org_all_roles() },
    { value: "admin", label: roleLabel.admin() },
    { value: "manager", label: roleLabel.manager() },
    { value: "moderator", label: roleLabel.moderator() },
  ] as const);
  const batchSize = 24;
  let search = $state.raw<HTMLInputElement | null>(null);
  let query = $state("");
  let filter = $state<Filter>("all");
  let limit = $state(batchSize);

  function setQuery(next: string) {
    query = next;
    limit = batchSize;
  }
  function setFilter(next: Filter) {
    filter = next;
    limit = batchSize;
  }
  const needle = $derived(
    query.trim().normalize().toLocaleLowerCase(getLocale()),
  );
  const handleNeedle = $derived(needle.replace(/^@/u, ""));
  const matches = $derived(
    organizations.filter(
      (org) =>
        (filter === "all" || org.role === filter) &&
        (org.name.normalize().toLocaleLowerCase(getLocale()).includes(needle) ||
          org.organizationHandle?.toLowerCase().includes(handleNeedle)),
    ),
  );
  const visible = $derived(matches.slice(0, limit));

  async function loadMore() {
    const first = matches.at(limit);
    if (!first) return;
    limit += batchSize;
    await tick();
    const href = membershipHref(first.organizationSlugId);
    search
      ?.closest('[role="tabpanel"]')
      ?.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)
      ?.focus();
  }

  // Kit persists snapshots to sessionStorage. Keep private search text in the
  // same account-scoped memory cache as the rows, not in history or the URL.
  interface View {
    query: string;
    filter: Filter;
    limit: number;
    top: number;
  }
  const viewKey = (id: string) => ["organization-membership-view", userId, id];
  snapshot({
    id: "organization-membership-view",
    capture: () => {
      const id = crypto.randomUUID();
      const top = search?.closest("main")?.scrollTop ?? 0;
      cache.getQueryCache().build<View>(cache, {
        queryKey: viewKey(id),
        meta: { privateResultsUserId: userId },
        initialData: { query, filter, limit, top },
      });
      return id;
    },
    restore: (id: string) => {
      const saved = cache.getQueryData<View>(viewKey(id));
      if (!saved) return;
      query = saved.query;
      filter = saved.filter;
      limit = saved.limit;
      void restoreScroll(saved.top);
    },
  });
  async function restoreScroll(top: number) {
    // The workspace can restore before the additional batches are rendered.
    await tick();
    const main = search?.closest("main");
    if (main && isActive()) main.scrollTop = top;
  }

  const options = createQuery(() => ({
    ...projectCreationOptions({
      client,
      userId,
      onError(error) {
        if (isActive()) session.reportSessionError(error);
      },
    }),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  }));
  const available = $derived(
    !options.isError || isTransientReadFailure(options.error)
      ? options.data
      : undefined,
  );
  const eligible = $derived.by(() => {
    // Either read can observe a role change before the other one refreshes.
    const options = new Set(
      available?.organizations.map((org) => org.organizationSlugId),
    );
    return new Set(
      organizations
        .filter(
          (org) =>
            options.has(org.organizationSlugId) &&
            organizationRoleHasCapability({
              role: org.role,
              capability: "project_create",
            }),
        )
        .map((org) => org.organizationSlugId),
    );
  });
  const defaultOwner = $derived(
    organizations.find(
      (org) =>
        org.organizationSlugId === available?.defaultOwnerOrganizationSlugId &&
        eligible.has(org.organizationSlugId),
    ),
  );

  type Progress =
    | {
        kind: "saving" | "checking" | "unconfirmed";
        organizationSlugId: string;
      }
    | { kind: "idle" | "failed" }
    | { kind: "confirmed"; organizationSlugId: string };
  let progress = $state<Progress>({ kind: "idle" });
  const busy = $derived(
    progress.kind === "saving" ||
      progress.kind === "checking" ||
      progress.kind === "unconfirmed",
  );

  export function blocksRefresh() {
    return busy;
  }

  export function refreshOptions() {
    return options.refetch({ cancelRefetch: false });
  }

  async function confirmed(organizationSlugId: string) {
    const read = projectCreationOptions({ client, userId });
    await cache.cancelQueries({ queryKey: read.queryKey, exact: true });
    if (!isActive()) return;
    cache.setQueryData(read.queryKey, (current) =>
      current?.organizations.some(
        (org) => org.organizationSlugId === organizationSlugId,
      )
        ? { ...current, defaultOwnerOrganizationSlugId: organizationSlugId }
        : current,
    );
    progress = { kind: "confirmed", organizationSlugId };
    void options.refetch();
  }

  async function check(organizationSlugId: string) {
    progress = { kind: "checking", organizationSlugId };
    try {
      const saved = await cache.query(
        projectOwnerPreferenceOptions({ client, userId }),
      );
      if (!isActive()) return;
      if (saved.preferredOrganizationSlugId === organizationSlugId) {
        await confirmed(organizationSlugId);
      } else {
        progress = { kind: "failed" };
        refreshMemberships();
        void options.refetch();
      }
    } catch (error) {
      if (!isActive()) return;
      session.reportSessionError(error);
      progress = { kind: "unconfirmed", organizationSlugId };
    }
  }

  async function choose(organizationSlugId: string) {
    if (
      busy ||
      options.isError ||
      !eligible.has(organizationSlugId) ||
      !isActive()
    )
      return;
    progress = { kind: "saving", organizationSlugId };
    try {
      const outcome = await saveProjectOwnerPreference({
        client,
        organizationSlugId,
      });
      if (!isActive()) return;
      if (outcome === "check") {
        await check(organizationSlugId);
        return;
      }
      await confirmed(organizationSlugId);
    } catch (error) {
      if (!isActive()) return;
      session.reportSessionError(error);
      progress = { kind: "failed" };
      if (error instanceof ApiRequestError && error.failure.kind === "http") {
        if (error.failure.status === 401 || error.failure.status === 403) {
          const { queryKey } = projectCreationOptions({ client, userId });
          await cache.cancelQueries({ queryKey, exact: true });
          if (!isActive()) return;
          cache.setQueryData(queryKey, null);
        }
        refreshMemberships();
        void options.refetch();
      }
    }
  }
</script>

{#snippet membershipActions(org: Membership)}
  {#if eligible.has(org.organizationSlugId) && defaultOwner?.organizationSlugId !== org.organizationSlugId}
    <OrganizationDefaultMenu
      name={org.name}
      disabled={busy || options.isError}
      onselect={() => void choose(org.organizationSlugId)}
    />
  {/if}
{/snippet}

<CollectionToolbar
  label={m.project_ownership_search()}
  bind:query={() => query, setQuery}
  bind:searchRef={search}
  filters={[
    collectionFilter({
      label: m.collection_my_role(),
      items: roleItems,
      value: filter,
      onchange: setFilter,
    }),
  ]}
  layout={layout.value}
  onlayoutchange={layout.set}
/>
{#if showReadRetry(options) || options.data === null}
  <div class="flex flex-wrap items-center gap-3">
    <p role="status">{m.org_default_load_error()}</p>
    <Button
      size="control"
      variant="neutral"
      loading={options.isFetching}
      disabled={busy}
      onclick={() => void refreshOptions()}>{m.auth_retry()}</Button
    >
  </div>
{/if}
<div role="status" aria-live="polite" class="empty:hidden">
  {#if progress.kind === "saving"}{m.project_workspace_settings_saving()}
  {:else if progress.kind === "checking" || progress.kind === "unconfirmed"}
    {m.org_default_unconfirmed()}
    <Button
      size="control"
      variant="neutral"
      loading={progress.kind === "checking"}
      onclick={() => {
        if (progress.kind === "unconfirmed")
          void check(progress.organizationSlugId);
      }}>{m.project_create_check_again()}</Button
    >
  {:else if progress.kind === "failed"}{m.org_default_not_saved()}
  {:else if progress.kind === "confirmed" && defaultOwner?.organizationSlugId === progress.organizationSlugId}
    <span class="sr-only">{m.org_default()}: {defaultOwner.name}</span>
  {:else if options.isPending}<span class="sr-only"
      >{m.project_create_options_loading()}</span
    >
  {/if}
</div>

<span role="status" class="sr-only">
  {m.explore_results_shown({
    shown: formatExactAmount(visible.length),
    total: formatExactAmount(matches.length),
  })}
</span>
{#if !matches.length}
  <div
    class="
      grid justify-items-center gap-3 rounded-xl border border-dashed
      border-sky-lighter p-8 text-center
    "
  >
    <p role="status">{m.history_no_matches()}</p>
    <Button
      size="control"
      variant="neutral"
      onclick={() => {
        setQuery("");
        setFilter("all");
        search?.focus();
      }}>{m.history_clear()}</Button
    >
  </div>
{:else if layout.value === "list"}
  <CollectionTable
    label={m.org_mine()}
    stackWhenNarrow
    columns={[{ label: m.org_name(), width: "w-3/5" }, { label: m.org_role() }]}
  >
    {#each visible as org (org.organizationSlugId)}
      <tr>
        <td>
          <div class="grid justify-items-start gap-1.5">
            <CollectionPrimaryLink
              href={membershipHref(org.organizationSlugId)}
              label={m.org_open({ name: org.name })}
            >
              <OrganizationLogo
                name={org.name}
                image={org.imageUrl}
                size="compact"
              />
              <span class="grid min-w-0 justify-items-start gap-1">
                <bdi>{org.name}</bdi>
                {#if org.organizationHandle}
                  <bdi dir="ltr" class="font-normal text-ink-light"
                    >@{org.organizationHandle}</bdi
                  >
                {/if}
              </span>
            </CollectionPrimaryLink>
            {#if org.description}
              <bdi class="line-clamp-2 text-ink-light">{org.description}</bdi>
            {/if}
            {#if defaultOwner?.organizationSlugId === org.organizationSlugId}
              <OrganizationDefaultBadge />
            {/if}
          </div>
        </td>
        <td>
          <div class="flex flex-wrap items-center justify-between gap-1">
            <OrganizationMembershipRole role={org.role} />
            {@render membershipActions(org)}
          </div>
        </td>
      </tr>
    {/each}
  </CollectionTable>
{:else}
  <ul class={collectionGrid} aria-label={m.org_mine()}>
    {#each visible as org (org.organizationSlugId)}
      <OrganizationTile
        href={membershipHref(org.organizationSlugId)}
        name={org.name}
        about={org.description}
        label={m.org_open({ name: org.name })}
      >
        {#snippet mark()}<OrganizationLogo
            name={org.name}
            image={org.imageUrl}
            size="large"
          />{/snippet}
        {#snippet footer()}
          {#if org.organizationHandle}
            <bdi dir="ltr" class="wrap-anywhere text-ink-light"
              >@{org.organizationHandle}</bdi
            >
          {/if}
          <OrganizationMembershipRole role={org.role} />
          {#if defaultOwner?.organizationSlugId === org.organizationSlugId}
            <OrganizationDefaultBadge />
          {/if}
        {/snippet}
        {#snippet actions()}{@render membershipActions(org)}{/snippet}
      </OrganizationTile>
    {/each}
  </ul>
{/if}
{#if matches.length > limit}
  <Button
    size="control"
    variant="neutral"
    class="justify-self-center"
    onclick={loadMore}>{m.explore_load_more()}</Button
  >
{/if}
