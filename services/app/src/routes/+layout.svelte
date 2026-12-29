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
  import {
    DEFAULT_OG_IMAGE,
    isMarketingPage,
    publishedUrl,
    socialLocale,
    structuredData,
  } from "#lib/seo.js";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { navigating, page, updated } from "$app/state";
  import {
    createAppEntry,
    provideAppEntry,
  } from "$components/landing/app-entry.svelte.js";
  import LandingLayout from "$components/landing/landing-layout.svelte";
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
  const locale = $derived(getLocale());
  const path = $derived(
    page.status === 200
      ? page.route.id === "/"
        ? "/"
        : seo?.canonicalPath
      : undefined,
  );
  const canonical = $derived(path && publishedUrl({ path, locale }));
  const title = $derived(
    isActivityPreview
      ? m.activity_preview_title()
      : (seo?.title ?? m.meta_title()),
  );
  const socialTitle = $derived(seo?.socialTitle ?? title);
  const description = $derived(seo?.description ?? m.meta_description());
  const ogType = $derived(seo?.ogType ?? "website");
  const image = $derived.by(() => {
    if (seo?.ogImage !== undefined)
      return {
        url: seo.ogImage,
        type: seo.ogImageType,
        width: seo.ogImageWidth,
        height: seo.ogImageHeight,
        alt: seo.ogImageAlt,
      };
    if (page.data.shareImage !== undefined)
      return { url: page.data.shareImage, alt: m.abuse_banner() };
    return {
      url: DEFAULT_OG_IMAGE,
      type: "image/png",
      width: 1200,
      height: 600,
      alt: m.brand_name(),
    };
  });
  const jsonLd = $derived(
    canonical
      ? structuredData({
          canonical,
          seo,
          locale,
          image: image.url,
          title,
          description,
        })
      : undefined,
  );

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
    event.preventDefault();
    if (!main.hasAttribute("tabindex")) {
      main.tabIndex = -1;
      main.addEventListener(
        "blur",
        () => {
          main.removeAttribute("tabindex");
        },
        { once: true },
      );
    }
    main.focus({ preventScroll: true });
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
  <meta name="author" content={m.meta_author()} />

  <meta property="og:title" content={socialTitle} />
  <meta property="og:description" content={description} />
  {#if !isMarketingPage(page.route.id)}
    <meta name="referrer" content="no-referrer" />
  {/if}
  {#if !canonical}
    <meta name="robots" content="noindex, nofollow" />
  {:else}
    <link rel="canonical" href={canonical} />
    <meta property="og:url" content={canonical} />
    <meta property="og:locale" content={socialLocale(locale)} />
    <meta name="twitter:url" content={canonical} />
  {/if}
  {#if jsonLd !== undefined}
    <svelte:element this={"script"} type="application/ld+json"
      >{jsonLd.replaceAll("&", "\\u0026")}</svelte:element
    >
  {/if}
  <meta property="og:type" content={ogType} />
  <meta property="og:site_name" content={m.brand_name()} />
  <meta property="og:image" content={image.url} />
  {#if image.url.startsWith("https://")}
    <meta property="og:image:secure_url" content={image.url} />
  {/if}
  {#if image.type}
    <meta property="og:image:type" content={image.type} />
  {/if}
  {#if image.width !== undefined}
    <meta property="og:image:width" content={String(image.width)} />
  {/if}
  {#if image.height !== undefined}
    <meta property="og:image:height" content={String(image.height)} />
  {/if}
  {#if image.alt !== undefined}
    <meta property="og:image:alt" content={image.alt} />
    <meta name="twitter:image:alt" content={image.alt} />
  {/if}
  {#if seo?.articleAuthor}
    <meta property="article:author" content={seo.articleAuthor} />
  {/if}

  {#if seo?.articlePublishedTime}
    <meta
      property="article:published_time"
      content={seo.articlePublishedTime}
    />
  {/if}

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@join_agora" />
  <meta name="twitter:title" content={socialTitle} />
  <meta name="twitter:description" content={description} />
  <meta name="twitter:image" content={image.url} />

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

  {#if path}
    {#each locales as alternate (alternate)}
      <link
        rel="alternate"
        hreflang={alternate}
        href={publishedUrl({ path, locale: alternate })}
      />
      {#if alternate !== locale}
        <meta
          property="og:locale:alternate"
          content={socialLocale(alternate)}
        />
      {/if}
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
    <LandingLayout {children} />
  {/if}
</QueryClientProvider>
