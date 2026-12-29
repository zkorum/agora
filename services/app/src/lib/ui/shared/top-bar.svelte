<script lang="ts">
  import { NavigationMenu } from "bits-ui";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { createScrollVisibility } from "$logic/shared/scroll-visibility.svelte.js";

  import Chip from "./chip.svelte";
  import GradientText from "./gradient-text.svelte";
  import { desktopMediaQueries } from "./responsive.js";

  interface Link {
    href: string;
    label: string;
  }
  type NavigationLink =
    | (Link & { submenu?: never })
    | {
        href?: never;
        label: string;
        scrollTargetId?: string;
        submenu: readonly (Link & { thumbnail?: string })[];
        footerLink?: Link;
      };

  interface Props {
    hideOnScroll?: boolean;
    start?: Snippet;
    end?: Snippet;
    menu?: Snippet<[desktop: boolean]>;
    onNavigationFocusLost: () => void;
    links: readonly NavigationLink[];
    compactLinks: readonly NavigationLink[];
  }

  let {
    hideOnScroll = false,
    start,
    end,
    menu,
    links,
    compactLinks,
    onNavigationFocusLost,
  }: Props = $props();

  const scrollVisibility = createScrollVisibility({
    threshold: 250,
    hideDistance: 100,
  });
  let restoreTarget = $state<number>();
  let lastPosition = 0;

  export function restore(top: number) {
    lastPosition = window.scrollY;
    restoreTarget = top;
    scrollVisibility.reveal(lastPosition);
  }

  let openMenu = $state("");
  const tablet = new MediaQuery(desktopMediaQueries.md);
  const desktop = new MediaQuery(desktopMediaQueries.lg);
  let availableWidth = $state(0);
  let rowWidth = $state(0);
  let navigationWidth = $state(0);
  let fullWidth = $state(0);
  let compactWidth = $state(0);
  const compact = $derived(!fullWidth || fullWidth > navigationWidth);
  const visibleLinks = $derived(compact ? compactLinks : links);
  const overflowing = $derived(
    !!menu &&
      (rowWidth > availableWidth ||
        (compact && compactWidth > navigationWidth)),
  );
  const showDesktop = $derived(desktop.current && !overflowing);
  const desktopReady = $derived(
    showDesktop && navigationWidth > 0 && (!compact || compactWidth > 0),
  );
  const showActions = $derived(!menu || (tablet.current && !overflowing));
  let navigation = $state<HTMLElement | null>(null);
  let actions = $state<HTMLDivElement>();
  let drawerTrigger = $state<HTMLDivElement>();

  function reconcileNavigation() {
    const navigationKeys = showDesktop
      ? visibleLinks.map((link) => link.href ?? link.label)
      : [];
    if (openMenu && !navigationKeys.includes(openMenu)) openMenu = "";

    const active = document.activeElement;
    if (!active) return;
    if (
      (!showActions && actions?.contains(active)) ||
      (desktopReady && drawerTrigger?.contains(active))
    ) {
      onNavigationFocusLost();
      return;
    }
    if (!navigation?.contains(active)) return;
    const key = active
      .closest("[data-navigation-key]")
      ?.getAttribute("data-navigation-key");
    if (!showDesktop || (key && !navigationKeys.includes(key))) {
      onNavigationFocusLost();
    }
  }
  $effect.pre(reconcileNavigation);

  const listClass =
    "flex w-max items-center gap-1 whitespace-nowrap xl:gap-1.5";
  const triggerClass =
    "group flex min-h-8 min-w-9 cursor-pointer items-center justify-center gap-1.5 px-2 text-sm font-medium tracking-ui gradient-chip motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.98]";

  const focus =
    "rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base";

  const headerClass = $derived(
    hideOnScroll && scrollVisibility.hidden
      ? "-translate-y-full"
      : "translate-y-0",
  );
</script>

