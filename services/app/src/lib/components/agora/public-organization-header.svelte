<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import type { PostApiV1OrganizationProfileResponse } from "#lib/api/generated/types.gen.js";
  import { organizationMembershipsQueryOptions } from "#lib/api/organization-roster.js";
  import * as m from "#lib/paraglide/messages.js";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { projectHttpsUrlSchema } from "$logic/agora/project-fields.js";
  import RoleViewLink from "$ui/agora/role-view-link.svelte";
  import Button from "$ui/shared/button.svelte";
  import { websiteLinkTarget } from "$ui/shared/link-target.js";
  import RefreshButton from "$ui/shared/refresh-button.svelte";

  import { organizationRoleHasCapability } from "../../../../../shared/src/organizationAccess.js";
  import AbuseMenu from "./abuse-menu.svelte";
  import { organizationImageFallback } from "./organization-image.js";
  import { membershipHref, profileHref } from "./organization-links.js";
  import ParticipantCreditMark from "./participant-credit-mark.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let {
    profile,
    onrefresh,
  }: {
    profile: Extract<
      PostApiV1OrganizationProfileResponse,
      { found: true }
    >["profile"];
    onrefresh: () => Promise<unknown>;
  } = $props();
  const session = getProjectManagementSession();
  const memberships = createQuery(() =>
    organizationMembershipsQueryOptions({
      client: session.client,
      locale: getDisplayLocale(),
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
    }),
  );
  const membership = $derived(
    session.identityStatus === "ready" &&
      session.userId &&
      memberships.isSuccess &&
      !memberships.isFetching
      ? memberships.data?.organizations.find(
          (org) => org.organizationSlugId === profile.organizationSlugId,
        )
      : undefined,
  );
  const canEdit = $derived(
    membership?.organizationHandle === profile.organizationHandle &&
      organizationRoleHasCapability({
        role: membership.role,
        capability: "organization_manage_profile",
      }),
  );
  const website = $derived(
    projectHttpsUrlSchema.safeParse(profile.websiteUrl).data,
  );
  let cover = $derived(profile.coverImageUrl);

  function refresh() {
    return Promise.all([
      onrefresh(),
      memberships.isEnabled && memberships.refetch({ cancelRefetch: false }),
    ]);
  }
</script>

<header
  class="
    grid min-w-0 grid-cols-1 justify-items-start gap-3 rounded-xl border
    border-sky-lighter bg-sky-white p-4
    sm:p-5
    md:p-8
  "
>
  {#if cover}
    {#key cover}
      <img
        src={cover}
        alt=""
        referrerpolicy="no-referrer"
        class="h-40 w-full rounded-lg object-cover"
        {@attach organizationImageFallback(() => (cover = undefined))}
      />
    {/key}
  {/if}
  <div class="flex w-full items-start gap-1">
    <ParticipantCreditMark
      credit={{ name: profile.displayName, image: profile.imageUrl }}
      size="tile"
    />
    <div
      class="
        flex min-w-0 flex-1 flex-wrap items-center justify-end
        md:gap-1
      "
    >
      {#if membership}
        <RoleViewLink
          href={membershipHref(membership.organizationSlugId)}
          view={membership.role}
        />
      {/if}
      <RefreshButton onrefresh={refresh} />
      <div
        class="
          flex max-w-full items-center
          md:gap-1
        "
      >
        {#if canEdit}
          <Button
            href={profileHref(profile.organizationSlugId)}
            aria-label={m.org_profile_edit()}
            size="control"
            variant="ghost"
            class="
              max-md:size-10 max-md:shrink-0
              max-md:[&&]:px-0
            "
          >
            <span
              class="icon-[lucide--pencil] size-4 shrink-0"
              aria-hidden="true"
            ></span>
            <span
              class="
                wrap-anywhere whitespace-normal
                max-md:hidden
              ">{m.org_public_edit()}</span
            >
          </Button>
        {/if}
        <AbuseMenu
          target={{
            kind: "organization",
            organizationSlugId: profile.organizationSlugId,
            organizationHandle: profile.organizationHandle,
            field: "other",
          }}
          displayedText={[
            profile.displayName,
            profile.description,
            website,
          ].join("\n")}
        />
      </div>
    </div>
  </div>
  <div class="grid max-w-full min-w-0 gap-1">
    <WorkspacePageHeading title={profile.displayName} />
    <bdi dir="ltr" class="text-sm wrap-anywhere text-ink-light"
      >@{profile.organizationHandle}</bdi
    >
  </div>
  {#if profile.description}
    <p
      dir="auto"
      class="max-w-prose wrap-anywhere whitespace-pre-line text-ink-light"
    >
      {profile.description}
    </p>
  {/if}
  {#if website}
    <Button
      variant="unstyled"
      class="max-w-full wrap-anywhere text-primary-base underline"
      href={website}
      rel="noopener noreferrer"
      target={websiteLinkTarget({ href: website, origin: page.url.origin })}
      ><bdi dir="ltr">{website}</bdi></Button
    >
  {/if}
</header>
