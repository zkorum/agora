<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import type { ConversationPageRead } from "#lib/api/conversation-page-query.js";
  import { refreshExploreProjects } from "#lib/api/explore-projects.js";
  import { refreshOrganizationProjectListings } from "#lib/api/organization-pages.js";
  import { refreshProjectInvitation } from "#lib/api/participant-project-page.js";
  import { projectManagementListKey } from "#lib/api/project-management-cache.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
  } from "#lib/api/project-management-settings.js";
  import {
    type ListingChange,
    projectShareOptions,
    saveProjectListing,
    type ShareSettings,
  } from "#lib/api/project-share.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { participantProjectHref } from "$logic/agora/participant-paths.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";
  import Button from "$ui/shared/button.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import ProjectAddressField from "./project-address-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectShareControl from "./project-share-control.svelte";
  import SettingsLink from "./settings-link.svelte";

  let {
    projectSlugId,
    projectTitle,
    userId,
    children,
  }: {
    projectSlugId: string;
    projectTitle: string;
    userId: string;
    children: Snippet<[share: Snippet, linkSettings: Snippet]>;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const locale = $derived(getDisplayLocale());
  let open = $state<boolean>(false);
  let linksVisible = $state(false);
  let submitting = $state<ListingChange["kind"] | "retry">();
  let failed = $state(false);
  let edit = $state<{ original: string; slug: string }>();
  const addressId = $props.id();

  async function editAddress(slug?: string) {
    // Don't steal focus if the facilitator moved on while the save was pending.
    const focus = document
      .getElementById(addressId)
      ?.contains(document.activeElement);
    edit = slug ? { original: slug, slug } : undefined;
    failed = false;
    if (focus) {
      await tick();
      const control = document.getElementById(addressId);
      (slug ? control?.querySelector("input") : control)?.focus();
    }
  }

  function observeLinks() {
    linksVisible = true;
    return () => {
      linksVisible = false;
      if (!submitting && !checking) edit = undefined;
    };
  }
  let checking = $state<
    Pick<
      Extract<ShareSettings, { shareable: true }>,
      "directoryVisibility" | "publicSlug"
    > & { previousSlug?: string }
  >();
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  const current = () => mounted && session.userId === userId;
  const options = $derived(
    projectShareOptions({
      client: session.client,
      userId,
      projectSlugId,
      current,
      onSessionError: session.reportSessionError,
      locale,
    }),
  );
  const shareKey = $derived(options.queryKey.slice(0, -1));
  const query = createQuery(() => ({
    ...options,
    enabled:
      (open || linksVisible) && !!session.client && session.userId === userId,
  }));
  const settings = $derived(
    query.data?.shareable &&
      query.data.projectSlugId === projectSlugId &&
      session.userId === userId
      ? query.data
      : undefined,
  );
  const blocked = $derived(!!submitting || !!checking);

  function refreshViews(
    project: Extract<ShareSettings, { shareable: true }>,
    previousSlug?: string,
  ) {
    const retired =
      previousSlug !== project.publicSlug ? previousSlug : undefined;
    const discovery = {
      cache,
      unlistedPublicSlug:
        project.directoryVisibility === "unlisted"
          ? project.publicSlug
          : retired,
    };
    void refreshExploreProjects(discovery);
    void refreshOrganizationProjectListings(discovery);
    void cache.invalidateQueries({
      queryKey: [projectManagementListKey, userId],
    });
    refreshProjectInvitation({
      cache,
      projectAddress: projectInvitationAddress(project.projectSlugId),
      directoryVisibility: project.directoryVisibility,
    });
    for (const slug of [retired, project.publicSlug]) {
      if (!slug) continue;
      const publicPage = {
        queryKey: ["participant-project-page", slug],
      };
      const brandedPages = {
        queryKey: ["branded-conversation-page", slug],
      };
      if (slug === retired || project.directoryVisibility === "unlisted") {
        // Back or a transient error must not restore formerly public branding.
        // Drop the known-stale project and branded pages before the next read.
        void cache.cancelQueries(publicPage);
        cache.setQueriesData(publicPage, () => ({
          pages: [{ kind: "unavailable" }],
          pageParams: [undefined],
        }));
        void cache.cancelQueries(brandedPages);
        cache.setQueriesData<ConversationPageRead>(brandedPages, (entry) =>
          entry?.kind === "available" ? { kind: "standalone" } : entry,
        );
        const brandedStandalone = {
          queryKey: ["conversation-page"],
          predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => {
            const entry = cache.getQueryData<ConversationPageRead>(queryKey);
            return (
              entry?.kind === "available" &&
              entry.conversation.publicProjectSlug === slug
            );
          },
        };
        void cache.cancelQueries(brandedStandalone);
        cache.setQueriesData<ConversationPageRead>(
          brandedStandalone,
          (entry) =>
            entry?.kind === "available"
              ? {
                  ...entry,
                  conversation: {
                    ...entry.conversation,
                    publicProjectSlug: undefined,
                  },
                }
              : entry,
        );
      }
      void cache.invalidateQueries(publicPage);
      void cache.invalidateQueries(brandedPages);
    }
    void cache.invalidateQueries({ queryKey: ["conversation-page"] });
  }

  async function check() {
    const change = checking;
    const result = await query.refetch();
    if (!current() || result.isError || !result.data?.shareable) return false;
    checking = undefined;
    if (!change) return true;
    const matches =
      result.data.directoryVisibility === change.directoryVisibility &&
      result.data.publicSlug === change.publicSlug;
    refreshViews(result.data, change.previousSlug);
    return matches;
  }

  async function save(change: ListingChange) {
    const previous = settings;
    if (!session.client || !current() || !previous || checking) return false;
    await cache.cancelQueries({ queryKey: shareKey });
    if (!current()) return false;
    try {
      const data = await saveProjectListing({
        client: session.client,
        locale,
        projectSlugId,
        change,
      });
      if (!current()) return false;
      // Only replace an extant, authorized result. A concurrent access denial
      // must win over a late acknowledgement.
      cache.setQueriesData<ShareSettings | null>(
        { queryKey: shareKey },
        (entry) => (entry?.shareable ? { ...entry, ...data } : entry),
      );
      refreshViews({ ...previous, ...data }, previous.publicSlug);
      return true;
    } catch (error) {
      if (!current()) return false;
      session.reportSessionError(error);
      if (isUncertainWrite(error)) {
        checking =
          change.kind === "rename"
            ? {
                directoryVisibility: previous.directoryVisibility,
                publicSlug: change.publicSlug,
                previousSlug: change.expectedPublicSlug,
              }
            : change.kind === "publish"
              ? { directoryVisibility: "listed", publicSlug: change.publicSlug }
              : {
                  directoryVisibility: "unlisted",
                  publicSlug: previous.publicSlug,
                };
        return await check();
      }
      if (isProjectSettingsUnavailable(error)) {
        clearUnavailableProjectSettings({
          cache,
          userId,
          projectSlugId,
        });
      } else if (hasHttpStatus(error, 409)) {
        const result = await query.refetch();
        if (current() && result.data?.shareable)
          refreshViews(result.data, previous.publicSlug);
      }
      return false;
    }
  }

  // Listing and address changes share a single outstanding operation, even
  // when the facilitator closes one surface and opens the other.
  async function submit(change?: ListingChange) {
    if (submitting || (change && checking)) return;
    submitting = change?.kind ?? "retry";
    failed = false;
    try {
      const confirmed = change ? await save(change) : await check();
      if (!current()) return;
      failed = !confirmed;
      if (confirmed && edit && edit.slug === settings?.publicSlug)
        void editAddress();
    } finally {
      submitting = undefined;
    }
  }
  function rename() {
    if (!edit || !canRename) return;
    void submit({
      kind: "rename",
      publicSlug: edit.slug,
      expectedPublicSlug: edit.original,
    });
  }
  const canRename = $derived(
    !!edit &&
      edit.original === settings?.publicSlug &&
      edit.original !== edit.slug &&
      publicProjectSlugSchema.safeParse(edit.slug).success,
  );
</script>

{#snippet feedback()}
  {#if showReadRetry(query) || submitting === "retry" || (checking && !query.isFetching)}
    <div class="p-3 text-sm">
      <ReadRetry
        message={checking
          ? m.settings_change_unconfirmed()
          : m.project_load_error()}
        label={checking ? m.project_create_check_again() : m.auth_retry()}
        loading={!!submitting || query.isFetching}
        retry={() => void submit()}
      />
    </div>
  {:else if !settings}
    <div class="p-3"><LoadingStatus label={m.selector_loading()} /></div>
  {:else if failed && !checking}
    <p role="alert" class="p-3 text-sm text-red-darkest">
      {m.project_workspace_publication_error()}
    </p>
  {/if}
{/snippet}

{#snippet share()}
  {#if query.data !== null && query.data?.shareable !== false}
    <ProjectShareControl
      bind:open
      project={settings}
      {projectTitle}
      {feedback}
      {blocked}
      {submitting}
      onopen={() => (failed = false)}
      onDirectoryVisibilityChange={submit}
    />
  {/if}
{/snippet}

{#snippet linkSettings()}
  {#if query.data !== null && query.data?.shareable !== false}
    <Disclosure label={m.management_link_and_slug()}>
      <div class="grid min-w-0 gap-4" {@attach observeLinks}>
        {@render feedback()}
        {#if settings}
          {@const project = settings}
          {#if project.directoryVisibility === "unlisted"}
            <SettingsLink
              label={m.project_workspace_invitation_link()}
              href={participantProjectHref(
                projectInvitationAddress(project.projectSlugId),
              )}
              hint={m.project_workspace_invitation_notice()}
            />
          {/if}
          {#if project.publicSlug}
            {#if edit}
              <div
                id={addressId}
                class="
                  grid min-w-0 gap-4
                  max-sm:mx-1
                "
              >
                <ProjectAddressField
                  bind:value={edit.slug}
                  readonly={blocked}
                />
                <p class="text-sm text-ink-light"
                  >{m.project_workspace_rename_warning()}</p
                >
                <div
                  class="
                    flex flex-wrap gap-2
                    *:scroll-my-2 *:whitespace-normal
                  "
                >
                  <Button
                    size="control"
                    variant="solid"
                    loading={submitting === "rename"}
                    disabled={submitting !== "rename" &&
                      (blocked || !canRename)}
                    onclick={rename}>{m.project_workspace_rename()}</Button
                  >
                  <Button
                    size="control"
                    variant="neutral"
                    disabled={blocked}
                    onclick={() => editAddress()}
                    >{m.project_create_cancel()}</Button
                  >
                  {#if project.directoryVisibility === "listed"}
                    <Button
                      href={participantProjectHref(project.publicSlug)}
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="quiet"
                      size="control"
                    >
                      <span
                        class="icon-[lucide--external-link] size-4"
                        aria-hidden="true"
                      ></span>
                      {m.project_workspace_view_live_page()}
                    </Button>
                  {/if}
                </div>
              </div>
            {:else}
              <SettingsLink
                label={m.project_workspace_public_address()}
                href={project.directoryVisibility === "listed"
                  ? participantProjectHref(project.publicSlug)
                  : undefined}
                slug={project.publicSlug}
              />
              <Button
                id={addressId}
                size="control"
                variant="neutral"
                class="
                  scroll-my-2 justify-self-start whitespace-normal
                  max-sm:mx-1
                "
                disabled={blocked}
                onclick={() => editAddress(project.publicSlug)}
                >{m.project_workspace_rename()}</Button
              >
            {/if}
          {/if}
        {/if}
      </div>
    </Disclosure>
  {/if}
{/snippet}

{@render children(share, linkSettings)}
