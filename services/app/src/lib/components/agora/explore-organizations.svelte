<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { collectionGrid } from "$ui/agora/directory-grid.js";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import CollectionTable from "$ui/shared/collection-table.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import type { ExploreOrganizationRow } from "./explore-directory.js";
  import OrganizationTile from "./organization-tile.svelte";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  let {
    organizations,
    layout,
  }: {
    organizations: readonly ExploreOrganizationRow[];
    layout: "grid" | "list";
  } = $props();
</script>

{#if layout === "list"}
  <CollectionTable
    label={m.explore_organizations()}
    columns={[
      { label: m.project_create_credit_name(), width: "w-2/3" },
      { label: m.explore_public_projects() },
    ]}
  >
    {#each organizations as org (org.organizationSlug)}
      <tr>
        <td>
          <CollectionPrimaryLink
            href={exploreOrganizationHref(org.organizationSlug)}
          >
            <ParticipantCreditMark credit={org} size="compact" />
            <bdi>{org.name}</bdi>
          </CollectionPrimaryLink>
        </td>
        <td class="tabular-nums">{formatExactAmount(org.projects.length)}</td>
      </tr>
    {/each}
  </CollectionTable>
{:else}
  <ul class={collectionGrid}>
    {#each organizations as org (org.organizationSlug)}
      <OrganizationTile
        href={exploreOrganizationHref(org.organizationSlug)}
        name={org.name}
        about={org.about}
      >
        {#snippet mark()}
          <ParticipantCreditMark credit={org} size="tile" />
        {/snippet}
        {#snippet footer()}
          <Icon name="folder" size={16} />
          <span class="min-w-0 wrap-anywhere"
            >{m.explore_public_projects()}</span
          >
          <bdi class="ms-auto font-semibold tabular-nums"
            >{formatExactAmount(org.projects.length)}</bdi
          >
        {/snippet}
      </OrganizationTile>
    {/each}
  </ul>
{/if}
