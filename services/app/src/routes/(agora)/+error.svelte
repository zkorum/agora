<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { page } from "$app/state";
  import {
    isManagementRoute,
    manageHref,
    manageRoute,
  } from "$components/agora/management-navigation.js";
  import { organizationsHref } from "$components/agora/organization-links.js";
  import RouteError from "$components/shared/route-error.svelte";
  import {
    exploreHref,
    isEmbedRoute,
    isParticipantRoute,
  } from "$logic/agora/participant-paths.js";

  const activity = $derived(
    isParticipantRoute(page.route.id) && page.params.conversationSlugId,
  );
  const notFoundTitle = $derived.by(() => {
    if (activity) return m.participant_conversation_not_found();
    if (!isManagementRoute(page.route.id)) return;
    if (page.params.draftSlugId !== undefined)
      return m.project_draft_not_found();
    if (page.params.conversationSlugId !== undefined)
      return m.participant_conversation_not_found();
    if (page.params.projectSlugId !== undefined)
      return m.project_create_not_found();
  });
  const destination = $derived.by(() => {
    const id = page.route.id;
    if (isEmbedRoute(id)) return;
    if (isManagementRoute(id) && id !== manageRoute)
      return { href: manageHref(), label: m.app_nav_projects() };
    if (
      id?.startsWith("/(agora)/organizations/") ||
      id?.startsWith("/(agora)/invitations/")
    )
      return { href: organizationsHref(), label: m.org_mine() };
    if (id === "/(agora)/explore")
      return { href: localizeHref("/"), label: m.nav_home() };
    return { href: exploreHref(), label: m.app_nav_explore() };
  });
</script>

<RouteError
  {destination}
  {notFoundTitle}
  loadErrorTitle={activity
    ? m.participant_conversation_load_error()
    : undefined}
/>
