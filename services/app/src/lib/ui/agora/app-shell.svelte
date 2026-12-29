<script lang="ts">
  import { onMount } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { MediaQuery } from "svelte/reactivity";

  import agoraIcon from "#lib/assets/agora-icon.svg";
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";

  import AccountMenu from "./account-menu.svelte";
  import ConversationBadge from "./conversation-badge.svelte";
  import type { AppShellProps, WorkspacePageIdentity } from "./view-types.js";
  import {
    participantHeaderMotion,
    participantPaneMotion,
    workspaceActionPlacement,
  } from "./workspace-action-placement.js";
  import WorkspaceMobileNavigation from "./workspace-mobile-navigation.svelte";
  import { createWorkspaceScroll } from "./workspace-scroll.svelte.js";
  import WorkspaceSidebar from "./workspace-sidebar.svelte";
  const id = $props.id();
  let {
    navigation = [],
    active = "home",
    headerStart,
    headerCenter,
    header: headerGroup,
    scroll = createWorkspaceScroll(),
    contentRef = $bindable(null),
    children,
    dir,
    participant = false,
    back,
    compactPage,
    account,
    accountStatus,
    workspaceStatus,
    projects,
    oncreateproject,
    accountActions,
    onlogin,
    loadingLoginButton,
    onsettings,
  }:
    | AppShellProps
    | (Omit<
        AppShellProps,
        "participant" | "active" | "navigation" | "onsettings"
      > & {
        participant: true;
        active?: never;
        navigation?: never;
        onsettings?: never;
      }) = $props();
  const header = $derived(
    typeof headerGroup === "function" ? headerGroup : headerGroup?.actions,
  );
  const headerEdits = $derived(
    typeof headerGroup === "object" ? headerGroup.edits : undefined,
  );
  const largeDesktop = new MediaQuery(desktopMediaQueries.lg);
  const desktop = new MediaQuery(desktopMediaQueries.md);
  let headerHeight = $state(0);
  const hideHeader = $derived(
    scroll.hideHeader && (participant || (!header && !headerCenter)),
  );
  let mounted = $state(false);
  let mediumExpanded = $state(false);
  let largeExpanded = $state(true);
  const expanded = $derived(
    !mounted || largeDesktop.current ? largeExpanded : mediumExpanded,
  );
  let projectsExpanded = $state(true);
  let desktopToggle = $state.raw<HTMLButtonElement | HTMLAnchorElement | null>(
    null,
  );
  const compactBack = $derived(!!compactPage || !!headerStart);
  const hasWorkspaceStart = $derived(!participant && !!(back ?? headerStart));
  const noDesktopTopbar = $derived(
    !participant &&
      !header &&
      !headerCenter &&
      !hasWorkspaceStart &&
      !compactPage,
  );
  const contentFrame = `
    rounded-2xl border border-sky-lighter
    bg-(--app-shell-content-background,var(--sky-off-white))
    max-md:rounded-b-none max-md:border-b-0
    max-md:has-data-workspace-floating-action:pb-(--workspace-action-padding)
  `;

  // Keep the server and hydration markup consistent, including the toggle icon.
  onMount(() => {
    mounted = true;
  });

  function toggleSidebar() {
    if (largeDesktop.current) {
      largeExpanded = !largeExpanded;
    } else {
      mediumExpanded = !mediumExpanded;
    }
  }

  function attachContent(node: HTMLElement): () => void {
    contentRef = node;
    return () => {
      contentRef = null;
    };
  }

  function preserveBannerFocus(banner: HTMLElement) {
    // The row can disappear on a wheel scroll as well as button activation.
    // Move focus before display:none would return it to the document body.
    function beforeHide() {
      if (
        noDesktopTopbar &&
        desktop.current &&
        banner.contains(document.activeElement)
      ) {
        contentRef?.focus({ preventScroll: true });
      }
    }
    $effect.pre(beforeHide);
  }

  function scrollToTop() {
    contentRef?.scrollTo({
      top: 0,
      behavior: prefersReducedMotion.current ? "instant" : "smooth",
    });
  }
</script>

