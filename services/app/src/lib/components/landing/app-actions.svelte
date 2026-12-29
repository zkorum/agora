<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";

  import { getAppEntry } from "./app-entry.svelte.js";
  import { getLandingSession } from "./landing-session-context.js";

  let {
    placement = "hero",
  }: {
    placement?: "hero" | "header" | "drawer" | "use-case";
  } = $props();

  const entry = getAppEntry();
  const session = getLandingSession();
  const registered = $derived(entry.registered ?? session.registered);

  const primaryAction = $derived(registered ? "open" : "signup");
  let primary = $state<HTMLElement | null>(null);
  let login = $state<HTMLElement | null>(null);
  function preserveLoginFocus() {
    if (registered && login && document.activeElement === login)
      primary?.focus({ preventScroll: true });
  }
  $effect.pre(preserveLoginFocus);
  const compact = $derived(placement === "header" || placement === "drawer");
  const size = $derived(compact ? "sm" : "md");
  const buttonClass = $derived([
    registered === undefined &&
      "relative after:pointer-events-none after:absolute after:inset-0 after:animate-[fade-out_0s_4s_forwards] after:rounded-[inherit] [@media(scripting:enabled)]:not-focus-visible:after:bg-sky-lighter",
    placement !== "header" && [
      "max-w-full text-center wrap-anywhere [&&]:h-auto [&&]:whitespace-normal",
      placement === "drawer"
        ? "[&&]:min-h-11 [&&]:py-2"
        : "max-sm:w-full [&&]:min-h-10 [&&]:py-1.5",
    ],
  ]);
</script>

<div
  class={[
    placement !== "use-case" && "flex gap-3",
    placement === "drawer" && "flex-col",
    placement === "hero" &&
      `
        flex-wrap justify-center
        max-sm:min-h-23 max-sm:content-center
        lg:justify-start
      `,
    placement === "use-case" && "contents",
  ]}
>
  <Button
    bind:ref={primary}
    href={localizeHref(registered ? "/manage" : "/manage?signup=1")}
    {size}
    class={buttonClass}
    onclick={(event: MouseEvent) => {
      entry.track({ event, action: primaryAction });
    }}
    loading={entry.pending === primaryAction}
  >
    {registered ? m.landing_open_app() : m.landing_try_now()}
  </Button>
  {#if !registered}
    <Button
      bind:ref={login}
      href={localizeHref("/manage?login=1")}
      variant="neutral"
      {size}
      class={buttonClass}
      onclick={(event: MouseEvent) => {
        entry.track({ event, action: "login" });
      }}
      loading={entry.pending === "login"}
    >
      <GradientText>{m.app_account_login()}</GradientText>
    </Button>
  {/if}
</div>
