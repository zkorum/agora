<script lang="ts">
  import { tick } from "svelte";

  import type { OrganizationWorkspace } from "#lib/api/agora/organization-workspace.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { createCollectionLayout } from "$state/agora/collection-layout.svelte.js";
  import { collectionGrid } from "$ui/agora/directory-grid.js";
  import OrganizationDefaultMenu from "$ui/agora/organization-default-menu.svelte";
  import Button from "$ui/shared/button.svelte";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import CollectionTable from "$ui/shared/collection-table.svelte";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import SearchField from "$ui/shared/search-field.svelte";
  import Tabs from "$ui/shared/tabs.svelte";

  import { exploreMatches } from "./explore-directory.js";
  import OrganizationInvitations from "./organization-invitations.svelte";
  import { membershipHref, roleLabel } from "./organization-links.js";
  import OrganizationTile from "./organization-tile.svelte";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  let { workspace }: { workspace: OrganizationWorkspace } = $props();
  const tab = $derived(
    (page.shallow?.url ?? page.url).searchParams.get("tab") === "invitations"
      ? "invitations"
      : "memberships",
  );
  const tabs = $derived([
    {
      value: "memberships",
      label: m.org_memberships(),
      count: formatExactAmount(workspace.organizations.length),
    },
    {
      value: "invitations",
      label: m.org_invitations_tab(),
      count: formatExactAmount(workspace.incomingInvitations.length),
    },
  ] as const);
  const layout = createCollectionLayout("my-organizations");
  let query = $state("");
  let search = $state.raw<HTMLInputElement | null>(null);
  const batchSize = 24;
  let limit = $state(batchSize);
  function setQuery(next: string) {
    query = next;
    limit = batchSize;
  }
  function selectTab(next: typeof tab) {
    if (next === tab) return;
    setQuery("");
    const url = new URL((page.shallow?.url ?? page.url).href);
    if (next === "invitations") url.searchParams.set("tab", next);
    else url.searchParams.delete("tab");
    void goto(url, {
      shallow: true,
      replace: true,
      persistState: true,
      state: page.state,
    });
  }
  const eligible = $derived(
    new Set(workspace.eligibleOrganizations.map((org) => org.organizationSlug)),
  );
  const matches = $derived(query.trim() ? exploreMatches(query) : undefined);
  const filteredMemberships = $derived(
    matches
      ? workspace.organizations.filter((org) => matches(org.name))
      : workspace.organizations,
  );
  const filteredInvitations = $derived(
    matches
      ? workspace.incomingInvitations.filter((invitation) =>
          matches(invitation.organizationName),
        )
      : workspace.incomingInvitations,
  );
  const count = $derived(
    tab === "invitations"
      ? filteredInvitations.length
      : filteredMemberships.length,
  );
  const visible = $derived(
    filteredMemberships.slice(0, limit).flatMap((org) => {
      const role = workspace.roleFor(org);
      return role
        ? [
            {
              slug: org.organizationSlug,
              name: org.name,
              about: org.description,
              mark: {
                name: org.name,
                image: org.image,
                tone: org.tone,
                logoFile: org.logo,
              },
              role: roleLabel[role](),
            },
          ]
        : [];
    }),
  );
  type Membership = (typeof visible)[number];
  let confirmation = $state("");
  function setPreference(org: Membership) {
    workspace.setPreference(org.slug);
    confirmation = `${m.org_default()}: ${org.name}`;
  }
  async function loadMore(event: MouseEvent & { currentTarget: HTMLElement }) {
    const panel = event.currentTarget.closest('[role="tabpanel"]');
    const firstNewRow = limit;
    limit += batchSize;
    await tick();
    panel?.querySelectorAll<HTMLAnchorElement>("a[href]")[firstNewRow]?.focus();
  }
</script>

