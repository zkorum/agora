<script lang="ts">
  import { NavigationMenu } from "bits-ui";
  import { onDestroy, type Snippet } from "svelte";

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
    | { href?: string; label: string; submenu: readonly Link[] };

  interface Props {
    hideOnScroll?: boolean;
    start?: Snippet;
    end?: Snippet;
    menu?: Snippet<[desktop: boolean]>;
    links: readonly NavigationLink[];
  }

  let { hideOnScroll = false, start, end, menu, links }: Props = $props();

  const scrollVisibility = createScrollVisibility();
  let availableWidth = $state(0);
  let rowWidth = $state(0);
  const overflowing = $derived(!!menu && rowWidth > availableWidth);
  let activeMenu = $state("");
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;

  function cancelHover() {
    clearTimeout(hoverTimer);
  }

  onDestroy(cancelHover);

  function enterMenu({ event, value }: { event: PointerEvent; value: string }) {
    cancelHover();
    if (event.pointerType !== "mouse" || activeMenu === value) return;
    hoverTimer = setTimeout(() => {
      activeMenu = value;
    }, 120);
  }

  function leaveMenu(event: PointerEvent) {
    cancelHover();
    const item = event.currentTarget;
    if (event.pointerType !== "mouse" || !(item instanceof HTMLElement)) return;
    hoverTimer = setTimeout(() => {
      if (!item.querySelector(":focus-visible")) activeMenu = "";
    }, 350);
  }

  const focus =
    "rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-base";

  const headerClass = $derived(
    hideOnScroll && scrollVisibility.hidden
      ? "-translate-y-full lg:translate-y-0"
      : "translate-y-0",
  );
</script>

<svelte:window
  onscroll={() => {
    if (hideOnScroll) scrollVisibility.update(window.scrollY);
  }}
/>

<header
  class={[
    `
      fixed inset-x-0 top-0 z-50 bg-background/95
      focus-within:translate-y-0 focus-within:transition-none
      motion-safe:transition-transform motion-safe:duration-300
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
          bind:value={activeMenu}
          onValueChange={cancelHover}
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
              {@const value = link.href ?? link.label}
              <NavigationMenu.Item
                {value}
                openOnHover={false}
                onpointerenter={link.submenu
                  ? (event) => {
                      enterMenu({ event, value });
                    }
                  : undefined}
                onpointerleave={link.submenu ? leaveMenu : undefined}
                class="relative"
              >
                {#if link.submenu}
                  <div
                    class="
                      flex items-stretch rounded-chip text-sm font-medium
                      tracking-ui gradient-chip
                    "
                  >
                    {#if link.href}
                      <NavigationMenu.Link
                        href={link.href}
                        class="
                          inline-flex items-center ps-2
                          {focus}"
                      >
                        <GradientText angle={134}>{link.label}</GradientText>
                      </NavigationMenu.Link>
                    {/if}
                    <NavigationMenu.Trigger
                      aria-label={link.href ? link.label : undefined}
                      class="
                        group inline-flex min-h-8 min-w-9 cursor-pointer
                        items-center justify-center gap-1.5 px-2
                        {focus}"
                    >
                      {#if !link.href}
                        <GradientText angle={134}>{link.label}</GradientText>
                      {/if}
                      <span
                        class="
                          icon-[lucide--chevron-down] size-3.5 gradient-primary
                          group-data-[state=open]:rotate-180
                          motion-safe:transition-transform
                        "
                        aria-hidden="true"
                      ></span>
                    </NavigationMenu.Trigger>
                  </div>
                  <NavigationMenu.Content
                    class="
                      absolute inset-s-0 top-full z-10 w-64 whitespace-normal
                    "
                  >
                    <ul
                      class="
                        max-h-[calc(100dvh-6rem)] overflow-y-auto
                        overscroll-contain rounded-xl border border-border
                        bg-sky-white p-2 shadow-md
                      "
                    >
                      {#each link.submenu as child (child.href)}
                        <li>
                          <NavigationMenu.Link
                            href={child.href}
                            class="
                              block rounded-md px-3 py-2 text-sm wrap-anywhere
                              text-foreground
                              hover:bg-sky-lightest
                              focus-visible:bg-sky-lightest
                              focus-visible:outline-2
                              focus-visible:outline-primary-base
                            "
                          >
                            {child.label}
                          </NavigationMenu.Link>
                        </li>
                      {/each}
                    </ul>
                  </NavigationMenu.Content>
                {:else}
                  <NavigationMenu.Link
                    href={link.href}
                    class="
                      inline-flex
                      {focus}"
                  >
                    {#snippet child({ props })}
                      <a
                        {...props}
                        onpointerenter={undefined}
                        onpointermove={undefined}
                      >
                        <Chip variant="nav">{link.label}</Chip>
                      </a>
                    {/snippet}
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
