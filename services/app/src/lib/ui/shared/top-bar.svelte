<script lang="ts">
  import { NavigationMenu } from "bits-ui";
  import type { Snippet } from "svelte";

  import { createScrollVisibility } from "$logic/shared/scroll-visibility.svelte.js";

  import Chip from "./chip.svelte";

  interface Props {
    hideOnScroll?: boolean;
    start?: Snippet;
    nav?: Snippet;
    end?: Snippet;
    menu?: Snippet<[desktop: boolean]>;
    links?: readonly { href: string; label: string }[];
  }

  let {
    hideOnScroll = false,
    start,
    nav,
    end,
    menu,
    links = [],
  }: Props = $props();

  const scrollVisibility = createScrollVisibility();
  let availableWidth = $state(0);
  let rowWidth = $state(0);
  const overflowing = $derived(!!menu && rowWidth > availableWidth);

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
  class="
    fixed inset-x-0 top-0 z-50
    focus-within:translate-y-0 focus-within:transition-none
    motion-safe:transition-transform motion-safe:duration-300
    {headerClass}"
>
  <div class="mx-auto max-w-[1440px] px-8 py-6">
    <div
      class="relative flex items-center justify-between"
      bind:clientWidth={availableWidth}
    >
      <!-- Below lg, display: contents gives the row zero width. Above it,
           keep the links measurable even when they don't fit. -->
      <div
        bind:offsetWidth={rowWidth}
        class="
          contents
          lg:flex lg:w-full lg:min-w-min lg:items-center lg:justify-between
        "
      >
        {@render start?.()}
        <NavigationMenu.Root
          orientation="horizontal"
          class={[
            `
              hidden items-center gap-1.5
              lg:flex
            `,
            overflowing && "invisible",
          ]}
        >
          <NavigationMenu.List class="flex items-center gap-1.5">
            {#if nav}{@render nav()}{:else}
              {#each links as link (link.href)}
                <NavigationMenu.Item>
                  <NavigationMenu.Link href={link.href}>
                    <Chip variant="nav">{link.label}</Chip>
                  </NavigationMenu.Link>
                </NavigationMenu.Item>
              {/each}
            {/if}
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
