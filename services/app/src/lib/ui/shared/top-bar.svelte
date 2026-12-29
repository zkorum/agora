<script lang="ts">
  import { NavigationMenu } from "bits-ui";
  import type { Snippet } from "svelte";

  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { createScrollVisibility } from "$logic/shared/scroll-visibility.svelte.js";

  import Chip from "./chip.svelte";
  import GradientText from "./gradient-text.svelte";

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
    links: readonly NavigationLink[];
  }

  let { hideOnScroll = false, start, end, menu, links }: Props = $props();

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
  let availableWidth = $state(0);
  let rowWidth = $state(0);
  const overflowing = $derived(!!menu && rowWidth > availableWidth);

  const focus =
    "rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base";

  const headerClass = $derived(
    hideOnScroll && scrollVisibility.hidden
      ? "-translate-y-full"
      : "translate-y-0",
  );
</script>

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
        class="
          contents
          lg:flex lg:w-full lg:min-w-max lg:items-center lg:justify-between
          lg:gap-3
        "
      >
        {@render start?.()}
        <NavigationMenu.Root
          bind:value={openMenu}
          aria-label={m.app_nav_main()}
          delayDuration={120}
          orientation="horizontal"
          dir={getTextDirection()}
          class={[
            `
              hidden items-center gap-1.5
              lg:flex
            `,
            overflowing && "invisible",
          ]}
        >
          <NavigationMenu.List
            class="
              flex items-center gap-1 whitespace-nowrap
              xl:gap-1.5
            "
          >
            {#each links as link (link.href ?? link.label)}
              <NavigationMenu.Item
                value={link.href ?? link.label}
                class="relative"
              >
                {#if link.submenu}
                  <NavigationMenu.Trigger
                    onclick={(event) => {
                      if (event.detail === 0) return;
                      if (openMenu === link.label) {
                        event.preventDefault();
                      }
                      if (link.scrollTargetId) {
                        document
                          .getElementById(link.scrollTargetId)
                          ?.scrollIntoView();
                      }
                    }}
                    class="
                      group flex min-h-8 min-w-9 cursor-pointer items-center
                      justify-center gap-1.5 px-2 text-sm font-medium
                      tracking-ui gradient-chip
                      motion-safe:transition-transform motion-safe:duration-150
                      motion-safe:ease-out
                      motion-safe:active:scale-[0.98]
                      {focus}"
                  >
                    <GradientText angle={134}>{link.label}</GradientText>
                    <span
                      class="
                        icon-[lucide--chevron-down] size-3.5 gradient-primary
                        group-data-[state=open]:rotate-180
                        motion-safe:transition-transform
                      "
                      aria-hidden="true"
                    ></span>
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
                              hover:bg-primary-lightest hover:text-primary-dark
                              focus-visible:bg-primary-lightest
                              focus-visible:text-primary-dark
                              focus-visible:outline-2
                              focus-visible:outline-primary-base
                              motion-safe:transition motion-safe:duration-150
                              motion-safe:ease-out
                              motion-safe:active:scale-[0.98]
                            "
                          >
                            {#if child.thumbnail}
                              <span class="flex items-center gap-3 font-medium">
                                <img
                                  src={child.thumbnail}
                                  alt=""
                                  width="64"
                                  height="40"
                                  class="
                                    h-10 w-16 shrink-0 rounded-md object-cover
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
                        <li class="mt-1 border-t border-primary-base/15 pt-1">
                          <NavigationMenu.Link
                            href={link.footerLink.href}
                            class="
                              flex items-center justify-between gap-3 rounded-lg
                              px-3 py-2.5 text-sm/5 font-semibold wrap-anywhere
                              text-primary-base
                              hover:bg-primary-lightest hover:text-primary-dark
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
        <div
          class={[
            "flex items-center gap-3",
            menu && "max-lg:hidden",
            overflowing && "invisible",
          ]}
        >
          {@render end?.()}
        </div>
      </div>
      {#if menu}
        <div class={["flex", overflowing ? "absolute inset-e-0" : "lg:hidden"]}>
          {@render menu(rowWidth > 0 && !overflowing)}
        </div>
      {/if}
    </div>
  </div>
</header>
