<script lang="ts">
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";

  import type { Locale } from "#lib/paraglide/runtime.js";
  import { provideProjectManagementSession } from "$components/agora/project-management-session.js";
  import WorkspaceSettings from "$components/agora/workspace-settings.svelte";
  import { createParticipationHistoryScope } from "$state/agora/participation-history.svelte.js";
  import {
    type ParticipantOwner,
    provideParticipantState,
  } from "$state/agora/workspace-projects.svelte.js";
  import type { WorkspaceUser } from "$ui/agora/view-types.js";

  let {
    user,
    dir,
    children: shell,
  }: {
    user: WorkspaceUser | undefined;
    dir: "ltr" | "rtl";
    children: Snippet<
      [
        {
          account: WorkspaceUser | undefined;
          onsettings: (opener: HTMLElement) => void;
        },
      ]
    >;
  } = $props();
  let locale = $derived<Locale>(dir === "rtl" ? "ar" : "en");
  const queryClient = new QueryClient();
  const visitor = {
    userId: undefined,
    accountStatus: "visitor",
  } satisfies ParticipantOwner;
  provideParticipantState({
    owner: () => visitor,
    scope: createParticipationHistoryScope({
      account: () => ({ kind: visitor.accountStatus, workspace: visitor }),
      identityPending: () => false,
    }),
  });
  provideProjectManagementSession({
    client: undefined,
    identityStatus: "ready",
    userId: undefined,
    username: undefined,
    isGuest: false,
    resumeSubscription: false,
    dismissSubscription: () => undefined,
    reportSessionError: (error) => {
      throw error;
    },
  });
</script>

<QueryClientProvider client={queryClient}>
  <WorkspaceSettings
    {dir}
    {locale}
    onLocaleChange={(next: Locale) => (locale = next)}
    deletion={undefined}
  >
    {#snippet children(onsettings: (opener: HTMLElement) => void)}
      {@render shell({
        account: user,
        onsettings,
      })}
    {/snippet}
  </WorkspaceSettings>
</QueryClientProvider>
