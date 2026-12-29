<script lang="ts">
  import {
    QueryClient,
    QueryClientProvider,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet } from "svelte";

  import { sessionKey } from "#lib/api/session-context.js";
  import { page } from "$app/state";
  import EmbedLayout from "$components/agora/embed-layout.svelte";
  import WorkspaceLayout from "$components/agora/workspace-layout.svelte";
  import WorkspaceSession from "$components/agora/workspace-session.svelte";
  import { isAccountSettingsUrl } from "$logic/agora/account-settings-url.js";
  import {
    isEmbedRoute,
    isParticipantRoute,
  } from "$logic/agora/participant-paths.js";

  import type { LayoutProps } from "./$types.js";

  let { children: pageContent }: LayoutProps = $props();
  const client = useQueryClient();
  const previewClient = new QueryClient();
  onDestroy(() => {
    client.removeQueries({
      predicate: (query) => query.queryKey[0] !== sessionKey[0],
    });
  });
  const embedded = $derived(isEmbedRoute(page.route.id));
  const preview = $derived(embedded && page.url.searchParams.has("preview"));
  const requiredIdentity = $derived(
    !embedded && isAccountSettingsUrl(page.url)
      ? "registered"
      : page.data.requiredIdentity,
  );
  const keepParticipantMounted = $derived(isParticipantRoute(page.route.id));
</script>

{#snippet workspace()}
  {#key preview ? "preview" : embedded ? "embed" : "workspace"}
    <WorkspaceSession
      {requiredIdentity}
      {keepParticipantMounted}
      {embedded}
      {preview}
    >
      {#snippet children(
        auth,
        signedInUserId,
        participantOwner,
        protectedContent: Snippet | undefined,
      )}
        {#if embedded && page.params.conversationSlugId}
          <EmbedLayout
            {auth}
            {participantOwner}
            {preview}
            conversationSlugId={page.params.conversationSlugId}
          >
            {@render pageContent()}
          </EmbedLayout>
        {:else}
          <WorkspaceLayout {auth} {signedInUserId} {participantOwner}>
            {#if protectedContent}
              {@render protectedContent()}
            {:else}
              {@render pageContent()}
            {/if}
          </WorkspaceLayout>
        {/if}
      {/snippet}
    </WorkspaceSession>
  {/key}
{/snippet}

{#if preview}
  <QueryClientProvider client={previewClient}
    >{@render workspace()}</QueryClientProvider
  >
{:else}
  {@render workspace()}
{/if}
