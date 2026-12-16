<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { exploreHref } from "$logic/agora/participant-paths.js";
  import ProjectPageSkeleton from "$ui/agora/project-page-skeleton.svelte";
  import Button from "$ui/shared/button.svelte";
  import ErrorState from "$ui/shared/error-state.svelte";

  import { manageHref } from "./management-navigation.js";

  let {
    view,
    missing,
    ready,
    failed,
    loading,
    retry,
  }: {
    view: "management" | "participant";
    missing: boolean;
    ready: boolean;
    failed: boolean;
    loading: boolean;
    retry: () => void;
  } = $props();
</script>

{#if ready}
  {#if failed}
    <div class="flex flex-wrap items-center gap-3">
      <p role="status">{m.project_load_error()}</p>
      <Button variant="neutral" size="control" {loading} onclick={retry}>
        {m.project_create_retry()}
      </Button>
    </div>
  {/if}
{:else if missing || failed}
  <ErrorState
    {missing}
    title={missing ? m.project_create_not_found() : m.project_load_error()}
    description={missing
      ? m.error_page_not_found_description()
      : m.error_page_load_description()}
    href={view === "management" ? manageHref() : exploreHref()}
    label={view === "management" ? m.app_nav_projects() : m.app_nav_explore()}
    retry={missing ? undefined : retry}
    {loading}
  />
{:else}
  <ProjectPageSkeleton {view} />
{/if}
