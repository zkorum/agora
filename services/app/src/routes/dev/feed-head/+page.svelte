<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";

  import { dev } from "$app/env";
  import FeedHead from "$components/agora/dev-feed-head.svelte";
</script>

{#if dev}
  {@const client = new QueryClient()}
  <div lang="en" dir="ltr" class="mx-auto max-w-2xl space-y-6 px-4 py-8">
    <h1 class="text-3xl font-bold">Feed head</h1>
    <QueryClientProvider {client}>
      <FeedHead />
    </QueryClientProvider>
  </div>
{/if}
