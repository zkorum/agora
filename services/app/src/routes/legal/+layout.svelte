<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { afterNavigate, snapshot } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import LandingLayout from "$components/landing/landing-layout.svelte";
  import LanguageSwitcher from "$components/shared/language-switcher.svelte";
  import Button from "$ui/shared/button.svelte";

  import type { LayoutProps } from "./$types.js";

  let { children }: LayoutProps = $props();

  let fromApp = $state(
    navigating.type === "link" &&
      navigating.from?.route.id?.startsWith("/(agora)/") === true,
  );
  let fromIndex = $state(false);

  afterNavigate(({ type, from }) => {
    if (type === "link") fromIndex = from?.route.id === "/legal";
  });

  snapshot({
    id: "legal-navigation",
    capture: () => ({ fromApp, fromIndex }),
    restore: (visit) => {
      fromApp = visit.fromApp;
      fromIndex = visit.fromIndex;
    },
  });

  function returnToIndex(event: MouseEvent) {
    if (
      !fromIndex ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    history.back();
  }
</script>

{#snippet arrow()}
  <span
    aria-hidden="true"
    class="
      icon-[lucide--arrow-left] size-5 shrink-0
      rtl:rotate-180
    "
  ></span>
{/snippet}

{#if fromApp}
  <header class="sticky top-0 z-30 border-b border-sky-lighter bg-background">
    <div
      class="
        mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-4
        sm:px-8
      "
    >
      <Button
        variant="ghost"
        size="control"
        onclick={() => {
          history.back();
        }}
      >
        {@render arrow()}
        {m.participant_activity_back()}
      </Button>
      <LanguageSwitcher />
    </div>
  </header>

  <main id="main-content" tabindex="-1" class="scroll-mt-24">
    {@render content()}
  </main>
{:else}
  <LandingLayout hideOnScroll={false}>{@render content()}</LandingLayout>
{/if}

{#snippet content()}
  <div
    class="
      mx-auto max-w-3xl px-5 pt-8 pb-20 wrap-anywhere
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
        onclick={returnToIndex}
        class="
          mb-6 inline-flex items-center gap-2 font-semibold text-primary-dark
          hover:underline
        "
      >
        {#if !fromApp}{@render arrow()}{/if}
        {m.legal_and_privacy()}
      </a>
    {/if}
    {@render children()}
  </div>
{/snippet}
