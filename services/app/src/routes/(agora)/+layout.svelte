<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import { page } from "$app/state";
  import EmbedLayout from "$components/agora/embed-layout.svelte";
  import WorkspaceLayout from "$components/agora/workspace-layout.svelte";
  import WorkspaceSession from "$components/agora/workspace-session.svelte";
  import { isAccountSettingsUrl } from "$logic/agora/account-settings-url.js";
  import { isEmbedRoute } from "$logic/agora/participant-paths.js";

  import type { LayoutProps } from "./$types.js";

  let { children: pageContent }: LayoutProps = $props();
  const client = new QueryClient();
  const embedded = $derived(isEmbedRoute(page.route.id));
  const preview = $derived(embedded && page.url.searchParams.has("preview"));
  const requiredIdentity = $derived(
    !embedded && isAccountSettingsUrl(page.url)
      ? "registered"
      : page.data.requiredIdentity,
  );
  const keepParticipantActivityMounted = $derived(
    embedded ||
      page.route.id === "/(agora)/conversation/[conversationSlugId]" ||
      page.route.id ===
        "/(agora)/project/[projectAddress]/conversation/[conversationSlugId]",
  );
</script>

<QueryClientProvider {client}>
  {#key preview ? "preview" : embedded ? "embed" : "workspace"}
    <WorkspaceSession
      {requiredIdentity}
      {keepParticipantActivityMounted}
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
</QueryClientProvider>
