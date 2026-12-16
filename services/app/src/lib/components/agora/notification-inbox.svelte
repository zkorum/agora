<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getNotifications } from "$state/agora/notifications.svelte.js";
  import NotificationEmailWarning from "$ui/agora/notification-email-warning.svelte";

  import NotificationFeed from "./notification-feed.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  const title = $derived(m.app_nav_notifications());
  const readInbox = getNotifications();
  const inbox = $derived(readInbox());
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>

<div
  class="
    mx-auto w-full max-w-4xl px-4 pt-4 pb-8
    md:px-10 md:pt-8
  "
>
  <div class="pb-3"
    ><WorkspacePageHeading
      {title}
      onrefresh={inbox ? async () => inbox.retry() : undefined}
    /></div
  >
  {#if inbox?.hasEmailWarning}
    <div class="sticky top-0 z-10 bg-sky-off-white pb-3">
      <NotificationEmailWarning />
    </div>
  {/if}
  {#if inbox}{#key inbox}<NotificationFeed {inbox} />{/key}{/if}
</div>
