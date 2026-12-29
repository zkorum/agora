<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import {
    projectRoleOptions,
    projectVisibilityOptions,
  } from "$components/agora/project-list-options.js";
  import type { ProjectListFilters } from "$components/agora/project-management-list.js";
  import { collectionFilter } from "$ui/shared/collection-filter.js";
  import CollectionToolbar from "$ui/shared/collection-toolbar.svelte";
  import type { CollectionToolbarProps } from "$ui/shared/view-types.js";

  let {
    layout: initialLayout,
    role: initialRole,
    visibility: initialVisibility,
    criteria,
    ...args
  }: Pick<CollectionToolbarProps, "layout" | "query" | "dir" | "hideLayout"> & {
    role: ProjectListFilters["access"];
    visibility: ProjectListFilters["visibility"];
    criteria: "both" | "role" | "none";
  } = $props();

  let layout = $derived(initialLayout);
  let role = $derived(initialRole);
  let visibility = $derived(initialVisibility);
  const filters = $derived.by(() => {
    if (criteria === "none") return [];
    const roleFilter = collectionFilter({
      ...projectRoleOptions(),
      value: role,
      onchange: (next) => {
        role = next;
      },
    });
    if (criteria === "role") return [roleFilter];
    return [
      roleFilter,
      collectionFilter({
        ...projectVisibilityOptions(),
        value: visibility,
        onchange: (next) => {
          visibility = next;
        },
      }),
    ];
  });
</script>

<CollectionToolbar
  {...args}
  label={m.history_search()}
  {layout}
  {filters}
  onlayoutchange={(next: CollectionToolbarProps["layout"]) => {
    layout = next;
  }}
/>