{#snippet backLink()}
  {#if back}
    <Button
      variant="quiet"
      size={compactBack ? "icon" : "control"}
      class={[
        `
          min-h-[44px] min-w-[44px]
          md:min-h-9.5 md:min-w-9.5
          [&&]:gap-1 [&&]:px-2 [&&]:py-0
        `,
        compactBack
          ? ["size-11", !participant && "md:h-9.5"]
          : `
            w-fit max-w-full text-start
            max-md:[--conversation-icon-padding:3px]
            md:max-w-89.5
          `,
      ]}
      href={back.href}
      disabled={!back.href}
      onclick={back.onclick}
      aria-label={compactBack && back.href
        ? m.participant_activity_back()
        : back.label}
      title={back.destination}
    >
      <Icon name="back" size={20} />
      {#if !compactBack}
        {#if back.activity}
          <ConversationBadge
            kind={back.activity.kind}
            method={back.activity.method}
            variant="icon"
          />
        {/if}
        <span dir="auto" class="min-w-0 truncate">{back.destination}</span>
      {/if}
    </Button>
  {/if}
{/snippet}

{#snippet pageTitle(identity: WorkspacePageIdentity)}
  <span
    class="
      inline-flex min-w-0 items-center gap-1.5 text-sm
      max-md:[--conversation-icon-padding:3px]
      md:gap-3 md:text-base/6
    "
  >
    {#if identity.activity}<ConversationBadge
        {...identity.activity}
        variant="icon"
      />{/if}
    <span
      id="{id}-title"
      dir="auto"
      class="min-w-0 truncate"
      title={identity.title}>{identity.title}</span
    >
  </span>
{/snippet}

<div
  {dir}
  class={[
    `
      flex h-full min-h-0 gap-4 bg-sky-lightest font-sans leading-normal
      tracking-ui text-ink-dark
      max-md:gap-0
    `,
    !participant && "md:px-6 md:pb-6",
  ]}
>
  {#if !participant && onsettings}
    <aside
      class={["shrink-0", "max-md:hidden"]}
      aria-label={m.app_nav_workspace()}
    >
      <WorkspaceSidebar
        {navigation}
        {active}
        {account}
        {accountStatus}
        {projects}
        {oncreateproject}
        {accountActions}
        {onlogin}
        {loadingLoginButton}
        {onsettings}
        {dir}
        bind:toggleRef={desktopToggle}
        bind:projectsExpanded
        collapsed={!expanded}
        ontoggle={toggleSidebar}
        onfollow={() => undefined}
      />
    </aside>
  {/if}
  <div
    data-participant-shell={participant ? "" : undefined}
    data-header-hidden={participant && hideHeader ? "" : undefined}
    data-restoring={scroll.restoring ? "" : undefined}
    class={[
      "flex min-w-0 flex-1 flex-col overflow-clip",
      participant && "group/participant @container/participant-shell",
      noDesktopTopbar && "md:pt-4",
    ]}
  >
    <div
      bind:offsetHeight={headerHeight}
      data-participant-sticky={participant ? "" : undefined}
      style:--header-height={`${headerHeight}px`}
      class={[
        "@container/workspace-header shrink-0",
        participant
          ? participantHeaderMotion
          : [
              "focus-within:mt-0 focus-within:transition-none",
              scroll.restoring
                ? "transition-none"
                : `
                  motion-safe:transition-[margin-top] motion-safe:duration-200
                  motion-safe:ease-out
                `,
              hideHeader && "-mt-(--header-height)",
            ],
      ]}
    >
      <header
        {@attach preserveBannerFocus}
        class={[
          `
            pointer-events-none relative isolate
            [&_:is(:disabled,[aria-disabled=true])]:cursor-not-allowed
            [&_:is(a[href],button,input,select,textarea,summary,label,[tabindex],[contenteditable=true])]:pointer-events-auto
          `,
          headerCenter
            ? [
                `
                  grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]
                  items-center
                  max-xl:grid-cols-[minmax(0,1fr)_auto]
                  max-md:gap-x-2 max-md:px-2
                `,
                headerEdits
                  ? `
                    gap-2 py-3
                    max-md:py-2
                  `
                  : `
                    h-[66px] gap-3 pt-4 pb-3
                    max-xl:h-auto max-xl:grid-rows-[auto_auto] max-xl:gap-y-1.5
                    max-md:grid-rows-[minmax(48px,auto)_auto] max-md:gap-y-1
                    max-md:pt-1 max-md:pb-2
                  `,
              ]
            : [
                `
                  shrink-0 items-center justify-end
                  md:flex md:gap-3 md:pt-4 md:pb-3
                `,
                (participant && compactPage) || hasWorkspaceStart
                  ? "max-md:px-2"
                  : "max-md:px-5",
                participant
                  ? `
                    flex min-h-14 gap-2 py-2
                    md:min-h-[73px]
                    @max-2xs/participant-shell:grid
                    @max-2xs/participant-shell:grid-cols-[minmax(0,1fr)_auto]
                    @max-2xs/participant-shell:px-2
                  `
                  : `
                    max-md:grid
                    md:h-[66px]
                  `,
                !participant &&
                  (hasWorkspaceStart
                    ? `
                      max-md:grid-cols-[minmax(0,1fr)_auto]
                      max-md:grid-rows-[minmax(56px,auto)]
                    `
                    : [
                        compactPage
                          ? `
                            max-md:grid-cols-[auto_minmax(0,1fr)_auto]
                            max-md:gap-x-2
                          `
                          : "max-md:grid-cols-[1fr_auto_1fr]",
                        header
                          ? `
                            max-md:grid-rows-[minmax(52px,auto)_minmax(62px,auto)]
                          `
                          : "max-md:grid-rows-[minmax(56px,auto)]",
                      ]),
              ],
          participant && "md:px-6",
          noDesktopTopbar && "md:hidden",
          hasWorkspaceStart &&
            "@max-[18em]/workspace-header:stack-workspace-header",
          // Reserve room for Back, the switcher icons and an ellipsis before
          // letting long action labels use the rest of the row. Retry needs
          // extra space alongside a cached switcher, so stack actions sooner.
          headerStart &&
            header &&
            `
              @max-[27em]/workspace-header:grid-cols-[minmax(max(7rem,112px),1fr)_minmax(0,auto)]
              @max-[27em]/workspace-header:gap-x-1
              @max-[24em]/workspace-header:has-data-workspace-switcher-retry:stack-workspace-header
              @max-[23em]/workspace-header:stack-workspace-header
            `,
        ]}
      >
        <!-- Passive text and empty space share this button's hit area and
             tooltip. Other controls, including disabled ones, keep theirs. -->
        <Button
          variant="unstyled"
          class="
            absolute inset-0 -z-1 size-full cursor-pointer bg-transparent
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
          title={compactPage
            ? `${compactPage.title}\n${m.app_nav_scroll_to_top()}`
            : m.app_nav_scroll_to_top()}
          aria-labelledby={compactPage && !headerStart
            ? `${id}-scroll ${id}-title`
            : undefined}
          onclick={scrollToTop}
          ><span class="sr-only" id="{id}-scroll"
            >{m.app_nav_scroll_to_top()}</span
          ></Button
        >
        {#if participant}
          <div
            class={[
              `
                me-auto flex max-w-full min-w-0 items-center gap-1
                @max-2xs/participant-shell:col-span-full
              `,
              !compactPage && "max-md:@2xs/participant-shell:-ms-2",
            ]}
          >
            {@render backLink()}
            {#if compactPage}{@render pageTitle(compactPage)}{/if}
          </div>
        {:else if !hasWorkspaceStart && onsettings}
          <span class={["col-start-1 row-start-1", "md:hidden"]}
            ><WorkspaceMobileNavigation
              {desktopToggle}
              {navigation}
              {active}
              {account}
              {accountStatus}
              {projects}
              {oncreateproject}
              {accountActions}
              {onlogin}
              {loadingLoginButton}
              {onsettings}
              {dir}
              bind:projectsExpanded
            /></span
          >
          <div
            class={[
              `
                col-start-2 row-start-1 flex min-w-0 items-center justify-center
                md:me-auto
              `,
              !compactPage && "md:hidden",
            ]}
          >
            <span
              class="
                grid size-11 shrink-0 place-items-center
                md:hidden
              "
            >
              <img
                src={agoraIcon}
                alt=""
                class={compactPage && "w-5"}
                width="26"
                height="29"
              />
            </span>
            {#if compactPage}{@render pageTitle(compactPage)}{/if}
          </div>
          <span
            class={[
              "col-start-3 row-start-1 flex justify-self-end",
              "md:hidden",
            ]}
          >
            <AccountMenu
              user={account}
              {accountStatus}
              compact
              {dir}
              actions={accountActions}
              {onlogin}
              {loadingLoginButton}
            />
          </span>
        {/if}
        {#if hasWorkspaceStart}<div
            class={headerCenter
              ? `
                flex min-w-0 items-center gap-1
                max-xl:col-start-1 max-xl:row-start-1
              `
              : [
                  `
                    me-auto flex min-w-0 items-center gap-1
                    max-md:col-start-1 max-md:row-start-1 max-md:w-full
                  `,
                  !header && "max-md:col-span-full",
                ]}
          >
            {@render backLink()}
            {#if headerStart}
              {@render headerStart()}
            {:else if compactPage}
              {@render pageTitle(compactPage)}
            {/if}
          </div>{/if}
        {#if headerCenter}<div
            class={[
              `
                min-w-0 justify-self-center
                max-xl:col-span-full
                max-md:justify-self-stretch
              `,
              headerEdits ? "max-xl:row-start-3" : "max-xl:row-start-2",
              hasWorkspaceStart && "@max-[18em]/workspace-header:order-last",
              headerStart &&
                header &&
                "@max-[24em]/workspace-header:order-last",
            ]}
          >
            {@render headerCenter()}
          </div>{/if}
        {#if headerCenter && header}
          <div
            class={headerEdits
              ? `
                contents
                xl:flex xl:min-w-0 xl:items-center xl:justify-end xl:gap-2
              `
              : `
                min-w-0
                max-xl:col-start-2 max-xl:row-start-1
                xl:@container/workspace-actions
              `}
          >
            <div
              class="
                col-start-2 row-start-1 flex items-center justify-end gap-2
                @max-[27em]/workspace-header:gap-1
                @max-[20em]/workspace-header:flex-wrap
              "
            >
              {@render header()}
            </div>
            {#if headerEdits}<div
                class="
                  col-span-full row-start-2 flex min-w-0 items-stretch
                  justify-end gap-2
                "
              >
                {@render headerEdits()}
              </div>{/if}
          </div>
        {:else if header}<div
            class={[
              "flex items-center gap-2",
              hasWorkspaceStart
                ? `
                  max-w-full min-w-0 shrink-0
                  max-md:gap-1
                  md:ms-auto
                `
                : "ms-auto",
              !participant && "max-md:col-start-2 max-md:justify-end",
              !participant && !hasWorkspaceStart && "max-md:row-start-2",
              participant && "max-w-full min-w-0 shrink-0",
            ]}
          >
            {@render header()}
            {@render headerEdits?.()}
          </div>{/if}
        {#if participant}
          <AccountMenu
            user={account}
            {accountStatus}
            participant
            compact
            {dir}
            actions={accountActions}
            {onlogin}
            {loadingLoginButton}
          />
        {/if}
      </header>
    </div>
    {@render workspaceStatus?.()}
    <main
      id="main-content"
      tabindex="-1"
      data-scrolling-away={scroll.hideAction ? "" : undefined}
      onscroll={(event) => {
        scroll.update({ pane: event.currentTarget, headerHeight });
      }}
      class={[
        "relative min-h-0 flex-1 overflow-auto overscroll-contain",
        participant ? participantPaneMotion : contentFrame,
        workspaceActionPlacement,
      ]}
      {@attach attachContent}
    >
      {#if participant}
        <!-- Frame spacing scrolls with the content, not beneath sticky actions. -->
        <div
          class="
            grid min-h-[calc(100%+var(--analysis-scroll-offset,0px))]
            grid-cols-1
            md:px-6 md:pb-6
          "
        >
          <div class={["mx-auto w-full max-w-[960px]", contentFrame]}>
            {@render children()}
          </div>
        </div>
      {:else}
        {@render children()}
      {/if}
    </main>
  </div>
</div>