{#snippet membershipActions(org: Membership)}
  {#if eligible.has(org.slug) && org.slug !== workspace.defaultOrganizationSlug}
    <OrganizationDefaultMenu
      name={org.name}
      onselect={() => {
        setPreference(org);
      }}
    />
  {/if}
{/snippet}

{#snippet defaultBadge()}
  <span
    class="
      inline-flex max-w-full items-center gap-1.5 rounded-md bg-primary-lightest
      px-2 py-1 text-xs font-medium wrap-anywhere text-primary-dark
    "
  >
    <span aria-hidden="true" class="icon-[lucide--star] size-3.5 shrink-0"
    ></span>
    <span>{m.org_default()}</span>
  </span>
{/snippet}

<Tabs
  value={tab}
  onValueChange={selectTab}
  {tabs}
  label={m.org_mine()}
  rootProps={{ dir: getTextDirection() }}
>
  {#snippet panel(selected)}
    <div
      class="
        grid min-w-0 gap-4 pt-5
        max-sm:[--search-field-width:100%]
      "
    >
      {#if selected === "memberships"}
        <CollectionToolbar
          label={m.explore_search_organizations()}
          bind:query={() => query, setQuery}
          bind:searchRef={search}
          layout={layout.value}
          onlayoutchange={layout.set}
        />
        <span role="status" class="sr-only">{confirmation}</span>
      {:else}
        <SearchField
          label={m.explore_search_organizations()}
          bind:value={() => query, setQuery}
          bind:ref={search}
        />
      {/if}
      <span class="sr-only" role="status"
        >{m.explore_results_shown({
          shown: formatExactAmount(Math.min(count, limit)),
          total: formatExactAmount(count),
        })}</span
      >
      {#if selected === "invitations" && !workspace.incomingInvitations.length}
        <p role="status">{m.org_no_pending()}</p>
      {:else if selected === "memberships" && !workspace.organizations.length}
        <p role="status">{m.org_no_memberships()}</p>
      {:else if !count}
        <div
          class="
            grid justify-items-center gap-3 rounded-xl border border-dashed
            border-sky-lighter p-8 text-center
          "
        >
          <p>{m.explore_no_organizations()}</p>
          <Button
            size="control"
            variant="neutral"
            onclick={() => {
              setQuery("");
              search?.focus();
            }}>{m.plural_clear_search()}</Button
          >
        </div>
      {:else if selected === "invitations"}
        <OrganizationInvitations
          pending={filteredInvitations.slice(0, limit)}
        />
      {:else if layout.value === "list"}
        <CollectionTable
          label={m.org_mine()}
          cellAlignment="baseline"
          columns={[
            { label: m.org_name(), width: "w-3/5" },
            { label: m.org_role() },
          ]}
        >
          {#each visible as org (org.slug)}
            <tr>
              <td>
                <div class="grid justify-items-start gap-1.5">
                  <CollectionPrimaryLink
                    href={membershipHref(org.slug)}
                    label={m.org_open({ name: org.name })}
                  >
                    <ParticipantCreditMark credit={org.mark} size="compact" />
                    <!-- Use the name, not the decorative mark, as the link's first baseline. -->
                    <bdi class="self-baseline">{org.name}</bdi>
                  </CollectionPrimaryLink>
                  {#if org.slug === workspace.defaultOrganizationSlug}{@render defaultBadge()}{/if}
                </div>
              </td>
              <td>
                <div class="flex flex-wrap items-center justify-between gap-1">
                  <span>{org.role}</span>
                  {@render membershipActions(org)}
                </div>
              </td>
            </tr>
          {/each}
        </CollectionTable>
      {:else}
        <ul class={collectionGrid} aria-label={m.org_mine()}>
          {#each visible as org (org.slug)}
            <OrganizationTile
              href={membershipHref(org.slug)}
              name={org.name}
              about={org.about}
              label={m.org_open({ name: org.name })}
            >
              {#snippet mark()}<ParticipantCreditMark
                  credit={org.mark}
                  size="tile"
                />{/snippet}
              {#snippet footer()}
                <span>{m.org_your_role({ role: org.role })}</span>
                {#if org.slug === workspace.defaultOrganizationSlug}{@render defaultBadge()}{/if}
              {/snippet}
              {#snippet actions()}{@render membershipActions(org)}{/snippet}
            </OrganizationTile>
          {/each}
        </ul>
      {/if}
      {#if count > limit}
        <Button
          size="control"
          variant="neutral"
          class="justify-self-center"
          onclick={loadMore}>{m.explore_load_more()}</Button
        >
      {/if}
    </div>
  {/snippet}
</Tabs>
