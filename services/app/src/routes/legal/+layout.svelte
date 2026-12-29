<script lang="ts">
  import agoraIcon from "#lib/assets/agora-icon.svg";
  import agoraText from "#lib/assets/agora-text.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";

  import type { LayoutProps } from "./$types.js";

  let { children }: LayoutProps = $props();
</script>

<header class="sticky top-0 z-30 border-b border-sky-lighter bg-background">
  <div
    class="
      mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-4
      sm:px-8
    "
  >
    <a
      href="/"
      data-sveltekit-reload
      class="
        flex shrink-0 items-center gap-2 rounded-md
        focus-visible:outline-2 focus-visible:outline-offset-4
        focus-visible:outline-primary-base
      "
    >
      <img src={agoraIcon} alt="" class="h-[29px] w-auto" />
      <img src={agoraText} alt={m.brand_name()} class="h-[25px] w-auto" />
    </a>
    <LanguageSwitcher />
  </div>
</header>

<main
  id="main-content"
  tabindex="-1"
  class="
    mx-auto max-w-3xl scroll-mt-24 px-5 pt-8 pb-20 wrap-anywhere
    sm:px-8 sm:pt-14 sm:pb-28
    [&_:where(a,button,[id],[tabindex])]:scroll-mt-24
    [&_h1]:text-title-md [&_h1]:font-bold [&_h1]:text-balance
    [&_h1]:text-ink-darkest
    sm:[&_h1]:text-title-lg
  "
>
  {#if page.route.id !== "/legal"}
    <a
      href={localizeHref("/legal")}
      class="
        mb-6 inline-flex items-center gap-2 font-semibold text-primary-dark
        hover:underline
      "
    >
      <span
        aria-hidden="true"
        class="
          icon-[lucide--arrow-left] size-5 shrink-0
          rtl:rotate-180
        "
      ></span>
      {m.legal_and_privacy()}
    </a>
  {/if}
  {@render children()}
</main>
