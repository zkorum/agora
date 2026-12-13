<script lang="ts">
  import type { OrganizationDirectoryRows } from "#lib/api/organization-pages.js";
  import * as m from "#lib/paraglide/messages.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { collectionGrid } from "$ui/agora/directory-grid.js";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import CollectionTable from "$ui/shared/collection-table.svelte";
  import Icon from "$ui/shared/icon.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import OrganizationTile from "./organization-tile.svelte";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";

  let {
    organizations,
    layout,
  }: {
    organizations: OrganizationDirectoryRows;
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
    {#each organizations as org (org.organizationSlugId)}
      <tr>
        <td>
          <CollectionPrimaryLink
            href={exploreOrganizationHref(org.organizationHandle)}
          >
            <ParticipantCreditMark
              credit={{ name: org.displayName, image: org.imageUrl }}
              size="compact"
            />
            <bdi>{org.displayName}</bdi>
          </CollectionPrimaryLink>
        </td>
        <td class="tabular-nums"
          >{formatExactAmount(org.projectCount)}
          <AbuseMenu
            target={{
              kind: "organization",
              organizationSlugId: org.organizationSlugId,
              organizationHandle: org.organizationHandle,
              field: "other",
            }}
            displayedText={org.displayName}
          />
        </td>
      </tr>
    {/each}
  </CollectionTable>
{:else}
  <ul class={collectionGrid}>
    {#each organizations as org (org.organizationSlugId)}
      <OrganizationTile
        href={exploreOrganizationHref(org.organizationHandle)}
        name={org.displayName}
        about={org.description}
      >
        {#snippet actions()}
          <AbuseMenu
            target={{
              kind: "organization",
              organizationSlugId: org.organizationSlugId,
              organizationHandle: org.organizationHandle,
              field: "other",
            }}
            displayedText={[org.displayName, org.description].join("\n")}
          />
        {/snippet}
        {#snippet mark()}
          <ParticipantCreditMark
            credit={{ name: org.displayName, image: org.imageUrl }}
            size="tile"
          />
        {/snippet}
        {#snippet footer()}
          <Icon name="folder" size={16} />
          <span class="min-w-0 wrap-anywhere"
            >{m.explore_public_projects()}</span
          >
          <bdi class="ms-auto font-semibold tabular-nums"
            >{formatExactAmount(org.projectCount)}</bdi
          >
        {/snippet}
      </OrganizationTile>
    {/each}
  </ul>
{/if}
