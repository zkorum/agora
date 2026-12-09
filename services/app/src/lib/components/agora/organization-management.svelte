<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { getOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";
  import NavigationRow from "$ui/shared/navigation-row.svelte";

  import { membersHref, profileHref, roleLabel } from "./organization-links.js";
  import OrganizationMembers from "./organization-members.svelte";
  import OrganizationProfileEditor from "./organization-profile-editor.svelte";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    organizationSlug,
    section = "overview",
  }: {
    organizationSlug: string;
    section?: "overview" | "members" | "profile";
  } = $props();
  const read = getOrganizationWorkspace();
  const workspace = $derived(read());
  const org = $derived(
    workspace?.organizations.find(
      (org) => org.organizationSlug === organizationSlug,
    ),
  );
  const role = $derived(org && workspace?.roleFor(org));
  const canEditProfile = $derived(org && workspace?.canEditProfile(org));
  const allowed = $derived(role && (section !== "profile" || canEditProfile));
  const title = $derived(
    !org || !allowed
      ? m.org_mine()
      : section === "profile"
        ? m.org_profile()
        : section === "members"
          ? m.org_members()
          : org.name,
  );
</script>

<svelte:head><title>{title} · Agora</title></svelte:head>
<div
  class="
    mx-auto grid w-full max-w-4xl gap-5 p-4
    md:p-10
  "
>
  <div class="grid min-w-0 gap-1">
    {#if section !== "overview" && org && allowed}<bdi
        class="text-sm text-ink-light">{org.name}</bdi
      >{/if}
    <WorkspacePageHeading {title} />
  </div>
  {#if workspace && org && role && allowed}
    {#if section === "overview"}
      <div class="grid gap-2">
        <p class="text-sm text-ink-light"
          >{m.org_your_role({ role: roleLabel[role]() })}</p
        >
        {#if org.description}<p dir="auto" class="max-w-prose wrap-anywhere"
            >{org.description}</p
          >{/if}
      </div>
      <ul
        class="
          divide-y divide-sky-lighter rounded-xl border border-sky-lighter
          bg-sky-white p-1
        "
      >
        <li
          ><NavigationRow
            href={membersHref(organizationSlug)}
            title={m.org_members()}
          /></li
        >
        {#if canEditProfile}<li
            ><NavigationRow
              href={profileHref(organizationSlug)}
              title={m.org_profile()}
            /></li
          >{/if}
        {#if org.listed}<li
            ><NavigationRow
              href={exploreOrganizationHref(organizationSlug)}
              title={m.org_view_public()}
            /></li
          >{/if}
      </ul>
    {:else}{#key org}
        {#if section === "members"}<OrganizationMembers {org} {workspace} />
        {:else}<OrganizationProfileEditor {org} {workspace} />{/if}
      {/key}{/if}
  {:else}
    <p role="status">{m.org_unavailable()}</p>
  {/if}
</div>
