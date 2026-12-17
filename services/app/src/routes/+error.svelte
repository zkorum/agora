<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { deLocalizeUrl, localizeHref } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import { manageHref } from "$components/agora/management-navigation.js";
  import RouteError from "$components/shared/route-error.svelte";
  import { exploreHref, isEmbedRoute } from "$logic/agora/participant-paths.js";

  // Unmatched addresses have no route ID. Only use the section to choose a
  // known destination; the rest of the address may contain a private link.
  const path = $derived(deLocalizeUrl(page.url).pathname);
  const resources = $derived(path.startsWith("/resources/"));
  const destination = $derived.by(() => {
    if (isEmbedRoute(page.route.id) || page.route.id === "/activity-preview")
      return;
    if (path.startsWith("/manage/"))
      return { href: manageHref(), label: m.app_nav_projects() };
    if (resources)
      return { href: localizeHref("/resources"), label: m.nav_casestudies() };
    if (path === "/explore" || path === "/resources")
      return { href: localizeHref("/"), label: m.nav_home() };
    return { href: exploreHref(), label: m.app_nav_explore() };
  });
</script>

{#if page.route.id?.startsWith("/(agora)/") === true || page.route.id === "/activity-preview"}
  <!-- The root layout leaves the main landmark to these layouts. -->
  <main id="main-content" tabindex="-1">
    <RouteError {destination} />
  </main>
{:else}
  <RouteError
    {destination}
    notFoundTitle={resources ? m.resources_post_not_found() : undefined}
  />
{/if}
