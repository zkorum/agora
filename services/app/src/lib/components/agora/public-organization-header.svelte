<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";

  import type { PostApiV1OrganizationProfileResponse } from "#lib/api/generated/types.gen.js";
  import { organizationHandleAccess } from "#lib/api/organization-handle.js";
  import * as m from "#lib/paraglide/messages.js";
  import { projectHttpsUrlSchema } from "$logic/agora/project-fields.js";
  import Button from "$ui/shared/button.svelte";
  import RefreshButton from "$ui/shared/refresh-button.svelte";

  import AbuseMenu from "./abuse-menu.svelte";
  import { profileHref } from "./organization-links.js";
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
  const permission = createQuery(() =>
    organizationHandleAccess({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      organizationSlugId: profile.organizationSlugId,
    }),
  );
  const canEdit = $derived(
    session.identityStatus === "ready" &&
      session.userId &&
      permission.isSuccess &&
      !permission.isFetching &&
      permission.data?.organizationHandle === profile.organizationHandle,
  );
  const website = $derived(
    projectHttpsUrlSchema.safeParse(profile.websiteUrl).data,
  );
  let cover = $derived(profile.coverImageUrl);

  function refresh() {
    return Promise.all([
      onrefresh(),
      permission.isEnabled && permission.refetch({ cancelRefetch: false }),
    ]);
  }
</script>

<header
  class="
    grid min-w-0 grid-cols-1 justify-items-start gap-3 rounded-xl border
    border-sky-lighter bg-sky-white p-5
    md:p-8
  "
>
  {#if cover}
    <img
      src={cover}
      alt=""
      referrerpolicy="no-referrer"
      class="h-40 w-full rounded-lg object-cover"
      onerror={() => (cover = undefined)}
    />
  {/if}
  <div class="flex w-full flex-wrap items-start justify-between gap-2">
    <ParticipantCreditMark
      credit={{ name: profile.displayName, image: profile.imageUrl }}
      size="tile"
    />
    <div class="flex max-w-full flex-wrap items-center gap-1">
      <RefreshButton onrefresh={refresh} />
      {#if canEdit}
        <Button
          href={profileHref(profile.organizationSlugId)}
          aria-label={m.org_profile_edit()}
          size="control"
          variant="ghost"
        >
          <span class="icon-[lucide--pencil] size-4" aria-hidden="true"></span>
          {m.org_public_edit()}
        </Button>
      {/if}
      <AbuseMenu
        target={{
          kind: "organization",
          organizationSlugId: profile.organizationSlugId,
          organizationHandle: profile.organizationHandle,
          field: "other",
        }}
        displayedText={[profile.displayName, profile.description, website].join(
          "\n",
        )}
      />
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
      target="_blank"><bdi dir="ltr">{website}</bdi></Button
    >
  {/if}
</header>
