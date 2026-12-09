<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { onMount } from "svelte";

  import { createBrowserSessionClient } from "#lib/api/create-browser-session-client.js";
  import { readDeviceLoginStatus } from "#lib/api/read-device-login-status.js";
  import Button from "$ui/shared/button.svelte";

  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });

  const session = createQuery(() => ({
    queryKey: ["dev-session"],
    enabled: false,
    retry: false,
    networkMode: "always",
    queryFn: async ({ signal }) => {
      const origin: unknown = import.meta.env.VITE_API_ORIGIN;
      const audience: unknown = import.meta.env.VITE_BACK_DID;
      const client = createBrowserSessionClient({
        apiOrigin: new URL(
          typeof origin === "string" && origin
            ? origin
            : "http://127.0.0.1:8084",
        ),
        audience:
          typeof audience === "string" && audience
            ? audience
            : "did:web:localhost%3A8084",
        fetch: window.fetch.bind(window),
      });
      const status = await readDeviceLoginStatus({ client, signal });
      if (!status.isKnown) return "Unknown device";
      return status.isLoggedIn
        ? "Known device: signed in"
        : "Known device: signed out";
    },
  }));
</script>

<p>Checking the session creates a device key in this browser if needed.</p>
<Button
  variant="outline"
  disabled={!mounted || session.isFetching}
  onclick={() => void session.refetch()}
>
  {session.isError ? "Retry" : "Check session"}
</Button>
{#if session.isFetching}
  <p role="status">Checking session…</p>
{:else if session.isError}
  <p role="alert">Could not check this browser’s session. Try again.</p>
{:else if session.isSuccess}
  <p role="status">{session.data}</p>
{/if}
