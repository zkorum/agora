<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import MobileNavDrawer from "$ui/shared/mobile-nav-drawer.svelte";

  import type {
    WorkspaceLoginTarget,
    WorkspaceNavigationProps,
  } from "./view-types.js";
  import WorkspaceSidebar from "./workspace-sidebar.svelte";

  let {
    projectsExpanded = $bindable(true),
    desktopToggle,
    onsettings,
    onlogin,
    ...sidebarProps
  }: WorkspaceNavigationProps & {
    projectsExpanded?: boolean;
    desktopToggle: HTMLElement | null;
  } = $props();
  let open = $state(false);
  const badgeId = $props.id();
  const notifications = $derived(
    sidebarProps.navigation.find((item) => item.id === "notifications"),
  );
  let trigger = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(null);
  let afterClose: ((opener: HTMLElement) => void) | undefined;
</script>

<Button
  data-workspace-settings-control
  size="icon"
  variant="quiet"
  class="relative"
  aria-label={m.nav_open_menu()}
  aria-describedby={notifications?.badge ? badgeId : undefined}
  aria-expanded={open}
  bind:ref={trigger}
  onclick={() => (open = !open)}
>
  <Icon name="menu" />
  {#if notifications?.badge}
    <span id={badgeId} class="sr-only"
      >{notifications.label} ({notifications.badge})</span
    >
    <span
      class="
        absolute inset-e-0 top-0 rounded-full bg-primary-base px-1
        text-[10px]/3.5 text-white
      "
      aria-hidden="true">{notifications.badge}</span
    >
  {/if}
</Button>

<MobileNavDrawer
  bind:open
  dir={sidebarProps.dir}
  appearance="sidebar"
  title={m.app_nav_workspace()}
  closeLabel={m.mobile_nav_close()}
  contentProps={{
    onCloseAutoFocus(event: Event) {
      // The drawer also closes when its mobile opener becomes display:none.
      const opener = trigger?.getClientRects().length ? trigger : desktopToggle;
      if (opener) {
        event.preventDefault();
        opener.focus({ preventScroll: true });
        if (afterClose) {
          const action = afterClose;
          afterClose = undefined;
          action(opener);
        }
      }
    },
  }}
>
  {#snippet navigation(mobileClose)}
    <WorkspaceSidebar
      {...sidebarProps}
      accountActions={sidebarProps.accountActions && {
        ...sidebarProps.accountActions,
        rememberSettingsOpener() {
          if (trigger)
            sidebarProps.accountActions?.rememberSettingsOpener?.(trigger);
        },
      }}
      bind:projectsExpanded
      {mobileClose}
      oncreateproject={sidebarProps.oncreateproject &&
        (() => {
          afterClose = sidebarProps.oncreateproject;
          open = false;
        })}
      onsettings={() => {
        afterClose = onsettings;
        open = false;
      }}
      onlogin={onlogin &&
        (({ opener }: WorkspaceLoginTarget) => {
          const drawer = opener.closest('[role="dialog"]');
          onlogin({
            opener,
            afterCheck(present) {
              if (!open || !drawer?.isConnected || !trigger?.isConnected)
                return;
              afterClose = present;
              open = false;
            },
          });
        })}
      collapsed={false}
      ontoggle={() => undefined}
      onfollow={() => (open = false)}
    />
  {/snippet}
</MobileNavDrawer>
