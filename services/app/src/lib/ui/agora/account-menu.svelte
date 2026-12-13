<script lang="ts">
  import { DropdownMenu } from "bits-ui";

  import * as m from "#lib/paraglide/messages.js";
  import AnchoredPopupOverlay from "$ui/shared/anchored-popup-overlay.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import ContentAvatar from "./content-avatar.svelte";
  import NavigationIcon from "./navigation-icon.svelte";
  import { signInEntry } from "./sign-in-entry.js";
  import type {
    AccountActions,
    WorkspaceAccountControls,
    WorkspaceUser,
  } from "./view-types.js";
  import WorkspaceActionButton from "./workspace-action-button.svelte";

  let {
    user,
    compact = false,
    participant = false,
    dir,
    actions,
    onlogin,
    loadingLoginButton,
    accountStatus,
    onfollow,
  }: {
    user: WorkspaceUser | undefined;
    compact?: boolean;
    participant?: boolean;
    dir: "ltr" | "rtl";
    actions: AccountActions | undefined;
    onlogin: WorkspaceAccountControls["onlogin"];
    loadingLoginButton?: HTMLElement;
    accountStatus?: WorkspaceAccountControls["accountStatus"];
    onfollow?: () => void;
  } = $props();
  let open = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
  let loginButton = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  const loading = $derived(loginButton === loadingLoginButton);
  const guest = $derived(user?.isGuest === true);
  const loginLabel = $derived(signInEntry(guest).label);
  const label = $derived(
    user?.username
      ? guest
        ? `${user.username} · ${m.app_account_guest()}`
        : user.username
      : guest
        ? m.app_account_guest()
        : m.app_account_menu(),
  );
  // Bits selects on click and synthesizes a plain click on Enter. Let the
  // browser open modified links without dismissing this menu or its drawer.
  function preserveModifiedLink(event: MouseEvent | KeyboardEvent) {
    if (event instanceof KeyboardEvent && event.key !== "Enter") return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      event.stopPropagation();
  }
  const linkEvents = {
    onclickcapture: preserveModifiedLink,
    onkeydowncapture: preserveModifiedLink,
  };
  function setTrigger(node: HTMLButtonElement | null) {
    trigger = node;
    // Logout (including from another tab) removes the trigger without a
    // normal menu close. Don't reopen its actions for the next account.
    if (!node) open = false;
  }
  const itemClass =
    "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2 py-2.5 text-sm/5.25 font-medium data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-sky-lightest data-highlighted:outline-none";
  const triggerClass = $derived([
    "flex w-full cursor-pointer items-center gap-3 rounded-xl bg-transparent px-4 py-3 text-start text-base leading-6 font-medium tracking-ui text-ink-light hover:bg-sky-lighter focus-visible:outline-2 focus-visible:outline-primary-base focus-visible:outline-offset-2 disabled:cursor-not-allowed",
    compact ? "min-h-11 justify-center" : "min-h-12",
  ]);
</script>

<!-- Resize events can be coalesced across a breakpoint, so dismissal must not rely on unmounting. -->
<svelte:window onresize={() => (open = false)} />

