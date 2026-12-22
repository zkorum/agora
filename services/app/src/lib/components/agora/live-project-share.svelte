<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, type Snippet, tick } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
  } from "#lib/api/project-management-settings.js";
  import {
    type ListingChange,
    projectShareOptions,
    refreshProjectLinks,
    saveProjectListing,
    type ShareSettings,
  } from "#lib/api/project-share.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import SettingRow from "$ui/shared/setting-row.svelte";
  import {
    dismissToast,
    showStatusToast,
    showSuccessToast,
  } from "$ui/shared/toast.js";

  import { publicProjectSlugSchema } from "../../../../../shared/src/types/project-links.js";
  import ParticipantLinks from "./participant-links.svelte";
  import ProjectAddressField from "./project-address-field.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import ProjectShareControl from "./project-share-control.svelte";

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
    children: Snippet<[share: Snippet, linkSettings: Snippet | undefined]>;
  } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const locale = $derived(getDisplayLocale());
  let shareControl = $state.raw<{
    activeSurface(): "menu" | "qr" | undefined;
  }>();
  const shareSurface = $derived(shareControl?.activeSurface());
  let linksVisible = $state(false);
  const shareActive = $derived(shareSurface !== undefined || linksVisible);
  let submitting = $state<ListingChange["kind"] | "retry">();
  type AddressChange = Extract<ListingChange, { kind: "rename" | "remove" }>;
  let failure = $state<string>();
  let unavailable = $state<string>();
  let edit = $state<{ original: string | undefined; slug: string }>();
  let confirmation = $state<AddressChange>();
  let confirming = $state(false);
  const addressId = $props.id();

  async function editAddress(start: boolean) {
    const focus = document
      .getElementById(addressId)
      ?.contains(document.activeElement);
    const slug = settings?.publicSlug;
    edit = start ? { original: slug, slug: slug ?? "" } : undefined;
    failure = undefined;
    unavailable = undefined;
    if (focus) {
      await tick();
      const control = document.getElementById(addressId);
      control?.querySelector<HTMLElement>(start ? "input" : "button")?.focus();
    }
  }

  function observeLinks() {
    linksVisible = true;
    return () => {
      linksVisible = false;
      confirming = false;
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
  const shareKey = $derived(options.queryKey);
  const query = createQuery(() => ({
    ...options,
    enabled: shareActive && !!session.client && session.userId === userId,
  }));
  const settings = $derived(
    query.data?.shareable &&
      query.data.projectSlugId === projectSlugId &&
      session.userId === userId
      ? query.data
      : undefined,
  );
  const blocked = $derived(!!submitting || !!checking);
  const pendingKind = $derived(checking?.change.kind ?? submitting);
  const changingAddress = $derived(
    pendingKind === "rename" || pendingKind === "remove",
  );
  const listed = $derived(
    pendingKind === "publish" ||
      (pendingKind !== "unpublish" &&
        settings?.directoryVisibility === "listed"),
  );
  function setListed(checked: boolean) {
    if (!blocked && settings)
      void submit({ kind: checked ? "publish" : "unpublish" });
  }
  const canShare = $derived(
    query.data !== null && query.data?.shareable !== false,
  );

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
    const undo: ListingChange = listed
      ? { kind: "unpublish" }
      : { kind: "publish" };
    showSuccessToast({
      id,
      message: listed
        ? m.project_workspace_published()
        : m.project_workspace_unpublished(),
      action: {
        label: m.project_workspace_undo(),
        onClick: () => {
          if (current() && id === noticeId) void submit(undo);
        },
      },
    });
  }

  async function check() {
    const pending = checking;
    const result = await query.refetch();
    if (!current() || result.isError || !result.data?.shareable) return false;
    checking = undefined;
    if (!pending) return true;
    const { change } = pending;
    switch (change.kind) {
      case "rename":
        return result.data.publicSlug === change.publicSlug;
      case "remove":
        return result.data.publicSlug === undefined;
      case "publish":
        return result.data.directoryVisibility === "listed";
      case "unpublish":
        return result.data.directoryVisibility === "unlisted";
    }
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
      const project = { ...previous, ...data, publicSlug: data.publicSlug };
      await cache.cancelQueries({ queryKey: shareKey });
      if (!current() || !cache.getQueryData(shareKey)?.shareable) return false;
      cache.setQueryData(shareKey, project);
      refreshProjectLinks({
        cache,
        userId,
        project,
        previousSlug: previous.publicSlug,
      });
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
        if (
          current() &&
          !result.isError &&
          result.data?.shareable &&
          change.kind === "rename" &&
          result.data.publicSlug === change.expectedPublicSlug
        )
          unavailable = change.publicSlug;
      }
      return false;
    }
  }

  async function submit(change?: ListingChange) {
    if (submitting || (change && checking)) return;
    const previous = change ? settings : checking?.previous;
    const kind = change?.kind ?? checking?.change.kind;
    dismissToast(noticeId);
    submitting = change?.kind ?? "retry";
    failure = undefined;
    unavailable = undefined;
    try {
      const confirmed = change ? await save(change) : await check();
      if (!current()) return;
      const addressChange = kind === "rename" || kind === "remove";
      const message = addressChange
        ? m.project_address_error()
        : m.project_workspace_publication_error();
      if (!confirmed) failure = message;
      if (!confirmed && shareSurface !== "menu" && !linksVisible) {
        const id = noticeId;
        showStatusToast({
          id,
          message: checking ? m.settings_change_unconfirmed() : message,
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
        !addressChange &&
        previous &&
        settings &&
        previous.directoryVisibility !== settings.directoryVisibility
      )
        notifyVisibility(settings);
      if (confirmed && kind === "rename") void editAddress(false);
    } finally {
      submitting = undefined;
    }
  }
  function changeAddress(change: AddressChange) {
    if (blocked || !settings) return;
    if (change.expectedPublicSlug !== settings.publicSlug) return;
    if (!change.expectedPublicSlug) {
      void submit(change);
      return;
    }
    confirmation = change;
    confirming = true;
  }
  const stale = $derived(!!edit && edit.original !== settings?.publicSlug);
  const errorMessage = $derived(
    stale
      ? m.project_address_changed()
      : unavailable
        ? unavailable === edit?.slug
          ? m.project_address_unavailable()
          : undefined
        : failure,
  );
  const canRename = $derived(
    !!edit &&
      !stale &&
      edit.slug !== unavailable &&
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
  {:else if !settings || changingAddress}
    <div class="p-3"><LoadingStatus label={m.selector_loading()} /></div>
  {:else if !checking && errorMessage}
    <p role="alert" class="p-3 text-sm text-red-darkest">
      {errorMessage}
    </p>
  {/if}
{/snippet}

{#snippet share()}
  {#if canShare}
    <ProjectShareControl
      bind:this={shareControl}
      project={changingAddress ? undefined : settings}
      {projectTitle}
      {feedback}
      onopen={() => (failure = undefined)}
    />
  {/if}
{/snippet}

{#snippet linkSettings()}
  <div class="grid min-w-0 gap-4" {@attach observeLinks}>
    {@render feedback()}
    {#if settings}
      {@const project = settings}
      {#if !changingAddress}
        <ParticipantLinks {projectSlugId} publicSlug={project.publicSlug} />
      {/if}
      <div
        id={addressId}
        class="
          grid min-w-0 gap-4
          max-sm:mx-1
        "
      >
        {#if edit}
          {@const draft = edit}
          <ProjectAddressField bind:value={draft.slug} readonly={blocked} />
          <div
            class="
              flex flex-wrap gap-2
              *:scroll-my-2 *:whitespace-normal
            "
          >
            <Button
              id={`${addressId}-confirm`}
              aria-haspopup={draft.original ? "dialog" : undefined}
              size="control"
              variant="solid"
              loading={submitting === "rename"}
              disabled={submitting !== "rename" && (blocked || !canRename)}
              onclick={() => {
                changeAddress({
                  kind: "rename",
                  expectedPublicSlug: draft.original,
                  publicSlug: draft.slug,
                });
              }}
              >{draft.original
                ? m.project_workspace_rename()
                : m.project_address_add()}</Button
            >
            <Button
              size="control"
              variant="neutral"
              disabled={blocked}
              onclick={() => editAddress(false)}
              >{m.project_create_cancel()}</Button
            >
          </div>
        {:else}
          {@const slug = project.publicSlug}
          <div
            class="
              flex flex-wrap gap-2
              *:scroll-my-2 *:whitespace-normal
            "
          >
            <Button
              id={`${addressId}-edit`}
              size="control"
              variant="neutral"
              disabled={blocked}
              onclick={() => editAddress(true)}
              >{slug
                ? m.project_workspace_rename()
                : m.project_address_add()}</Button
            >
            {#if slug}
              <Button
                id={`${addressId}-remove`}
                aria-haspopup="dialog"
                size="control"
                variant="neutral"
                loading={submitting === "remove"}
                disabled={blocked && submitting !== "remove"}
                onclick={() => {
                  changeAddress({
                    kind: "remove",
                    expectedPublicSlug: slug,
                  });
                }}>{m.project_address_remove()}</Button
              >
            {/if}
          </div>
        {/if}
      </div>
      <SettingRow
        icon="globe"
        title={m.project_address_explore()}
        description={m.project_address_explore_hint()}
        bind:checked={() => listed, setListed}
        disabled={blocked}
      />
    {/if}
  </div>
  <Dialog
    internal
    bind:open={confirming}
    headingRole="confirmation"
    dir={getTextDirection()}
    title={confirmation?.kind === "remove"
      ? m.project_address_remove_title()
      : m.project_address_change_title()}
    description={m.project_address_warning()}
    closeLabel={m.workspace_dialog_close()}
    contentProps={{
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        const target = edit
          ? "confirm"
          : confirmation?.kind === "remove" && settings?.publicSlug
            ? "remove"
            : "edit";
        document
          .getElementById(`${addressId}-${target}`)
          ?.focus({ preventScroll: true });
      },
    }}
  >
    {#snippet footer()}
      <Button
        variant="neutral"
        size="control"
        onclick={() => (confirming = false)}>{m.project_create_cancel()}</Button
      >
      <Button
        variant="solid"
        size="control"
        disabled={blocked ||
          !confirmation ||
          confirmation.expectedPublicSlug !== settings?.publicSlug}
        onclick={() => {
          confirming = false;
          if (confirmation) void submit(confirmation);
        }}
        >{confirmation?.kind === "remove"
          ? m.project_address_remove()
          : m.project_workspace_rename()}</Button
      >
    {/snippet}
  </Dialog>
{/snippet}

{@render children(share, canShare ? linkSettings : undefined)}
