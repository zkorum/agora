<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    projectBannerOptions,
    type ProjectBannerState,
    type SaveProjectBanner,
    saveProjectBanner,
    uploadProjectBanner,
  } from "#lib/api/project-banner.js";
  import { projectManagementListKey } from "#lib/api/project-management-cache.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
  } from "#lib/api/project-management-settings.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    organizationImageMaxBytes,
    organizationImageTypes,
  } from "$logic/agora/organization-profile.js";
  import Button from "$ui/shared/button.svelte";
  import ImagePicker from "$ui/shared/image-picker.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    projectManagementSlugId,
    userId,
    disabled,
  }: {
    projectManagementSlugId: string;
    userId: string;
    disabled: boolean;
  } = $props();

  type Draft = { revision: string } & (
    { kind: "replace"; file: File; assetSlugId?: string } | { kind: "remove" }
  );
  type Issue =
    | { kind: "failed" | "conflict" | "invalid-image" }
    | {
        kind: "checking";
        uncertain: boolean;
        revision: string;
        change: SaveProjectBanner["change"];
      };

  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const id = $props.id();
  let opener = $state<HTMLButtonElement | null>(null);
  let open = $state(false);
  let saved = $state(false);
  let draft = $state.raw<Draft>();
  let issue = $state.raw<Issue>();
  let validating = $state(false);
  let operation = $state.raw<AbortController>();
  let mounted = true;
  const client = $derived(
    open && session.userId === userId ? session.client : undefined,
  );
  const busy = $derived(operation !== undefined);
  const frozen = $derived(
    busy || issue?.kind === "checking" || issue?.kind === "conflict",
  );
  const file = $derived(draft?.kind === "replace" ? draft.file : undefined);
  const options = $derived(
    projectBannerOptions({
      client,
      userId,
      projectManagementSlugId,
      refetchOnReconnect: issue?.kind !== "checking",
      verifyScope,
      onError: session.reportSessionError,
      onDenied: revoke,
    }),
  );
  const read = createQuery(() => options);
  const readKey = $derived(options.queryKey);
  const shownUrl = $derived(
    draft?.kind === "remove" ? undefined : read.data?.banner?.url,
  );

  function verifyScope(signal: AbortSignal) {
    signal.throwIfAborted();
    if (!isCurrent()) throw new SessionChangedError();
  }
  function isCurrent() {
    return mounted && open && session.userId === userId;
  }
  const focusStatus: Attachment<HTMLElement> = (node) => {
    node.focus();
  };
  async function focusPicker() {
    await tick();
    document.getElementById(id)?.focus();
  }
  function clearDraft() {
    draft = undefined;
    issue = undefined;
    validating = false;
  }
  function close() {
    void cache.cancelQueries({ queryKey: readKey, exact: true });
    clearDraft();
  }
  function revoke(readingQueryKey?: readonly unknown[]) {
    operation?.abort();
    clearDraft();
    clearUnavailableProjectSettings({
      cache,
      userId,
      projectManagementSlugId,
      readingQueryKey,
    });
  }
  onDestroy(() => {
    mounted = false;
    operation?.abort();
  });

  function select(selection: File | undefined) {
    if (!selection || !read.data) return;
    draft = {
      kind: "replace",
      file: selection,
      revision: draft?.revision ?? read.data.revision,
    };
    issue = undefined;
  }
  function remove() {
    if (!read.data) return;
    draft = read.data.banner
      ? { kind: "remove", revision: draft?.revision ?? read.data.revision }
      : undefined;
    issue = undefined;
    void focusPicker();
  }
  function useSaved() {
    clearDraft();
    void focusPicker();
  }
  function keepEdit() {
    if (!draft || !read.data) return;
    draft = { ...draft, revision: read.data.revision };
    issue = undefined;
    void focusPicker();
  }
  function confirmed(data: ProjectBannerState) {
    void cache.cancelQueries({ queryKey: readKey, exact: true });
    cache.setQueryData(readKey, data);
    for (const queryKey of [
      [projectManagementListKey, userId],
      ["participant-project-page"],
      ["explore-projects"],
      ["organization-pages"],
    ])
      void cache.invalidateQueries({ queryKey });
    clearDraft();
    open = false;
    saved = true;
  }
  async function checkOutcome() {
    const checking = issue;
    if (checking?.kind !== "checking") return;
    await cache.cancelQueries({ queryKey: readKey, exact: true });
    if (!isCurrent() || checking !== issue) return;
    const response = await read.refetch();
    if (
      !isCurrent() ||
      checking !== issue ||
      !response.isSuccess ||
      !response.data
    )
      return;
    const saved = response.data.banner;
    const matches =
      checking.change.kind === "remove"
        ? saved === undefined
        : saved?.assetSlugId === checking.change.assetSlugId;
    if (checking.uncertain && matches) {
      confirmed(response.data);
    } else {
      issue = {
        kind:
          checking.revision === response.data.revision ? "failed" : "conflict",
      };
    }
  }
  async function save() {
    const activeClient = client;
    const edit = draft;
    if (!activeClient || !edit || frozen || validating) return;
    const controller = new AbortController();
    operation = controller;
    const { signal } = controller;
    issue = undefined;
    let change: SaveProjectBanner["change"] | undefined;
    try {
      if (edit.kind === "remove") {
        change = { kind: "remove" };
      } else {
        let assetSlugId = edit.assetSlugId;
        if (!assetSlugId) {
          assetSlugId = await uploadProjectBanner({
            client: activeClient,
            projectManagementSlugId,
            file: edit.file,
            signal,
          });
          verifyScope(signal);
          draft = { ...edit, assetSlugId };
        }
        change = { kind: "replace", assetSlugId };
      }
      verifyScope(signal);
      const { data } = await saveProjectBanner({
        client: activeClient,
        body: {
          projectManagementSlugId,
          expectedRevision: edit.revision,
          change,
        },
        signal,
        throwOnError: true,
      });
      verifyScope(signal);
      confirmed(data);
    } catch (error) {
      if (!isCurrent() || signal.aborted) return;
      session.reportSessionError(error);
      if (isProjectSettingsUnavailable(error)) {
        revoke();
      } else if (
        change &&
        (isUncertainWrite(error) || hasHttpStatus(error, 409))
      ) {
        issue = {
          kind: "checking",
          uncertain: isUncertainWrite(error),
          revision: edit.revision,
          change,
        };
        await checkOutcome();
      } else {
        if (hasHttpStatus(error, 410) && draft?.kind === "replace") {
          draft = {
            kind: "replace",
            revision: draft.revision,
            file: draft.file,
          };
        }
        issue = {
          kind:
            !change && hasHttpStatus(error, 400) ? "invalid-image" : "failed",
        };
      }
    } finally {
      if (operation === controller) operation = undefined;
    }
  }