{#snippet triggerLabel(label: string)}
  <GradientText angle={134}>{label}</GradientText>
  <span
    class="
      icon-[lucide--chevron-down] size-3.5 gradient-primary
      group-data-[state=open]:rotate-180
      motion-safe:transition-transform
    "
    aria-hidden="true"
  ></span>
{/snippet}

<svelte:window
  onscroll={() => {
    if (!hideOnScroll) return;
    const top = window.scrollY;
    if (
      restoreTarget !== undefined &&
      top >= lastPosition &&
      top <= restoreTarget
    ) {
      lastPosition = top;
      scrollVisibility.reveal(top);
      return;
    }
    restoreTarget = undefined;
    scrollVisibility.update(top);
  }}
  onscrollend={() => {
    restoreTarget = undefined;
  }}
/>

<header
  class={[
    `
      fixed inset-x-0 top-0 z-50 bg-background/95
      focus-within:translate-y-0 focus-within:transition-none
      has-aria-expanded:translate-y-0
    `,
    restoreTarget === undefined &&
      `
        motion-safe:transition-transform motion-safe:duration-200
        motion-safe:ease-out
      `,
    headerClass,
    overflowing && "overflow-x-clip",
  ]}
>
  <div
    class="
      mx-auto max-w-360 px-4 py-6
      xl:px-8
    "
  >
    <div
      class="relative flex items-center justify-between"
      bind:clientWidth={availableWidth}
    >
      <div
        bind:offsetWidth={rowWidth}
        class={[
          `
            contents
            md:flex md:w-full md:items-center md:gap-3
            md:max-lg:min-w-max
          `,
          menu && "md:max-lg:min-h-11 md:max-lg:pe-14",
        ]}
      >
        {@render start?.()}
        <div
          class="
            relative hidden min-w-0 flex-1 justify-center
            focus-within:flex
            lg:flex
          "
          bind:clientWidth={navigationWidth}
        >
          <div
            class="
              invisible absolute inset-x-0 hidden h-0 overflow-hidden
              xl:block
            "
            inert
          >
            <div class={listClass} bind:offsetWidth={fullWidth}>
              {#each links as link (link.href ?? link.label)}
                {#if link.submenu}
                  <span class={triggerClass}
                    >{@render triggerLabel(link.label)}</span
                  >
                {:else}
                  <Chip variant="nav">{link.label}</Chip>
                {/if}
              {/each}
            </div>
          </div>
          <div
            class={compact ? "shrink-0" : "contents"}
            bind:offsetWidth={compactWidth}
          >
            <NavigationMenu.Root
              bind:ref={navigation}
              bind:value={openMenu}
              aria-label={m.app_nav_main()}
              delayDuration={120}
              orientation="horizontal"
              dir={getTextDirection()}
              class={{ invisible: overflowing }}
            >
              <NavigationMenu.List class={listClass}>
                {#each visibleLinks as link (link.href ?? link.label)}
                  <NavigationMenu.Item
                    value={link.href ?? link.label}
                    data-navigation-key={link.href ?? link.label}
                    class="relative"
                  >
                    {#if link.submenu}
                      <NavigationMenu.Trigger
                        onclick={(event) => {
                          if (event.detail === 0 || !link.scrollTargetId)
                            return;
                          if (openMenu === link.label) {
                            event.preventDefault();
                          }
                          document
                            .getElementById(link.scrollTargetId)
                            ?.scrollIntoView();
                        }}
                        class="{triggerClass}
                          {focus}"
                      >
                        {@render triggerLabel(link.label)}
                      </NavigationMenu.Trigger>
                      <NavigationMenu.Content
                        class={[
                          "absolute top-full z-10 pt-1.5 whitespace-normal",
                          link.footerLink
                            ? `
                              left-1/2 w-88 max-w-[calc(100vw-2rem)]
                              -translate-x-1/2
                            `
                            : "inset-s-0 w-64",
                        ]}
                      >
                        <ul
                          tabindex="-1"
                          class="
                            max-h-[calc(100dvh-6rem)] overflow-y-auto
                            overscroll-contain rounded-xl border
                            border-primary-base/15 bg-sky-white p-2 shadow-md
                          "
                        >
                          {#each link.submenu as child (child.href)}
                            <li>
                              <NavigationMenu.Link
                                href={child.href}
                                class="
                                  block rounded-lg px-3 py-2.5 text-sm/5
                                  wrap-anywhere text-foreground
                                  hover:bg-primary-lightest
                                  hover:text-primary-dark
                                  focus-visible:bg-primary-lightest
                                  focus-visible:text-primary-dark
                                  focus-visible:outline-2
                                  focus-visible:outline-primary-base
                                  motion-safe:transition
                                  motion-safe:duration-150 motion-safe:ease-out
                                  motion-safe:active:scale-[0.98]
                                "
                              >
                                {#if child.thumbnail}
                                  <span
                                    class="flex items-center gap-3 font-medium"
                                  >
                                    <img
                                      src={child.thumbnail}
                                      alt=""
                                      width="64"
                                      height="40"
                                      class="
                                        h-10 w-16 shrink-0 rounded-md
                                        object-cover
                                      "
                                    />
                                    {child.label}
                                  </span>
                                {:else}
                                  {child.label}
                                {/if}
                              </NavigationMenu.Link>
                            </li>
                          {/each}
                          {#if link.footerLink}
                            <li
                              class="mt-1 border-t border-primary-base/15 pt-1"
                            >
                              <NavigationMenu.Link
                                href={link.footerLink.href}
                                class="
                                  flex items-center justify-between gap-3
                                  rounded-lg px-3 py-2.5 text-sm/5 font-semibold
                                  wrap-anywhere text-primary-base
                                  hover:bg-primary-lightest
                                  hover:text-primary-dark
                                  focus-visible:bg-primary-lightest
                                  focus-visible:outline-2
                                  focus-visible:outline-primary-base
                                "
                              >
                                {link.footerLink.label}
                                <span
                                  class="
                                    icon-[lucide--arrow-right] size-4 shrink-0
                                    rtl:rotate-180
                                  "
                                  aria-hidden="true"
                                ></span>
                              </NavigationMenu.Link>
                            </li>
                          {/if}
                        </ul>
                      </NavigationMenu.Content>
                    {:else}
                      <NavigationMenu.Link
                        href={link.href}
                        class="
                          inline-flex
                          {focus}"
                      >
                        <Chip variant="nav">{link.label}</Chip>
                      </NavigationMenu.Link>
                    {/if}
                  </NavigationMenu.Item>
                {/each}
              </NavigationMenu.List>
            </NavigationMenu.Root>
          </div>
        </div>
        <div
          bind:this={actions}
          class={[
            "ms-auto flex shrink-0 items-center gap-3",
            menu && "max-md:not-focus-within:hidden",
            overflowing && "invisible",
          ]}
        >
          {@render end?.()}
        </div>
      </div>
      {#if menu}
        <div
          bind:this={drawerTrigger}
          class={[
            `
              flex
              md:absolute md:inset-e-0
            `,
            !overflowing && "lg:not-focus-within:hidden",
          ]}
        >
          {@render menu(desktopReady)}
        </div>
      {/if}
    </div>
  </div>
</header>
