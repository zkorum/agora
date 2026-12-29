<script lang="ts">
  import type { Snippet } from "svelte";

  import { page } from "$app/state";

  import Footer from "./footer.svelte";
  import Header from "./header.svelte";
  import LandingSession from "./landing-session.svelte";

  let {
    children,
    hideOnScroll = true,
  }: { children: Snippet; hideOnScroll?: boolean } = $props();
  const isResources = $derived(/\/resources(\/|$)/.test(page.url.pathname));
</script>

<LandingSession>
  <div
    class="
      flex min-h-screen flex-col font-sans text-foreground
      {isResources ? 'bg-resource-surface' : 'bg-background'}
    "
  >
    <Header {hideOnScroll} variant={isResources ? "resources" : "default"} />
    <main id="main-content" tabindex="-1" class="mt-24 flex-1 scroll-mt-24">
      {@render children()}
    </main>
    <Footer showFunding={!isResources} />
  </div>
</LandingSession>
