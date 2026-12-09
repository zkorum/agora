<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";

  import { page } from "$app/state";
  import WorkspaceLayout from "$components/agora/workspace-layout.svelte";
  import WorkspaceSession from "$components/agora/workspace-session.svelte";
  import { isAccountSettingsUrl } from "$logic/agora/account-settings-url.js";

  import type { LayoutProps } from "./$types.js";

  let { children: pageContent }: LayoutProps = $props();
  const client = new QueryClient();
  const requiredIdentity = $derived(
    isAccountSettingsUrl(page.url) &&
      page.data.requiredIdentity !== "registered"
      ? "workspace-account"
      : page.data.requiredIdentity,
  );
</script>

<QueryClientProvider {client}>
  <WorkspaceSession {requiredIdentity}>
    {#snippet children(auth, signedInUserId, participantOwner)}
      <WorkspaceLayout {auth} {signedInUserId} {participantOwner}>
        {@render pageContent()}
      </WorkspaceLayout>
    {/snippet}
  </WorkspaceSession>
</QueryClientProvider>
