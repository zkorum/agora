<script lang="ts">
  import { createQuery, skipToken } from "@tanstack/svelte-query";
  import { onMount, type Snippet } from "svelte";

  import type { activeSessionOptions } from "#lib/api/active-session.js";
  import { mayHaveBrowserDevice } from "#lib/api/browser-device-presence.js";
  import { getSessionClient, sessionKey } from "#lib/api/session-context.js";

  import { provideLandingSession } from "./landing-session-context.js";

  let { children }: { children: Snippet } = $props();
  const clientFor = getSessionClient();
  let initialLookupPending = $state(true);
  let options = $state.raw<ReturnType<typeof activeSessionOptions>>();
  const session = createQuery(
    () => options ?? { queryKey: sessionKey, queryFn: skipToken },
  );
  provideLandingSession({
    get registered() {
      if (
        session.isPending &&
        session.errorUpdateCount === 0 &&
        (initialLookupPending || options)
      )
        return undefined;
      return session.data?.kind === "signed-in";
    },
  });

  let disposed = false;
  const isDisposed = () => disposed;
  let checking = false;
  async function discoverSession() {
    if (options || checking) return;
    checking = true;
    try {
      if (session.data?.kind !== "signed-in" && !(await mayHaveBrowserDevice()))
        return;
      if (isDisposed()) return;
      const api = await import("#lib/api/active-session.js");
      if (isDisposed()) return;
      const client = clientFor(api.createConfiguredSessionClient);
      if (client) options = api.activeSessionOptions({ client });
    } catch {
      return;
    } finally {
      initialLookupPending = false;
      checking = false;
    }
  }

  onMount(() => {
    void discoverSession();
    return () => {
      disposed = true;
    };
  });
</script>

<svelte:document
  onvisibilitychange={() => {
    if (!document.hidden) void discoverSession();
  }}
/>

{@render children()}
