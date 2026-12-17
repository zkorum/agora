<script lang="ts">
  import type { CreateQueryResult } from "@tanstack/svelte-query";

  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  let {
    query,
    pending,
    message = m.participant_conversation_load_error(),
  }: {
    query: CreateQueryResult;
    pending?: boolean;
    message?: string;
  } = $props();
</script>

{#if showReadRetry(query)}
  <ReadRetry
    {message}
    loading={query.isFetching}
    retry={() => void query.refetch()}
  />
{:else if pending ?? query.isPending}
  <span class="sr-only" role="status"
    >{m.participant_conversation_loading()}</span
  >
  <Skeleton class="h-24 w-full rounded-xl" />
{/if}
