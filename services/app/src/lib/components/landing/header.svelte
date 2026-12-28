<script lang="ts">
  import type { Snippet } from "svelte";

  import agoraIcon from "#lib/assets/agora-icon.svg";
  import agoraText from "#lib/assets/agora-text.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import Button from "$ui/shared/button.svelte";
  import Chip from "$ui/shared/chip.svelte";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import MobileNavDrawer from "$ui/shared/mobile-nav-drawer.svelte";
  import TopBar from "$ui/shared/top-bar.svelte";

  import { useCases } from "./use-case-content.js";

  interface Props {
    hideOnScroll?: boolean;
    variant?: "default" | "resources";
  }

  let { hideOnScroll = false, variant = "default" }: Props = $props();

  let expandedIndex = $state<number>();
  let logo = $state<HTMLElement | null>(null);
  let menuButton = $state<HTMLElement | null>(null);
  let mobileMenuOpen = $state(false);

  const navLinks = $derived([
    {
      label: m.landing_how_it_works(),
      href: localizeHref("/#how-it-works"),
    },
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
    { label: m.partners_intro(), href: localizeHref("/#partners") },
    { label: m.nav_contribute(), href: localizeHref("/contribute") },
  ]);
</script>

<TopBar {hideOnScroll} links={navLinks}>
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
      <GradientButton href={localizeHref("/manage")} size="sm"
        >{m.landing_open_app()}</GradientButton
      >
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
          event.preventDefault();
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
          {#each navLinks as link, index (link.href ?? link.label)}
            {#if link.submenu}
              <div>
                <div
                  class="
                    flex w-full rounded-chip text-base font-medium
                    text-primary-dark gradient-chip
                  "
                >
                  {#if link.href}
                    <a
                      href={link.href}
                      onclick={() => (mobileMenuOpen = false)}
                      class="
                        flex-1 rounded-chip py-3 ps-5
                        focus-visible:outline-2
                        focus-visible:outline-primary-base
                      "
                    >
                      {link.label}
                    </a>
                  {/if}
                  <Button
                    variant="unstyled"
                    type="button"
                    aria-label={link.href ? link.label : undefined}
                    aria-expanded={expandedIndex === index}
                    aria-controls={`mobile-nav-submenu-${index}`}
                    onclick={() =>
                      (expandedIndex =
                        expandedIndex === index ? undefined : index)}
                    class={[
                      `
                        group flex cursor-pointer items-center justify-between
                        rounded-chip px-4 py-3 text-start
                        focus-visible:outline-2
                        focus-visible:outline-primary-base
                      `,
                      !link.href && "w-full",
                    ]}
                  >
                    {#if !link.href}{link.label}{/if}
                    <span
                      class="
                        icon-[lucide--chevron-down] size-4 shrink-0
                        group-aria-expanded:rotate-180
                        motion-safe:transition-transform
                      "
                      aria-hidden="true"
                    ></span>
                  </Button>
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
                        class="
                          block min-h-11 rounded-md px-3 py-2 text-foreground
                          hover:bg-sky-lightest
                          focus-visible:bg-sky-lightest focus-visible:outline-2
                          focus-visible:outline-primary-base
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
          <GradientButton
            href={localizeHref("/manage")}
            size="sm"
            class="min-h-11"
          >
            {m.landing_open_app()}
          </GradientButton>
        {/if}
        <LanguageSwitcher />
      {/snippet}
    </MobileNavDrawer>
  {/snippet}
</TopBar>
