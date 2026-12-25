<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import { NavigationMenu } from "bits-ui";

  import { page } from "$app/state";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import agoraIcon from "#lib/assets/agora-icon.svg";
  import agoraText from "#lib/assets/agora-text.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";
  import Chip from "$ui/shared/chip.svelte";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import MobileNavDrawer from "$ui/shared/mobile-nav-drawer.svelte";
  import TopBar from "$ui/shared/top-bar.svelte";

  import { appHref } from "./links.js";
  import { useCases } from "./use-case-content.js";

  interface Props {
    hideOnScroll?: boolean;
    variant?: "default" | "resources";
  }

  let { hideOnScroll = false, variant = "default" }: Props = $props();

  let expandedIndex = $state<number>();
  let logo: HTMLAnchorElement;
  let mobileMenuOpen = $state(false);

  const navLinks = $derived([
    { label: landingCopy.landing_how_it_works, href: localizeHref("/#how-it-works") },
    {
      label: m.nav_usecases(),
      href: page.route.id === "/" ? localizeHref("/#usecases") : undefined,
      submenu: useCases.map((useCase) => ({
        label: useCase.label(),
        href: localizeHref(`/use-cases/${useCase.slug}`),
      })),
    },
    { label: m.nav_testimonials(), href: localizeHref("/#testimonials") },
    { label: m.nav_team(), href: localizeHref("/#team") },
    {
      label: m.nav_casestudies(),
      href: localizeHref(
        variant === "resources" || page.route.id === "/use-cases/[slug]"
          ? "/resources"
          : "/#resources",
      ),
    },
    { label: m.nav_faq(), href: localizeHref("/#faq") },
    { label: landingCopy.nav_contribute, href: localizeHref("/contribute") },
  ]);
</script>

<TopBar {hideOnScroll}>
  {#snippet start()}
    <a bind:this={logo} href={localizeHref("/")} class="flex shrink-0 items-center gap-3">
      <img src={agoraIcon} alt="" class="h-[29px] w-auto" />
      <img src={agoraText} alt={m.brand_name()} class="h-[25px] w-auto" />
    </a>
  {/snippet}

  {#snippet nav()}
    {#each navLinks as link (link.href ?? link.label)}
      <NavigationMenu.Item class="relative">
        {#if link.submenu}
          <div
            class="gradient-chip inline-flex items-stretch rounded-chip text-sm/[14px] font-medium tracking-sm whitespace-nowrap"
          >
            {#if link.href}
              <NavigationMenu.Link
                href={link.href}
                class="inline-flex items-center py-[7px] ps-2 hover:underline"
              >
                <GradientText angle={134}>{link.label}</GradientText>
              </NavigationMenu.Link>
            {/if}
            <NavigationMenu.Trigger
              aria-label={link.href ? link.label : undefined}
              class="group inline-flex cursor-pointer items-center gap-1.5 rounded-chip px-2 py-[7px] hover:underline"
            >
              {#if !link.href}
                <GradientText angle={134}>{link.label}</GradientText>
              {/if}
              <span
                class="icon-[lucide--chevron-down] size-3.5 bg-[linear-gradient(134deg,var(--color-brand-purple),var(--color-brand-blue))] transition-transform group-data-[state=open]:rotate-180"
                aria-hidden="true"
              ></span>
            </NavigationMenu.Trigger>
          </div>
          <NavigationMenu.Content
            class="absolute inset-s-0 top-full z-10 min-w-56 pt-2"
          >
            <ul
              class="rounded-xl border border-border bg-sky-white p-2 shadow-md"
            >
              {#each link.submenu as child (child.href)}
                <li>
                  <NavigationMenu.Link
                    href={child.href}
                    class="block rounded-md px-3 py-2 text-sm text-foreground hover:bg-sky-lightest focus-visible:bg-sky-lightest"
                  >
                    {child.label}
                  </NavigationMenu.Link>
                </li>
              {/each}
            </ul>
          </NavigationMenu.Content>
        {:else}
          <NavigationMenu.Link href={link.href}>
            <Chip variant="nav">{link.label}</Chip>
          </NavigationMenu.Link>
        {/if}
      </NavigationMenu.Item>
    {/each}
  {/snippet}

  {#snippet end()}
    {#if variant !== "resources"}
      <GradientButton href={appHref} size="sm">{landingCopy.landing_open_app}</GradientButton>
    {/if}
    <LanguageSwitcher />
  {/snippet}
  {#snippet menu(desktop)}
    <Button
      variant="unstyled"
      type="button"
      class="
        inline-flex items-center justify-center rounded-md p-2
        hover:bg-sky-lightest
        focus-visible:outline-primary-base
      "
      onclick={() => (mobileMenuOpen = true)}
      aria-label={m.nav_open_menu()}
      aria-expanded={mobileMenuOpen}
    >
      <span class="icon-[lucide--menu] size-6 gradient-primary"></span>
    </Button>
    <MobileNavDrawer
      bind:open={mobileMenuOpen}
      {desktop}
      contentProps={{
        onCloseAutoFocus(event: Event) {
          if (!desktop) return;
          event.preventDefault();
          logo.focus({ preventScroll: true });
        },
      }}
    >
      {#snippet navigation(closeButton)}
        <div class="flex justify-end">{@render closeButton()}</div>
  <nav
    class="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-2"
    aria-label={m.mobile_nav_label()}
  >
    {#each navLinks as link, index (link.href ?? link.label)}
      {#if link.submenu}
        <div>
          <div
            class="gradient-chip flex w-full rounded-chip text-base font-medium text-primary-dark"
          >
            {#if link.href}
              <a href={link.href} onclick={() => (mobileMenuOpen = false)} class="flex-1 py-3 ps-5">
                {link.label}
              </a>
            {/if}
            <button
              type="button"
              aria-label={link.href ? link.label : undefined}
              aria-expanded={expandedIndex === index}
              aria-controls={`mobile-nav-submenu-${index}`}
              onclick={() =>
                (expandedIndex = expandedIndex === index ? undefined : index)}
              class="group flex cursor-pointer items-center justify-between rounded-chip px-5 py-3"
              class:w-full={!link.href}
            >
              {#if !link.href}{link.label}{/if}
              <span
                class="icon-[lucide--chevron-down] size-4 transition-transform group-aria-expanded:rotate-180"
                aria-hidden="true"
              ></span>
            </button>
          </div>
          <ul
            id={`mobile-nav-submenu-${index}`}
            hidden={expandedIndex !== index}
            class="mt-2 border-s border-border ps-3"
          >
            {#each link.submenu as child (child.href)}
              <li>
                <a
                  href={child.href}
                  onclick={() => (mobileMenuOpen = false)}
                  class="block rounded-md px-3 py-2 text-foreground hover:bg-sky-lightest focus-visible:bg-sky-lightest"
                >
                  {child.label}
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {:else}
        <a href={link.href} onclick={() => (mobileMenuOpen = false)}>
          <Chip variant="nav" class="w-full px-5 py-3 text-base tracking-base">
            {link.label}
          </Chip>
        </a>
      {/if}
    {/each}
  </nav>


        {#if variant !== "resources"}
          <GradientButton href={appHref} size="sm" class="min-h-11">
            {landingCopy.landing_open_app}
          </GradientButton>
        {/if}
        <LanguageSwitcher />
      {/snippet}
    </MobileNavDrawer>
  {/snippet}
</TopBar>
