<script lang="ts">
  import { createQuery, skipToken } from "@tanstack/svelte-query";
  import { onMount } from "svelte";

  import {
    activeSessionOptions,
    getSessionClientFactory,
    sessionKey,
  } from "#lib/api/active-session.js";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";

  import { getAppEntry } from "./app-entry.svelte.js";

  let {
    placement = "hero",
  }: {
    placement?: "hero" | "header" | "drawer" | "use-case";
  } = $props();

  const entry = getAppEntry();
  const getSessionClient = getSessionClientFactory();
  let client = $state.raw<ReturnType<typeof getSessionClient>>();
  onMount(() => {
    client = getSessionClient();
  });
  const session = createQuery(() =>
    client
      ? activeSessionOptions({ client })
      : { queryKey: sessionKey, queryFn: skipToken },
  );
  const registered = $derived(
    entry.registered ?? session.data?.kind === "signed-in",
  );

  function track(event: MouseEvent) {
    entry.track({ event, registered });
  }
  let primary = $state<HTMLElement | null>(null);
  let login = $state<HTMLElement | null>(null);
  const compact = $derived(placement === "header" || placement === "drawer");
  const size = $derived(compact ? "sm" : "md");
  const buttonClass = $derived(
    placement === "header"
      ? ""
      : [
          "max-w-full text-center wrap-anywhere [&&]:h-auto [&&]:py-2 [&&]:whitespace-normal",
          placement === "drawer"
            ? "[&&]:min-h-11"
            : "max-sm:w-full [&&]:min-h-10",
        ],
  );
</script>

<div
  class={[
    placement !== "use-case" && "flex gap-3",
    placement === "drawer" && "flex-col",
    placement === "hero" && ["flex-wrap justify-center", "lg:justify-start"],
    placement === "use-case" && "contents",
  ]}
>
  <Button
    bind:ref={primary}
    href={localizeHref(registered ? "/manage" : "/manage?signup=1")}
    {size}
    class={buttonClass}
    onclick={track}
    loading={entry.pending === primary}
  >
    {registered ? m.landing_open_app() : m.landing_try_now()}
  </Button>
  {#if !registered}
    <Button
      bind:ref={login}
      href={localizeHref("/manage?login=1")}
      variant="secondary"
      {size}
      class={buttonClass}
      onclick={track}
      loading={entry.pending === login}
    >
      <GradientText>{m.app_account_login()}</GradientText>
    </Button>
  {/if}
</div>