</script>

<svelte:window
  ononline={() => {
    if (!busy) void checkOutcome();
  }}
/>

<div class="flex flex-wrap items-center gap-3">
  <Button
    data-project-banner
    type="button"
    aria-haspopup="dialog"
    variant="neutral"
    size="control"
    bind:ref={opener}
    disabled={disabled || !session.client || session.userId !== userId}
    onclick={() => {
      saved = false;
      open = true;
    }}>{m.project_banner_title()}</Button
  >
  <span role="status" class="text-sm text-ink-light">
    {saved ? m.project_banner_saved() : ""}
  </span>
</div>

<EditorDialog
  bind:open
  dirty={draft !== undefined}
  {busy}
  title={m.project_banner_title()}
  description={m.project_banner_description()}
  closeLabel={m.workspace_dialog_close()}
  dir={getTextDirection()}
  onLocalClose={close}
  onNavigationDiscard={close}
  contentProps={{
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      opener?.focus();
    },
  }}
>
  <div class="grid gap-4 p-1">
    {#if read.data === null}
      <p role="status">{m.project_create_not_found()}</p>
    {:else if read.isError && issue?.kind !== "checking"}
      <p role="status">{m.project_banner_read_failed()}</p>
      <Button
        type="button"
        variant="neutral"
        size="control"
        disabled={read.isFetching}
        onclick={() => read.refetch()}>{m.auth_retry()}</Button
      >
    {:else if !read.data}
      <p role="status">{m.selector_loading()}</p>
    {/if}

    {#if read.data}
      {#if issue?.kind === "checking"}
        <p role="status" tabindex="-1" {@attach focusStatus}
          >{m.project_banner_unconfirmed()}</p
        >
        <Button
          type="button"
          variant="neutral"
          size="control"
          disabled={busy || read.isFetching}
          onclick={checkOutcome}>{m.project_create_check_again()}</Button
        >
      {:else if issue?.kind === "conflict"}
        <div class="grid gap-2 rounded-xl border border-sky-lighter p-4">
          <p role="status" tabindex="-1" {@attach focusStatus}
            >{m.project_banner_conflict()}</p
          >
          <p class="font-semibold">{m.mapping_draft_current()}</p>
          {#if read.data.banner}
            <img
              class="aspect-878/170 w-full rounded-lg object-cover"
              src={read.data.banner.url}
              alt={m.project_header_background_preview()}
            />
          {:else}
            <p>{m.project_banner_no_image()}</p>
          {/if}
          <div class="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="neutral"
              size="control"
              onclick={useSaved}>{m.project_banner_use_saved()}</Button
            >
            <Button
              type="button"
              variant="neutral"
              size="control"
              onclick={keepEdit}>{m.project_banner_keep_edit()}</Button
            >
          </div>
        </div>
      {:else if issue}
        <p role="alert" tabindex="-1" {@attach focusStatus}
          >{issue.kind === "invalid-image"
            ? m.org_image_requirements()
            : m.project_banner_save_failed()}</p
        >
      {/if}
      {#if !read.data.uploadsEnabled}
        <p role="status">{m.org_profile_uploads_disabled()}</p>
      {/if}
      <ImagePicker
        {id}
        label={m.project_header_background()}
        value={file}
        hasImage={shownUrl !== undefined}
        disabled={frozen || !read.data.uploadsEnabled}
        maxBytes={organizationImageMaxBytes}
        dropArea={{
          label: m.image_picker_choose(),
          types: organizationImageTypes,
          requirements: m.org_image_requirements(),
        }}
        onValueChange={select}
        onPendingChange={(pending: boolean) => {
          validating = pending;
        }}
      >
        {#snippet renderPreview(attachPreview)}
          <div
            class="
              relative aspect-878/170 min-h-20 overflow-hidden rounded-xl
              gradient-border-light
            "
          >
            {#if attachPreview}
              <img
                class="absolute inset-0 size-full object-cover"
                {@attach attachPreview}
                alt={m.project_header_background_preview()}
              />
            {:else if shownUrl}
              <img
                class="absolute inset-0 size-full object-cover"
                src={shownUrl}
                alt={m.project_header_background_preview()}
              />
            {/if}
          </div>
        {/snippet}
        {#snippet actions()}
          <Button
            type="button"
            variant="quiet"
            size="control"
            disabled={frozen || (!file && !shownUrl)}
            onclick={remove}>{m.image_picker_remove()}</Button
          >
        {/snippet}
      </ImagePicker>
    {/if}
  </div>
  {#snippet footer(requestCancel)}
    <Button
      type="button"
      variant="neutral"
      size="control"
      disabled={busy}
      onclick={requestCancel}>{m.project_create_cancel()}</Button
    >
    <Button
      type="button"
      size="control"
      disabled={!draft || !read.data || validating || frozen}
      onclick={save}
      >{busy
        ? m.project_workspace_settings_saving()
        : m.project_banner_save()}</Button
    >
  {/snippet}
</EditorDialog>
