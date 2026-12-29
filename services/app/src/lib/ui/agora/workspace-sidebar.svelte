<script lang="ts">
  import agoraIcon from "#lib/assets/agora-icon.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";

  import AccountMenu from "./account-menu.svelte";
  import NavigationIcon from "./navigation-icon.svelte";
  import type { WorkspaceSidebarProps } from "./view-types.js";
  import WorkspaceActionButton from "./workspace-action-button.svelte";
  import WorkspaceNavigationItem from "./workspace-navigation-item.svelte";

  let {
    navigation,
    active,
    account,
    accountStatus,
    projects = [],
    oncreateproject,
    accountActions,
    onlogin,
    loadingLoginButton,
    onsettings,
    dir,
    collapsed,
    projectsExpanded = $bindable(true),
    mobileClose,
    toggleRef = $bindable(null),
    ontoggle,
    onfollow,
  }: WorkspaceSidebarProps & {
    toggleRef?: HTMLButtonElement | HTMLAnchorElement | null;
  } = $props();

  const pinNavigation = $derived(!mobileClose && !collapsed);
  const updates = $derived(
    navigation.filter((item) => item.group === "updates"),
  );
  const groupUpdatesWithSettings = $derived(!mobileClose && updates.length > 0);
  const groups = $derived([
    {
      id: "facilitate",
      label: m.app_nav_facilitate(),
      items: navigation.filter((item) => item.group === "facilitate"),
    },
    {
      id: "participate",
      label: m.app_nav_participate(),
      items: navigation.filter((item) => item.group === "participate"),
    },
    {
      id: "updates",
      label: undefined,
      items: mobileClose ? updates : [],
    },
  ]);
</script>

{#snippet navigationItems(items: typeof navigation)}
  {#each items as item (item.id)}
    <WorkspaceNavigationItem
      {item}
      {dir}
      {active}
      {collapsed}
      {projects}
      {onfollow}
      {oncreateproject}
      expanded={projectsExpanded}
      onExpandedChange={(open: boolean) => {
        projectsExpanded = open;
      }}
    />
  {/each}
{/snippet}

<div
  data-workspace-sidebar
  class={[
    `
      flex h-full min-h-0 shrink-0 flex-col font-sans leading-normal tracking-ui
      text-ink-light
    `,
    mobileClose
      ? "w-full"
      : `
        border-e border-sky-lighter pe-4 pt-4
        [@media(max-height:700px)]:pt-2
      `,
    !mobileClose && collapsed && "w-[69px]",
    pinNavigation && "-ms-1 w-50 overflow-y-auto overscroll-y-contain ps-1",
  ]}
  {dir}
>
  <div
    class={[
      "flex h-11 shrink-0 items-center",
      collapsed ? "justify-center" : "ps-4",
    ]}
  >
    {#if !collapsed}
      <Button
        variant="unstyled"
        class="
          flex min-w-0 flex-1 items-center gap-3 text-base/6 font-medium
          text-primary-base
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-primary-base
        "
        href={localizeHref("/home")}
        aria-current={active === "home" ? "page" : undefined}
        onclick={onfollow}
      >
        <img src={agoraIcon} alt="" width="26.328" height="28.915" />
        <GradientText angle={146}>Agora</GradientText>
        <span class="sr-only">{m.nav_home()}</span>
      </Button>
    {/if}
    {#if mobileClose}
      {@render mobileClose()}
    {:else}
      <Button
        bind:ref={toggleRef}
        variant="unstyled"
        class={[
          `
            grid shrink-0 cursor-pointer place-items-center rounded-lg
            bg-transparent
            hover:bg-sky-lighter
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-primary-base
          `,
          collapsed ? "h-8 w-13" : "size-9",
        ]}
        aria-label={collapsed ? m.app_nav_expand() : m.app_nav_collapse()}
        aria-expanded={!collapsed}
        onclick={ontoggle}
      >
        <NavigationIcon name={collapsed ? "expand" : "collapse"} {dir} />
      </Button>
    {/if}
  </div>
  <div
    class="
      my-4 h-px shrink-0 bg-sky-lighter
      [@media(max-height:700px)]:my-2
    "
  ></div>
  <nav
    class={["flex flex-1 flex-col", !pinNavigation && "min-h-0"]}
    aria-label={m.app_nav_main()}
  >
    <div
      class={[
        "-m-1 flex flex-1 flex-col p-1",
        !pinNavigation &&
          "min-h-0 scroll-py-1 overflow-y-auto overscroll-y-contain",
        mobileClose &&
          !collapsed &&
          `
            gap-3
            [@media(max-height:700px)]:gap-2
          `,
      ]}
    >
      {#each groups as group (group.id)}
        {#if group.items.length > 0}
          <section
            class={[
              "flex shrink-0 flex-col",
              pinNavigation &&
                group.id === "facilitate" &&
                `
                  -m-1 min-h-36 grow scroll-py-1 overflow-y-auto p-1
                  contain-size
                `,
              pinNavigation &&
                group.id === "participate" &&
                `
                  mt-3 border-t border-sky-lighter pt-3
                  [@media(max-height:700px)]:mt-2
                  [@media(max-height:700px)]:pt-2
                `,
              mobileClose &&
                !collapsed &&
                `
                  not-first:border-t not-first:border-sky-lighter not-first:pt-3
                  [@media(max-height:700px)]:not-first:pt-2
                `,
            ]}
            aria-label={group.label}
          >
            {#if group.label && !collapsed}<h2
                class="
                  mb-1 shrink-0 text-xs/none-base font-medium tracking-ui
                  text-ink-light
                "
              >
                {group.label}
              </h2>{/if}
            {@render navigationItems(group.items)}
          </section>
        {/if}
      {/each}
    </div>
    {#if groupUpdatesWithSettings}
      <section
        class="mt-1 flex shrink-0 flex-col border-t border-sky-lighter pt-1"
      >
        {@render navigationItems(updates)}
      </section>
    {/if}
  </nav>
  {#if !groupUpdatesWithSettings}
    <div
      class="
        my-4 h-px shrink-0 bg-sky-lighter
        [@media(max-height:700px)]:my-2
      "
    ></div>
  {/if}
  <div class="shrink-0">
    <WorkspaceActionButton
      data-workspace-settings-control
      icon="settings"
      label={m.app_account_settings()}
      compact={collapsed}
      aria-haspopup="dialog"
      onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
        onsettings(event.currentTarget);
      }}
    />
    <AccountMenu
      user={account}
      {accountStatus}
      compact={collapsed}
      {dir}
      actions={accountActions}
      {onfollow}
      {onlogin}
      {loadingLoginButton}
    />
  </div>
</div>
