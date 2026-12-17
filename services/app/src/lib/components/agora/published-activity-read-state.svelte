<script lang="ts">
  import type { CreateQueryResult } from "@tanstack/svelte-query";

  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import ErrorState from "$ui/shared/error-state.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import ActivityReadFeedback from "./activity-read-feedback.svelte";
  import { manageHref } from "./management-navigation.js";

  let {
    query,
    available,
    background = false,
  }: {
    query: CreateQueryResult;
    // Only a confirmed missing or inaccessible activity is false.
    available: boolean | undefined;
    background?: boolean;
  } = $props();
  const showRetry = $derived(showReadRetry(query));

  function retry() {
    void query.refetch();
  }
</script>

{#if background || available}
  <ActivityReadFeedback
    {query}
    pending={false}
    message={background ? m.conversation_settings_load_error() : undefined}
  />
{:else if showRetry}
  <ErrorState
    title={m.participant_conversation_load_error()}
    description={m.error_page_load_description()}
    {retry}
    loading={query.isFetching}
    href={manageHref()}
    label={m.app_nav_projects()}
  />
{:else if available === false}
  <ErrorState
    missing
    title={m.participant_conversation_not_found()}
    description={m.error_page_not_found_description()}
    href={manageHref()}
    label={m.app_nav_projects()}
  />
{:else}
  <div class="mx-auto grid w-full max-w-3xl gap-4">
    <span class="sr-only" role="status"
      >{m.participant_conversation_loading()}</span
    >
    <Skeleton class="h-9 w-3/4" />
    <Skeleton class="w-5/6" />
    <Skeleton class="h-48 w-full rounded-xl" />
  </div>
{/if}
