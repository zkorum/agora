<script lang="ts">
  import "../app.css";

  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";

  import type { createConfiguredSessionClient } from "#lib/api/active-session.js";
  import {
    deviceLogoutStorageKey,
    provideSessionClient,
    sessionKey,
  } from "#lib/api/session-context.js";
  import agoraIcon from "#lib/assets/agora-icon.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { baseLocale, getLocale, locales } from "#lib/paraglide/runtime.js";
  import { DEFAULT_OG_IMAGE, isMarketingPage, publishedUrl } from "#lib/seo.js";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { navigating, page, updated } from "$app/state";
  import {
    createAppEntry,
    provideAppEntry,
  } from "$components/landing/app-entry.svelte.js";
  import Footer from "$components/landing/footer.svelte";
  import Header from "$components/landing/header.svelte";
  import LandingSession from "$components/landing/landing-session.svelte";
  import { publicPageviewUrl } from "$logic/shared/public-pageview.js";
  import LoadingStatus from "$ui/shared/loading-status.svelte";

  import type { LayoutProps } from "./$types.js";

  let { children }: LayoutProps = $props();

  const client = new QueryClient();
  let sessionClient: ReturnType<typeof createConfiguredSessionClient>;
  provideSessionClient((configure) => {
    sessionClient ??= configure({ queryClient: client });
    return sessionClient;
  });
  const appEntry = createAppEntry();
  provideAppEntry(appEntry);

  const seo = $derived(page.data.seo);
  const isResources = $derived(/\/resources(\/|$)/.test(page.url.pathname));
  const isAgora = $derived(page.route.id?.startsWith("/(agora)/") ?? false);
  const isLegal = $derived(
    page.route.id === "/legal" || page.route.id?.startsWith("/legal/"),
  );
  const isActivityPreview = $derived(page.route.id === "/activity-preview");
  function onDeviceLogout(event: StorageEvent) {
    if (!isAgora && event.key === deviceLogoutStorageKey && event.newValue)
      void client.resetQueries({ queryKey: sessionKey, exact: true });
  }

  beforeNavigate(({ type, to }) => {
    if (
      !isAgora &&
      type === "popstate" &&
      to?.route.id?.startsWith("/(agora)/")
    )
      client.removeQueries({ queryKey: sessionKey, exact: true });
  });
  // Only successful public reads can supply a product address. Never copy a
  // request host, query, invitation or private bookmark into metadata.
  const path = $derived(
    page.status === 200
      ? page.route.id === "/"
        ? "/"
        : seo?.canonicalPath
      : undefined,
  );
  const canonical = $derived(
    path && publishedUrl({ path, locale: getLocale() }),
  );
  const title = $derived(
    isActivityPreview
      ? m.activity_preview_title()
      : (seo?.title ?? m.meta_title()),
  );
  const description = $derived(seo?.description ?? m.meta_description());
  const ogType = $derived(seo?.ogType ?? "website");
  const { ogImage, ogImageType } = $derived.by(() => {
    if (seo?.ogImage !== undefined)
      return { ogImage: seo.ogImage, ogImageType: seo.ogImageType };
    if (page.data.shareImage !== undefined)
      return { ogImage: page.data.shareImage, ogImageType: undefined };
    return { ogImage: DEFAULT_OG_IMAGE, ogImageType: "image/png" };
  });

  let previousPageview: string | undefined;
  afterNavigate(() => {
    if (!import.meta.env.PROD || import.meta.env.VITE_STAGING === "true")
      return;
    const url = publicPageviewUrl({
      origin: window.location.origin,
      status: page.status,
      routeId: page.route.id,
      locale: getLocale(),
      post: page.data.post,
    });
    if (url === previousPageview) return;
    previousPageview = url;
    if (url !== undefined) void sendPageview(url);
  });

  async function sendPageview(url: string) {
    try {
      if (localStorage.getItem("plausible_ignore") === "true") return;
      await fetch("https://plausible.io/api/event", {
        method: "POST",
        body: JSON.stringify({
          name: "pageview",
          url,
          domain: "agoracitizen.network",
        }),
        headers: { "Content-Type": "text/plain" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
      });
    } catch {
      // Skip analytics when storage or the endpoint is unavailable.
    }
  }

  function skipToContent(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    const main = document.getElementById("main-content");
    if (!main) return;
    // Keep this a focus change, not a navigation (notably on gated routes).
    event.preventDefault();
    main.focus({ preventScroll: true });
    // The workspace scrolls inside main; the public site scrolls the page.
    main.scrollTo({ top: 0, behavior: "instant" });
    main.scrollIntoView({ block: "start", behavior: "instant" });
  }

  function protectWorkspace(event: BeforeUnloadEvent) {
    // On a missing chunk after a deploy, Kit can turn an in-app navigation
    // into a document load without running beforeNavigate a second time.
    if (isAgora && updated.current && navigating.to && !navigating.willUnload)
      event.preventDefault();
  }
</script>

<svelte:window onbeforeunload={protectWorkspace} onstorage={onDeviceLogout} />

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  <meta name="keywords" content={m.meta_keywords()} />
  <meta name="author" content={m.meta_author()} />

  <!-- Open Graph -->
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  {#if !isMarketingPage(page.route.id)}
    <meta name="referrer" content="no-referrer" />
  {/if}
  {#if !canonical}
    <meta name="robots" content="noindex, nofollow" />
  {:else}
    <link rel="canonical" href={canonical} />
    <meta property="og:url" content={canonical} />
    <meta name="twitter:url" content={canonical} />
  {/if}
  <meta property="og:type" content={ogType} />
  <meta property="og:site_name" content={m.brand_name()} />
  <meta property="og:image" content={ogImage} />
  <meta property="og:image:secure_url" content={ogImage} />
  {#if ogImageType}
    <meta property="og:image:type" content={ogImageType} />
  {/if}
  {#if seo?.articleAuthor}
    <meta property="article:author" content={seo.articleAuthor} />
  {/if}

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@join_agora" />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={description} />
  <meta name="twitter:image" content={ogImage} />

  {#if isLegal}
    <link rel="icon" type="image/svg+xml" href={agoraIcon} />
  {:else}
    <link
      rel="icon"
      type="image/png"
      href="/images/favicon/favicon-96x96.png"
      sizes="96x96"
    />
    <link rel="icon" type="image/svg+xml" href="/images/favicon/favicon.svg" />
    <link rel="shortcut icon" href="/images/favicon/favicon.ico" />
    <link
      rel="apple-touch-icon"
      sizes="180x180"
      href="/images/favicon/apple-touch-icon.png"
    />
  {/if}

  <!-- Language alternates -->
  {#if path}
    {#each locales as locale (locale)}
      <link
        rel="alternate"
        hreflang={locale}
        href={publishedUrl({ path, locale })}
      />
    {/each}
    <link
      rel="alternate"
      hreflang="x-default"
      href={publishedUrl({ path, locale: baseLocale })}
    />
  {/if}
</svelte:head>

{#if !appEntry.pending && navigating.from && navigating.to && !navigating.willUnload && navigating.from.url.pathname !== navigating.to.url.pathname}
  <LoadingStatus
    variant="navigation"
    delayMs={200}
    label={m.workspace_page_loading()}
  />
{/if}

{#if !isActivityPreview}
  <a
    href="#main-content"
    onclick={skipToContent}
    class="
      sr-only
      focus:not-sr-only focus:fixed focus:inset-s-3 focus:top-3 focus:z-60
      focus:rounded-md focus:bg-sky-white focus:px-4 focus:py-2
      focus:font-semibold focus:text-ink-dark focus:outline-2
      focus:outline-primary-base
    ">{m.nav_skip_to_content()}</a
  >
{/if}

<QueryClientProvider {client}>
  {#if isAgora || isActivityPreview || isLegal}
    {@render children()}
  {:else}
    <LandingSession>
      <div
        class="
          flex min-h-screen flex-col font-sans text-foreground
          {isResources ? 'bg-resource-surface' : 'bg-background'}
        "
      >
        <Header
          hideOnScroll={true}
          variant={isResources ? "resources" : "default"}
        />
        <main id="main-content" tabindex="-1" class="mt-24 flex-1 scroll-mt-24">
          {@render children()}
        </main>
        <Footer showFunding={!isResources} />
      </div>
    </LandingSession>
  {/if}
</QueryClientProvider>
