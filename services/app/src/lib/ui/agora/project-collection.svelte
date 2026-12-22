<script
  lang="ts"
  generics="Row extends { project: ProjectView; href: string | undefined }"
>
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import AnimatedAmount from "$ui/shared/animated-amount.svelte";
  import CollectionPrimaryLink from "$ui/shared/collection-primary-link.svelte";
  import CollectionTable from "$ui/shared/collection-table.svelte";
  import type { CollectionTextSnippet } from "$ui/shared/view-types.js";

  import { collectionGrid } from "./directory-grid.js";
  import ProjectCard from "./project-card.svelte";
  import ProjectUnlistedLabel from "./project-unlisted-label.svelte";
  import type { ProjectView } from "./view-types.js";

  let props: {
    rows: readonly Row[];
    layout: "grid" | "list";
    creditLabel: string;
    compact?: boolean;
    organization: Snippet<[Row]>;
    details?: Snippet<[Row]>;
    reading?: Snippet<[Row, CollectionTextSnippet]>;
    listColumn?: { label: string; content: Snippet<[Row]> };
  } = $props();
  const showCredits = $derived(
    props.rows.some((row) => row.project.organization.trim()),
  );
  const widths = $derived(
    showCredits && props.details && !props.listColumn
      ? { credits: "w-[38%]", details: "w-[29%]" }
      : {
          credits: props.listColumn ? "w-1/5" : "w-1/4",
          details: props.details ? "w-1/3" : "w-1/6",
        },
  );
</script>

{#if props.layout === "list"}
  <CollectionTable
    label={m.app_nav_projects()}
    stackWhenNarrow
    columns={[
      { label: m.collection_project() },
      ...(showCredits
        ? [{ label: props.creditLabel, width: widths.credits }]
        : []),
      {
        label: props.details
          ? m.project_workspace_details()
          : m.project_create_conversations(),
        width: widths.details,
      },
      ...(props.listColumn
        ? [{ label: props.listColumn.label, width: "w-1/4" }]
        : []),
    ]}
  >
    {#snippet children(narrowLabel: Snippet<[string]>)}
      {#each props.rows as row (row.project.id)}
        {@const hasCredit = Boolean(row.project.organization.trim())}
        <tr>
          <td>
            {#snippet text(title: string, description?: string)}
              <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {#if row.href}<CollectionPrimaryLink href={row.href}
                    ><bdi class="line-clamp-2">{title}</bdi
                    ></CollectionPrimaryLink
                  >{:else}<bdi>{title}</bdi>{/if}
                {#if row.project.directoryVisibility === "unlisted"}<ProjectUnlistedLabel
                  />{/if}
              </div>
              {#if description}<p
                  dir="auto"
                  class="line-clamp-2 wrap-anywhere text-ink-light"
                  >{description}</p
                >{/if}
            {/snippet}
            {#if props.reading}{@render props.reading(
                row,
                text,
              )}{:else}{@render text(
                row.project.title,
                row.project.description,
              )}{/if}
          </td>
          {#if showCredits}
            <td class={{ "@max-3xl/collection:sr-only": !hasCredit }}>
              {#if hasCredit}<div
                  class="
                    flex min-w-0 flex-wrap items-center gap-2 wrap-anywhere
                  ">{@render props.organization(row)}</div
                >{/if}
            </td>
          {/if}
          <td class="tabular-nums">
            {#if props.details}{@render props.details(row)}{:else}
              {@render narrowLabel(m.project_create_conversations())}
              <AnimatedAmount amount={row.project.conversationCount} />
            {/if}
          </td>
          {#if props.listColumn}<td>{@render props.listColumn.content(row)}</td
            >{/if}
        </tr>
      {/each}
    {/snippet}
  </CollectionTable>
{:else}
  <div class={collectionGrid}>
    {#each props.rows as row (row.project.id)}
      {#snippet rowDetails()}{@render props.details?.(row)}{/snippet}
      {#snippet rowOrganization()}{@render props.organization(row)}{/snippet}
      {#snippet rowReading(
        text: CollectionTextSnippet,
      )}{@render props.reading?.(row, text)}{/snippet}
      <ProjectCard
        project={row.project}
        href={row.href}
        compact={props.compact}
        reading={props.reading && rowReading}
        details={props.details && rowDetails}
        organization={row.project.organization.trim()
          ? rowOrganization
          : undefined}
      />
    {/each}
  </div>
{/if}
