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
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { participantProjectHref } from "$logic/agora/participant-paths.js";
  import { projectInvitationAddress } from "$logic/agora/project-publication.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Disclosure from "$ui/shared/disclosure.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import {
    dismissToast,
    showStatusToast,
    showSuccessToast,
  } from "$ui/shared/toast.js";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import ProjectAddressField from "./project-address-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectShareControl from "./project-share-control.svelte";
  import SettingsLink from "./settings-link.svelte";

  type Project = Extract<ShareSettings, { shareable: true }>;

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
  let confirmingRename = $state(false);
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
      confirmingRename = false;
      if (!submitting && !checking) edit = undefined;
    };
  }
  let checking = $state.raw<{ previous: Project; change: ListingChange }>();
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

  // The parent keys this component by account and project. Retire a notice
  // when the address or visibility changes, even on a background refresh.
  const noticeId = $derived(
    `${addressId}:${settings?.directoryVisibility}:${settings?.publicSlug}`,
  );
  function retireNotice() {
    const id = noticeId;
    return () => {
      dismissToast(id);
    };
  }
  $effect(retireNotice);

  function notifyVisibility(project: Project) {
    const id = noticeId;
    const listed = project.directoryVisibility === "listed";
    const undo: ListingChange | undefined = listed
      ? { kind: "unpublish" }
      : project.publicSlug
        ? { kind: "publish", publicSlug: project.publicSlug }
        : undefined;
    showSuccessToast({
      id,
      message: listed
        ? m.project_workspace_published()
        : m.project_workspace_unpublished(),
      action: undo && {
        label: m.project_workspace_undo(),
        onClick: () => {
          if (current() && id === noticeId) void submit(undo);
        },
      },
    });
  }

  function refreshViews(project: Project, previousSlug?: string) {
    // Initial reads have no cached slug to match and can survive invalidation.
    const standalonePages = { queryKey: ["conversation-page"] };
    void cache.cancelQueries(standalonePages);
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
      void cache.cancelQueries(publicPage);
      void cache.cancelQueries(brandedPages);
      if (slug === retired || project.directoryVisibility === "unlisted") {
        // Back or a transient error must not restore formerly public branding.
        // Drop the known-stale project and branded pages before the next read.
        cache.setQueriesData(publicPage, () => ({
          pages: [{ kind: "unavailable" }],
          pageParams: [undefined],
        }));
        cache.setQueriesData<ConversationPageRead>(brandedPages, (entry) =>
          entry?.kind === "available" ? { kind: "standalone" } : entry,
        );
        const brandedStandalone = {
          ...standalonePages,
          predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => {
            const entry = cache.getQueryData<ConversationPageRead>(queryKey);
            return (
              entry?.kind === "available" &&
              entry.conversation.publicProjectSlug === slug
            );
          },
        };
        cache.setQueriesData<ConversationPageRead>(
          brandedStandalone,
          (entry) =>
            entry?.kind === "available"
              ? {
                  ...entry,
                  conversation: {
                    ...entry.conversation,
                    publicProjectSlug: undefined,
                    // Legacy banner paths can reveal the former public address.
                    bannerImageUrl: undefined,
                  },
                }
              : entry,
        );
      }
      void cache.invalidateQueries(publicPage);
      void cache.invalidateQueries(brandedPages);
    }
    void cache.invalidateQueries(standalonePages);
  }

  async function check() {
    const pending = checking;
    const result = await query.refetch();
    if (!current() || result.isError || !result.data?.shareable) return false;
    checking = undefined;
    if (!pending) return true;
    const { previous, change } = pending;
    refreshViews(result.data, previous.publicSlug);
    const visibility =
      change.kind === "rename"
        ? previous.directoryVisibility
        : change.kind === "publish"
          ? "listed"
          : "unlisted";
    return (
      result.data.directoryVisibility === visibility &&
      result.data.publicSlug ===
        (change.kind === "unpublish" ? previous.publicSlug : change.publicSlug)
    );
  }

  async function save(change: ListingChange) {
    const previous = settings;
    if (!session.client || !current() || !previous || checking) return false;
    await cache.cancelQueries({ queryKey: shareKey });
    if (!current() || previous !== settings) return false;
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
        checking = { previous, change };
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
    const previous = change ? settings : checking?.previous;
    const kind = change?.kind ?? checking?.change.kind;
    dismissToast(noticeId);
    submitting = change?.kind ?? "retry";
    failed = false;
    try {
      const confirmed = change ? await save(change) : await check();
      if (!current()) return;
      failed = !confirmed;
      if (!confirmed && !open && !linksVisible) {
        const id = noticeId;
        showStatusToast({
          id,
          message: checking
            ? m.settings_change_unconfirmed()
            : m.project_workspace_publication_error(),
          action: checking && {
            label: m.project_create_check_again(),
            onClick: () => {
              if (current() && id === noticeId && checking) void submit();
            },
          },
        });
      }
      if (
        confirmed &&
        kind !== "rename" &&
        previous &&
        settings &&
        previous.directoryVisibility !== settings.directoryVisibility
      )
        notifyVisibility(settings);
      if (confirmed && edit && edit.slug === settings?.publicSlug)
        void editAddress();
    } finally {
      submitting = undefined;
    }
  }
  function rename() {
    if (!edit || !canRename || blocked) return;
    confirmingRename = false;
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
                <div
                  class="
                    flex flex-wrap gap-2
                    *:scroll-my-2 *:whitespace-normal
                  "
                >
                  <Button
                    id={`${addressId}-confirm`}
                    aria-haspopup="dialog"
                    size="control"
                    variant="solid"
                    loading={submitting === "rename"}
                    disabled={submitting !== "rename" &&
                      (blocked || !canRename)}
                    onclick={() => (confirmingRename = true)}
                    >{m.project_workspace_rename()}</Button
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
    <Dialog
      internal
      bind:open={confirmingRename}
      headingRole="confirmation"
      dir={getTextDirection()}
      title={m.project_workspace_rename_confirm_title()}
      description={m.project_workspace_rename_warning()}
      closeLabel={m.workspace_dialog_close()}
      contentProps={{
        onCloseAutoFocus: (event: Event) => {
          event.preventDefault();
          // A fast save can replace the editor before the dialog finishes closing.
          document
            .getElementById(edit ? `${addressId}-confirm` : addressId)
            ?.focus({ preventScroll: true });
        },
      }}
    >
      {#snippet footer()}
        <Button
          variant="neutral"
          size="control"
          onclick={() => (confirmingRename = false)}
          >{m.project_create_cancel()}</Button
        >
        <Button
          variant="solid"
          size="control"
          disabled={blocked || !canRename}
          onclick={rename}>{m.project_workspace_rename()}</Button
        >
      {/snippet}
    </Dialog>
  {/if}
{/snippet}

{@render children(share, linkSettings)}
