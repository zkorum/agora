<script lang="ts">
  import type { Snippet } from "svelte";

  import agoraIcon from "#lib/assets/agora-icon.svg";
  import agoraText from "#lib/assets/agora-text.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { afterNavigate, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import Button from "$ui/shared/button.svelte";
  import Chip from "$ui/shared/chip.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import MobileNavDrawer from "$ui/shared/mobile-nav-drawer.svelte";
  import TopBar from "$ui/shared/top-bar.svelte";

  import AppActions from "./app-actions.svelte";
  import { featuredResources, resourceHref } from "./featured-resources.js";
  import { useCases } from "./use-case-content.js";

  interface Props {
    hideOnScroll?: boolean;
    variant?: "default" | "resources";
  }

  let { hideOnScroll = false, variant = "default" }: Props = $props();

  let topBar: { restore: (top: number) => void } | undefined;
  let expandedIndex = $state<number>();
  let logo = $state<HTMLElement | null>(null);
  let menuButton = $state<HTMLElement | null>(null);
  let mobileMenuOpen = $state(false);
  let restoreMenuFocus = false;

  snapshot({
    id: "landing-header",
    capture: () => window.scrollY,
    restore: (top) => {
      topBar?.restore(top);
    },
    reset: () => {
      topBar?.restore(window.scrollY);
    },
  });

  afterNavigate(() => {
    restoreMenuFocus = false;
    mobileMenuOpen = false;
    expandedIndex = undefined;
  });

  const navLinks = $derived.by(() => {
    const howItWorks = {
      label: m.landing_how_it_works(),
      href: localizeHref("/#how-it-works"),
    };
    const testimonials = {
      label: m.nav_testimonials(),
      href: localizeHref("/#testimonials"),
    };
    const team = { label: m.nav_team(), href: localizeHref("/#team") };
    const faq = { label: m.nav_faq(), href: localizeHref("/#faq") };
    const partners = {
      label: m.nav_partners(),
      href: localizeHref("/#partners"),
    };
    const contribute = {
      label: m.nav_contribute(),
      href: localizeHref("/contribute"),
    };
    const discover = {
      label: m.nav_discover(),
      submenu: [howItWorks, testimonials, team, partners, faq, contribute],
    };
    const useCasesMenu = {
      label: m.nav_usecases(),
      scrollTargetId: "usecases",
      submenu: useCases.map((useCase) => ({
        label: useCase.label(),
        href: localizeHref(`/use-cases/${useCase.slug}`),
      })),
    };
    const resourcesLink = {
      label: m.nav_casestudies(),
      href: localizeHref(
        variant === "resources" || page.route.id === "/use-cases/[slug]"
          ? "/resources"
          : "/#resources",
      ),
    };
    const resources =
      page.route.id === "/"
        ? {
            label: m.nav_casestudies(),
            scrollTargetId: "resources",
            submenu: featuredResources.map(
              ({ slug, menuLabel, thumbnail }) => ({
                label: menuLabel(),
                href: resourceHref(slug),
                thumbnail,
              }),
            ),
            footerLink: {
              label: m.casestudies_cta(),
              href: localizeHref("/resources"),
            },
          }
        : resourcesLink;
    const beforeResources = [howItWorks, useCasesMenu, testimonials, team];
    const afterResources = [faq, partners, contribute];
    return {
      desktop: [...beforeResources, resources, ...afterResources],
      compact: [discover, useCasesMenu, resources],
      drawer: [...beforeResources, resourcesLink, ...afterResources],
    };
  });
</script>

<TopBar
  bind:this={topBar}
  {hideOnScroll}
  links={navLinks.desktop}
  compactLinks={navLinks.compact}
  onNavigationFocusLost={() => logo?.focus({ preventScroll: true })}