<div class={{ "shrink-0": participant }}>
  {#if typeof accountStatus === "function"}
    {@render accountStatus(compact)}
  {:else if user}
    {#key `${user.userId}:${guest}`}<DropdownMenu.Root bind:open>
        <DropdownMenu.Trigger
          bind:ref={() => trigger, setTrigger}
          data-workspace-account-control
          class={[
            triggerClass,
            !compact && "justify-between",
            participant && "gap-2 px-2 py-1",
          ]}
          aria-label={user.username || guest
            ? m.app_account_menu_for({ name: label })
            : m.app_account_menu()}
          title={label}
          aria-busy={!!trigger && loadingLoginButton === trigger}
        >
          {#if trigger && loadingLoginButton === trigger}
            <Spinner />
          {:else}
            <ContentAvatar
              seed={user.username}
              size={participant ? "size-8" : compact ? "size-5" : "size-4"}
            >
              <Icon name="user" size={16} />
            </ContentAvatar>
          {/if}
          {#if !compact || participant}
            <span
              class={[
                "grid min-w-0 flex-1 text-start",
                participant &&
                  `
                    hidden max-w-40 text-sm
                    @3xl/participant-shell:grid
                  `,
              ]}
            >
              <bdi class="truncate">{user.username ?? label}</bdi>
              {#if guest && user.username}<span class="text-xs"
                  >{m.app_account_guest()}</span
                >{/if}
            </span>
          {/if}
          {#if !compact}<NavigationIcon name="account" {dir} />{/if}
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <AnchoredPopupOverlay
            {open}
            anchor={trigger}
            kind="menu"
            layer="z-89"
          />
          <DropdownMenu.Content
            class="
              z-90 w-[263px] max-w-[calc(100vw-16px)] rounded-xl bg-sky-white
              p-2 font-sans tracking-ui text-ink-base
              shadow-[0_2px_5px_#0000000d]
            "
            {dir}
            side={participant
              ? "bottom"
              : compact
                ? dir === "rtl"
                  ? "left"
                  : "right"
                : "top"}
            align={participant ? "end" : "start"}
            sideOffset={8}
            aria-label={m.app_account_menu()}
          >
            <DropdownMenu.Group>
              {#if guest}
                <DropdownMenu.GroupHeading
                  class="flex items-center gap-2 px-2 py-3 text-sm"
                >
                  <ContentAvatar seed={user.username} size="size-8" />
                  <span class="grid min-w-0">
                    {#if user.username}<bdi class="truncate font-medium"
                        >{user.username}</bdi
                      >{/if}
                    <span class="text-ink-light">{m.app_account_guest()}</span>
                  </span>
                </DropdownMenu.GroupHeading>
                {#if user.retryUsername}
                  <DropdownMenu.Item
                    class={itemClass}
                    onSelect={user.retryUsername}
                    >{m.auth_retry()}</DropdownMenu.Item
                  >
                {/if}
                <DropdownMenu.Item
                  class={itemClass}
                  disabled={!onlogin}
                  onSelect={() => {
                    if (trigger) onlogin?.({ opener: trigger });
                  }}
                >
                  <Icon name="user" />{loginLabel}
                </DropdownMenu.Item>
              {:else}
                <DropdownMenu.Item
                  class={itemClass}
                  disabled={!actions?.accountSettingsHref}
                  onSelect={() => {
                    if (trigger) actions?.rememberSettingsOpener?.(trigger);
                    onfollow?.();
                  }}
                >
                  {#snippet child({ props })}
                    <a
                      {...props}
                      {...linkEvents}
                      href={actions?.accountSettingsHref}
                    >
                      <ContentAvatar seed={user?.username} size="size-8">
                        <Icon name="user" />
                      </ContentAvatar>
                      <span class="grid min-w-0">
                        {#if user?.username}<bdi class="truncate"
                            >{user.username}</bdi
                          >{/if}
                        <span class="text-ink-light"
                          >{m.settings_account_details()}</span
                        >
                      </span>
                    </a>
                  {/snippet}
                </DropdownMenu.Item>
                {#if actions?.organizationsHref}
                  <DropdownMenu.Item class={itemClass} onSelect={onfollow}>
                    {#snippet child({ props })}
                      <a
                        {...props}
                        {...linkEvents}
                        href={actions.organizationsHref}
                        ><NavigationIcon
                          name="organizations"
                          {dir}
                        />{m.app_account_organizations()}</a
                      >
                    {/snippet}
                  </DropdownMenu.Item>
                {/if}
              {/if}
            </DropdownMenu.Group>
            {#if !guest}
              <DropdownMenu.Separator class="mx-2 my-3 h-px bg-sky-light" />
              <DropdownMenu.Item
                class={itemClass}
                disabled={!actions?.logout}
                onSelect={actions?.logout}
              >
                <NavigationIcon name="logout" {dir} />{m.app_account_logout()}
              </DropdownMenu.Item>
            {/if}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>{/key}
  {:else}
    <WorkspaceActionButton
      data-workspace-account-control
      icon="user"
      label={accountStatus === "checking" ? m.app_account_menu() : loginLabel}
      {compact}
      bind:ref={loginButton}
      {loading}
      disabled={onlogin === undefined}
      onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) =>
        onlogin?.({ opener: event.currentTarget })}
    />
  {/if}
</div>
