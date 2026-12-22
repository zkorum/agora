<script lang="ts">
  import agoraIcon from "#lib/assets/agora-icon.svg";
  import agoraText from "#lib/assets/agora-text.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import Button from "$ui/shared/button.svelte";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import MobileNavDrawer from "$ui/shared/mobile-nav-drawer.svelte";
  import TopBar from "$ui/shared/top-bar.svelte";

  interface Props {
    hideOnScroll?: boolean;
    variant?: "default" | "resources";
  }

  let { hideOnScroll = false, variant = "default" }: Props = $props();

  let mobileMenuOpen = $state(false);
  let logo: HTMLAnchorElement;

  const loginHref = "https://www.agoracitizen.app/welcome";

  const defaultNavLinks = $derived([
    { label: m.nav_facilitators(), href: localizeHref("/#facilitators") },
    { label: m.nav_citizens(), href: localizeHref("/#citizens") },
    { label: m.nav_usecases(), href: localizeHref("/#usecases") },
    { label: m.nav_testimonials(), href: localizeHref("/#testimonials") },
    { label: m.nav_casestudies(), href: localizeHref("/#resources") },
    { label: m.nav_pricing(), href: localizeHref("/#pricing") },
    { label: m.nav_team(), href: localizeHref("/#team") },
    { label: m.nav_faq(), href: localizeHref("/#faq") },
  ]);

  const resourceNavLinks = $derived([
    { label: m.nav_facilitators(), href: localizeHref("/#facilitators") },
    { label: m.nav_citizens(), href: localizeHref("/#citizens") },
    { label: m.nav_usecases(), href: localizeHref("/#usecases") },
    { label: m.nav_testimonials(), href: localizeHref("/#testimonials") },
    { label: m.nav_casestudies(), href: localizeHref("/resources") },
    { label: m.nav_faq(), href: localizeHref("/#faq") },
  ]);

  const navLinks = $derived(
    variant === "resources" ? resourceNavLinks : defaultNavLinks,
  );
</script>

<TopBar {hideOnScroll} links={navLinks}>
  {#snippet start()}
    <!-- Logo -->
    <a
      bind:this={logo}
      href={localizeHref("/")}
      class="flex min-w-max items-center gap-3"
    >
      <img src={agoraIcon} alt="" class="h-[29px] w-auto" />
      <img src={agoraText} alt={m.brand_name()} class="h-[25px] w-auto" />
    </a>
  {/snippet}

  {#snippet end()}
    {#if variant !== "resources"}
      <GradientButton href={loginHref} size="sm">
        {m.nav_login()}
      </GradientButton>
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
      links={navLinks}
      contentProps={{
        onCloseAutoFocus(event: Event) {
          if (!desktop) return;
          event.preventDefault();
          logo.focus({ preventScroll: true });
        },
      }}
    >
      {#snippet action()}
        {#if variant !== "resources"}
          <GradientButton href={loginHref} size="sm" class="min-h-11">
            {m.nav_login()}
          </GradientButton>
        {/if}
      {/snippet}
      <LanguageSwitcher />
    </MobileNavDrawer>
  {/snippet}
</TopBar>