>
  {#snippet start()}
    <Button
      variant="unstyled"
      bind:ref={logo}
      href={localizeHref("/")}
      class="
        flex shrink-0 items-center gap-2 rounded-md
        focus-visible:outline-2 focus-visible:outline-offset-4
        focus-visible:outline-primary-base
      "
    >
      <img src={agoraIcon} alt="" class="h-[29px] w-auto" />
      <img src={agoraText} alt={m.brand_name()} class="h-[25px] w-auto" />
    </Button>
  {/snippet}

  {#snippet end()}
    {#if variant !== "resources"}
      <AppActions placement="header" />
    {/if}
    <LanguageSwitcher />
  {/snippet}
  {#snippet menu(desktop)}
    <Button
      bind:ref={menuButton}
      variant="unstyled"
      type="button"
      class="
        inline-flex size-11 items-center justify-center rounded-md
        hover:bg-sky-lightest
        focus-visible:outline-2 focus-visible:outline-primary-base
      "
      onclick={() => {
        restoreMenuFocus = true;
        mobileMenuOpen = true;
      }}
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
          event.preventDefault();
          if (!restoreMenuFocus) return;
          (desktop ? logo : menuButton)?.focus({ preventScroll: true });
        },
      }}
    >
      {#snippet navigation(closeButton: Snippet)}
        <div class="flex justify-end">{@render closeButton()}</div>
        <nav
          class="
            flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto
            overscroll-contain p-1 wrap-anywhere
          "
          aria-label={m.mobile_nav_label()}
        >
          {#each navLinks.drawer as link, index ("href" in link ? link.href : link.label)}
            {#if "submenu" in link}
              <div>
                <Button
                  variant="unstyled"
                  type="button"
                  aria-expanded={expandedIndex === index}
                  aria-controls={`mobile-nav-submenu-${index}`}
                  onclick={() =>
                    (expandedIndex =
                      expandedIndex === index ? undefined : index)}
                  class="
                    group flex w-full cursor-pointer rounded-chip text-start
                    focus-visible:outline-2 focus-visible:outline-primary-base
                    motion-safe:transition-transform motion-safe:duration-150
                    motion-safe:ease-out
                    motion-safe:active:scale-[0.98]
                  "
                >
                  <Chip
                    variant="nav"
                    gradient={false}
                    class="
                      min-h-11 min-w-full justify-between gap-3 px-5 py-3
                      text-base/snug
                    "
                  >
                    <GradientText angle={134}>{link.label}</GradientText>
                    <span
                      class="
                        icon-[lucide--chevron-down] size-4 shrink-0
                        gradient-primary
                        group-aria-expanded:rotate-180
                        motion-safe:transition-transform
                      "
                      aria-hidden="true"
                    ></span>
                  </Chip>
                </Button>
                <ul
                  id={`mobile-nav-submenu-${index}`}
                  hidden={expandedIndex !== index}
                  class="ms-5 mt-2 border-s-2 border-primary-base/20 ps-2"
                >
                  {#each link.submenu as child (child.href)}
                    <li>
                      <a
                        href={child.href}
                        onclick={() => (mobileMenuOpen = false)}
                        class="
                          flex min-h-11 items-center rounded-lg px-3 py-2
                          text-sm/snug text-foreground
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
                        {child.label}
                      </a>
                    </li>
                  {/each}
                </ul>
              </div>
            {:else}
              <a
                href={link.href}
                class="
                  rounded-chip
                  focus-visible:outline-2 focus-visible:outline-primary-base
                "
                onclick={() => (mobileMenuOpen = false)}
              >
                <Chip
                  variant="nav"
                  class="min-h-11 min-w-full px-5 py-3 text-base/snug"
                >
                  {link.label}
                </Chip>
              </a>
            {/if}
          {/each}
        </nav>

        {#if variant !== "resources"}
          <AppActions placement="drawer" />
        {/if}
        <LanguageSwitcher />
      {/snippet}
    </MobileNavDrawer>
  {/snippet}
</TopBar>
