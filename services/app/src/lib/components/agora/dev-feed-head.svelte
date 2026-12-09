<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import { createApiClient } from "#lib/api/create-api-client.js";
  import { feedHeadQueryOptions } from "#lib/api/feed-head-query.js";
  import { browser } from "$app/env";
  import Button from "$ui/shared/button.svelte";

  const configuredOrigin: unknown = import.meta.env.VITE_API_ORIGIN;
  const client = createApiClient({
    apiOrigin: new URL(
      typeof configuredOrigin === "string" && configuredOrigin
        ? configuredOrigin
        : "http://127.0.0.1:8084",
    ),
    fetch: globalThis.fetch,
  });
  const feed = createQuery(() => ({
    ...feedHeadQueryOptions({ client }),
    enabled: browser,
  }));
</script>

<section aria-labelledby="feed-heading" class="space-y-4">
  <h2 id="feed-heading" class="text-xl font-semibold">Newest conversations</h2>

  {#if feed.data !== undefined}
    {#if feed.data.topConversationSlugIdList.length > 0}
      <ol class="list-decimal ps-6">
        {#each feed.data.topConversationSlugIdList as conversationSlugId (conversationSlugId)}
          <li>{conversationSlugId}</li>
        {/each}
      </ol>
    {:else}
      <p>No conversations yet.</p>
    {/if}
  {/if}

  {#if feed.isFetching || feed.isPending}
    <p role="status">
      {feed.data === undefined
        ? "Loading conversations…"
        : "Refreshing conversations…"}
    </p>
  {:else if feed.isError}
    <p role="alert">
      {feed.data === undefined
        ? "Could not load conversations."
        : "Could not refresh conversations. Showing the last result."}
    </p>
  {/if}

  {#if feed.isError || feed.data !== undefined}
    <Button
      variant="outline"
      disabled={feed.isFetching}
      onclick={() => void feed.refetch()}
    >
      {feed.isError ? "Retry" : "Refresh"}
    </Button>
  {/if}
</section>
