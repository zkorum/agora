<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    invalidateProjectBannerViews,
    matchesProjectBanner,
    projectBannerOptions,
    type ProjectBannerState,
    type SaveProjectBanner,
    saveProjectBanner,
    uploadProjectBanner,
  } from "#lib/api/project-banner.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsUnavailable,
  } from "#lib/api/project-management-settings.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import * as m from "#lib/paraglide/messages.js";
  import {
    organizationImageMaxBytes,
    organizationImageTypes,
  } from "$logic/agora/organization-profile.js";
  import {
    type ProjectBannerGradient,
    projectBannerGradients,
  } from "$ui/agora/project-banner.js";
  import ProjectBanner from "$ui/agora/project-banner.svelte";
  import Button from "$ui/shared/button.svelte";
  import GradientPicker from "$ui/shared/gradient-picker.svelte";
  import ImagePicker from "$ui/shared/image-picker.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { throwIfAborted } from "../../../../../shared/src/browser/abort.js";
  import { getProjectManagementSession } from "./project-management-session.js";

  let {
    projectSlugId,
    userId,
    disabled,
  }: {
    projectSlugId: string;
    userId: string;
    disabled: boolean;
  } = $props();

  type GradientSelection = ProjectBannerGradient | "automatic";
  type Draft = { revision: string } & (
    | { kind: "replace"; file: File; assetSlugId?: string }
    | Exclude<SaveProjectBanner["change"], { kind: "replace" }>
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
  let savedRevision = $state<string>();
  let draft = $state.raw<Draft>();
  let issue = $state.raw<Issue>();
  let validating = $state(false);
  let candidateRevision: string | undefined;
  let saveController = $state.raw<AbortController>();
  let checking = $state(false);
  let mounted = true;
  const client = $derived(
    session.userId === userId ? session.client : undefined,
  );
  const saving = $derived(saveController !== undefined);
  const busy = $derived(saving || checking);
  const frozen = $derived(
    disabled ||
      !client ||
      busy ||
      issue?.kind === "checking" ||
      issue?.kind === "conflict",
  );
  const file = $derived(draft?.kind === "replace" ? draft.file : undefined);
  const options = $derived(
    projectBannerOptions({
      client,
      userId,
      projectSlugId,
      refetchOnReconnect: issue?.kind !== "checking",
      verifyScope,
      onError: session.reportSessionError,
      onDenied: revoke,
    }),
  );
  const read = createQuery(() => options);
  const readKey = $derived(options.queryKey);
  const shownUrl = $derived(draft ? undefined : read.data?.banner?.url);
  const gradients = $derived(projectBannerGradients());
  const selection = $derived.by((): GradientSelection | undefined => {
    if (draft?.kind === "gradient") return draft.gradient;
    if (draft?.kind === "remove") return "automatic";
    if (file || shownUrl) return undefined;
    return read.data?.gradient ?? "automatic";
  });
  const canSave = $derived(
    !frozen &&
      !validating &&
      !read.isFetching &&
      read.isSuccess &&
      !!read.data &&
      !!draft &&
      (draft.kind !== "replace" || read.data.uploadsEnabled),
  );

  function verifyScope(signal: AbortSignal) {
    throwIfAborted(signal);
    if (!isCurrent()) throw new SessionChangedError();
  }
  function isCurrent() {
    return mounted && session.userId === userId;
  }
  const focusStatus: Attachment<HTMLElement> = (node) => {
    if (
      document.activeElement === document.body ||
      node.closest("section")?.contains(document.activeElement)
    )
      node.focus();
  };
  function restoreRetryFocus() {
    if (
      read.isSuccess &&
      document.getElementById(`${id}-retry`)?.contains(document.activeElement)
    )
      void focusPicker();
  }
  $effect.pre(restoreRetryFocus);
  async function focusPicker() {
    await tick();
    if (!isCurrent()) return;
    const controls = document.getElementById(`${id}-controls`);
    const target =
      controls?.querySelector<HTMLElement>(
        ':enabled[aria-checked="true"], :enabled[aria-pressed="true"]',
      ) ??
      controls?.querySelector<HTMLInputElement>('input[type="file"]:enabled') ??
      controls?.querySelector<HTMLElement>("button:enabled") ??
      document.getElementById(`${id}-heading`);
    target?.focus();
  }
  export function clearDraft() {
    draft = undefined;
    issue = undefined;
    validating = false;
    candidateRevision = undefined;
  }
  export function isDirty() {
    return draft !== undefined;
  }
  export function isBusy() {
    return busy || validating;
  }
  function revoke(readingQueryKey?: readonly unknown[]) {
    saveController?.abort();
    clearDraft();
    clearUnavailableProjectSettings({
      cache,
      userId,
      projectSlugId,
      readingQueryKey,
    });
  }
  onDestroy(() => {
    mounted = false;
    saveController?.abort();
  });

  function trackValidation(pending: boolean) {
    validating = pending;
    if (pending) {
      savedRevision = undefined;
      candidateRevision = draft?.revision ?? read.data?.revision;
    }
  }
  function selectFile(file: File | undefined) {
    if (!file || !candidateRevision || frozen || !read.data?.uploadsEnabled)
      return;
    draft = {
      kind: "replace",
      file,
      revision: candidateRevision,
    };
    issue = undefined;
  }
  function selectGradient(value: GradientSelection) {
    if (!read.data || frozen || validating) return;
    savedRevision = undefined;
    const change: SaveProjectBanner["change"] =
      value === "automatic"
        ? { kind: "remove" }
        : { kind: "gradient", gradient: value };
    draft = matchesProjectBanner({ state: read.data, change })
      ? undefined
      : { ...change, revision: draft?.revision ?? read.data.revision };
    issue = undefined;
  }
  function remove() {
    selectGradient("automatic");
    void focusPicker();
  }
  function useSaved() {
    clearDraft();
    void focusPicker();
  }
  function keepEdit() {
    if (!draft || !read.data) return;
    draft =
      draft.kind !== "replace" &&
      matchesProjectBanner({ state: read.data, change: draft })
        ? undefined
        : { ...draft, revision: read.data.revision };
    issue = undefined;
    void focusPicker();
  }
  function confirmed(data: ProjectBannerState) {
    void cache.cancelQueries({ queryKey: readKey, exact: true });
    cache.setQueryData(readKey, data);
    invalidateProjectBannerViews({ cache, userId, projectSlugId, data });
    clearDraft();
    savedRevision = data.revision;
  }
  async function check() {
    if (!isCurrent() || busy || issue?.kind !== "checking") return;
    checking = true;
    try {
      await checkOutcome(issue);
    } finally {
      checking = false;
    }
  }
  async function checkOutcome(attempt: Extract<Issue, { kind: "checking" }>) {
    await cache.cancelQueries({ queryKey: readKey, exact: true });
    if (!isCurrent() || attempt !== issue) return;
    let response;
    try {
      response = await read.refetch({ throwOnError: true });
    } catch {
      return;
    }
    if (
      !isCurrent() ||
      attempt !== issue ||
      !response.isSuccess ||
      !response.data
    )
      return;
    if (
      attempt.uncertain &&
      matchesProjectBanner({ state: response.data, change: attempt.change })
    ) {
      confirmed(response.data);
    } else {
      issue = {
        kind:
          attempt.revision === response.data.revision ? "failed" : "conflict",
      };
    }
  }
  async function save() {
    const activeClient = client;
    const edit = draft;
    if (!activeClient || !edit || !canSave || !read.data) return;
    if (edit.revision !== read.data.revision) {
      issue = { kind: "conflict" };
      return;
    }
    const controller = new AbortController();
    saveController = controller;
    const { signal } = controller;
    issue = undefined;
    let change: SaveProjectBanner["change"] | undefined;
    try {
      if (edit.kind === "remove") {
        change = { kind: "remove" };
      } else if (edit.kind === "gradient") {
        change = { kind: "gradient", gradient: edit.gradient };
      } else {
        let assetSlugId = edit.assetSlugId;
        if (!assetSlugId) {
          assetSlugId = await uploadProjectBanner({
            client: activeClient,
            projectSlugId,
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
          projectSlugId,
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
        await checkOutcome(issue);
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
      if (saveController === controller) saveController = undefined;
    }
  }
</script>

<svelte:window ononline={check} />

<section
  aria-labelledby={`${id}-heading`}
  class="grid min-w-0 grid-cols-1 gap-4"
>
  <div class="grid gap-1">
    <h3
      id={`${id}-heading`}
      data-project-banner
      tabindex="-1"
      class="text-lg font-semibold"
    >
      {m.project_banner_title()}
    </h3>
    <p class="text-ink-light">{m.project_banner_description()}</p>
  </div>
  {#if read.data === null}
    <p role="status">{m.project_create_not_found()}</p>
  {:else if showReadRetry(read) && issue?.kind !== "checking" && !busy}
    <div id={`${id}-retry`} data-banner-recovery>
      <ReadRetry
        message={m.project_banner_read_failed()}
        loading={read.isFetching}
        retry={() => void read.refetch()}
      />
    </div>
  {:else if !read.data}
    <div
      role="progressbar"
      aria-label={m.project_banner_title()}
      class="@container grid gap-3"
    >
      <Skeleton class="aspect-project-banner h-auto w-full rounded-xl" />
      <div class="flex items-center justify-between">
        <Skeleton class="w-20" />
        <Skeleton class="h-10 w-28 rounded-full" />
      </div>
      <div
        class="
          grid grid-cols-2 gap-3
          @2xs:grid-cols-3
        "
      >
        {#each gradients as gradient (gradient.value)}
          <div class="grid justify-items-center gap-1.5">
            <Skeleton
              class="
                h-12 w-full rounded-xl
                @sm:h-14
              "
            />
            <Skeleton class="h-5 w-1/2" />
          </div>
        {/each}
      </div>
      <Skeleton class="h-10 w-36" />
      <Skeleton class="w-3/4" />
    </div>
  {/if}

  {#if read.data}
    {#if issue?.kind === "checking" && !saving}
      <p role="status" tabindex="-1" {@attach focusStatus}
        >{m.project_banner_unconfirmed()}</p
      >
      <Button
        type="button"
        variant="neutral"
        size="control"
        loading={checking}
        data-banner-action
        disabled={!checking && read.isFetching}
        onclick={check}>{m.project_create_check_again()}</Button
      >
    {:else if issue?.kind === "conflict"}
      <div class="grid gap-2 rounded-xl border border-sky-lighter p-4">
        <p role="status" tabindex="-1" {@attach focusStatus}
          >{m.project_banner_conflict()}</p
        >
        <p class="font-semibold">{m.mapping_draft_current()}</p>
        <ProjectBanner
          class="aspect-project-banner w-full rounded-xl"
          gradient={read.data.gradient ?? read.data.automaticGradient}
          src={read.data.banner?.url}
          previewAlt={m.project_header_background_preview()}
        />
        {#if !read.data.banner}
          {@const current = read.data.gradient}
          <p class="text-sm text-ink-light">
            {current
              ? gradients.find((item) => item.value === current)?.label
              : m.project_banner_automatic()}
          </p>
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
            data-banner-action
            onclick={keepEdit}>{m.project_banner_keep_edit()}</Button
          >
        </div>
      </div>
    {:else if issue && issue.kind !== "checking"}
      <p role="alert" tabindex="-1" {@attach focusStatus}
        >{issue.kind === "invalid-image"
          ? m.org_image_requirements()
          : m.project_banner_save_failed()}</p
      >
    {/if}
    <div id={`${id}-controls`} data-banner-recovery>
      <ImagePicker
        {id}
        label={m.project_header_background()}
        hideLabel
        value={file}
        hasImage={shownUrl !== undefined}
        alternativeSelection={selection ?? "image"}
        disabled={frozen || !read.data.uploadsEnabled}
        maxBytes={organizationImageMaxBytes}
        dropArea={{
          compactPreview: "above",
          label: m.org_drop(),
          types: organizationImageTypes,
          requirements: m.org_image_requirements(),
        }}
        onValueChange={selectFile}
        onPendingChange={trackValidation}
      >
        {#snippet renderPreview(attachPreview)}
          <div class="grid min-w-0 grid-cols-1 gap-3 pb-2">
            <ProjectBanner
              class="aspect-project-banner w-full rounded-xl"
              gradient={selection && selection !== "automatic"
                ? selection
                : read.data?.automaticGradient}
              src={shownUrl}
              {attachPreview}
              previewAlt={m.project_header_background_preview()}
            />
            <GradientPicker
              label={m.project_banner_gradient()}
              items={gradients}
              automatic={{
                value: "automatic",
                label: m.project_banner_automatic(),
              }}
              value={selection}
              disabled={frozen || validating}
              onValueChange={selectGradient}
            />
            {#if !read.data?.uploadsEnabled}
              <p role="status">{m.org_profile_uploads_disabled()}</p>
            {/if}
          </div>
        {/snippet}
        {#snippet actions()}
          {#if file ?? shownUrl}
            <Button
              type="button"
              variant="quiet"
              size="control"
              disabled={frozen || validating}
              onclick={remove}>{m.image_picker_remove()}</Button
            >
          {/if}
        {/snippet}
      </ImagePicker>
    </div>
  {/if}
  {#if draft}
    <div class="flex flex-wrap items-center justify-end gap-3">
      {#if issue?.kind !== "conflict" && issue?.kind !== "checking"}
        <Button
          type="button"
          variant="neutral"
          size="control"
          disabled={busy || validating}
          onclick={useSaved}>{m.project_banner_use_saved()}</Button
        >
      {/if}
      <Button
        type="button"
        size="control"
        loading={saving}
        data-banner-action
        disabled={!saving && !canSave}
        onclick={save}>{m.project_banner_save()}</Button
      >
    </div>
  {:else if savedRevision && savedRevision === read.data?.revision}
    <p
      role="status"
      tabindex="-1"
      class="text-sm text-ink-light"
      {@attach focusStatus}
    >
      {m.project_banner_saved()}
    </p>
  {/if}
</section>
