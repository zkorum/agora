<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";

  import { dev } from "$app/env";
  import DevSession from "$components/agora/dev-session.svelte";
</script>

{#if dev}
  {@const client = new QueryClient()}
  <div lang="en" dir="ltr" class="mx-auto max-w-2xl space-y-6 px-4 py-8">
    <h1 class="text-3xl font-bold">Session</h1>
    <QueryClientProvider {client}>
      <DevSession />
    </QueryClientProvider>
  </div>
{/if}
