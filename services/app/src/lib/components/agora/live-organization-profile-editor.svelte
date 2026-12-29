<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy, tick, untrack } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    denyOrganizationProfileAccess,
    organizationRosterKey,
  } from "#lib/api/organization-management-cache.js";
  import {
    isOrganizationProfileDenied,
    type OrganizationProfileEdit,
    organizationProfileEditOptions,
    type OrganizationProfileImageField,
    type OrganizationProfileLocalization,
    type OrganizationProfileSave,
    type OrganizationProfileText,
    sameOrganizationProfileText,
    saveOrganizationProfile,
    stageOrganizationProfileImage,
  } from "#lib/api/organization-profile-edit.js";
  import { refreshPublicProjectCredits } from "#lib/api/project-attributions.js";
  import { showReadRetry } from "#lib/api/safe-read-retry.js";
  import { SessionChangedError } from "#lib/api/session-changed-error.js";
  import { stageImages } from "#lib/api/stage-images.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    organizationImageMaxBytes,
    organizationImageTypes,
    organizationProfileSchema,
  } from "$logic/agora/organization-profile.js";
  import { exploreOrganizationHref } from "$logic/agora/participant-paths.js";
  import { getDisplayLanguageItems } from "$logic/shared/display-language.js";
  import { fileImagePreview } from "$logic/shared/file-image-preview.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import ImagePicker from "$ui/shared/image-picker.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import Select from "$ui/shared/select.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";

  import { ZodSupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";
  import { zodHttpsUrl } from "../../../../../shared/src/types/zod-url.js";
  import EditConflictDialog from "./edit-conflict-dialog.svelte";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import OrganizationCover from "./organization-cover.svelte";
  import OrganizationHandleEditor from "./organization-handle-editor.svelte";
  import OrganizationLogo from "./organization-logo.svelte";
  import {
    type OrganizationImageReplacement,
    type OrganizationProfileDraft,
    type ProfileChoices,
    type ProfileReview,
    type ProfileValue,
    reviewOrganizationProfile,
  } from "./organization-profile-review.js";
  import OrganizationUnavailable from "./organization-unavailable.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import WorkspacePageHeading from "./workspace-page-heading.svelte";

  let { organizationSlugId }: { organizationSlugId: string } = $props();
  const session = getProjectManagementSession();
  const cache = useQueryClient();
  const options = $derived(
    organizationProfileEditOptions({
      organizationSlugId,
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
    }),
  );
  const access = createQuery(() => options);
  const failed = $derived(showReadRetry(access));
  const denied = $derived(
    session.userId &&
      access.data === null &&
      access.isSuccess &&
      (!access.isFetching || access.isFetchedAfterMount),
  );
  const loading = $derived(
    !session.userId || (!access.data && !failed && !denied),
  );
  const saveButtonId = $props.id();
  const profileFormId = `${saveButtonId}-profile`;

  let draft = $state<OrganizationProfileDraft>();
  const stagedAssets = new WeakMap<OrganizationImageReplacement, string>();
  let logoPending = $state(false);
  let coverPending = $state(false);
  let pickerRevision = $state(0);
  let submitted = $state.raw<OrganizationProfileSave>();
  let review = $state.raw<Exclude<ProfileReview, { kind: "ready" }>>();
  let status = $state<
    | "idle"
    | "saving"
    | "checking"
    | "uncertain"
    | "failed"
    | "not-saved"
    | "saved"
  >("idle");
  const busy = $derived(status === "saving" || status === "checking");
  const pending = $derived(logoPending || coverPending);
  const frozen = $derived(
    busy || status === "uncertain" || review !== undefined,
  );
  const original = $derived(draft?.original ?? access.data?.original);
  const websiteUrl = $derived(
    draft?.websiteUrl ?? (draft?.base ?? access.data)?.websiteUrl ?? "",
  );
  const trimmedWebsiteUrl = $derived(websiteUrl.trim());
  const websiteInvalid = $derived(
    trimmedWebsiteUrl !== "" &&
      !zodHttpsUrl.safeParse(trimmedWebsiteUrl).success,
  );
  const originalLanguage = $derived(
    draft?.base.defaultLanguageCode ?? access.data?.defaultLanguageCode,
  );
  const localizations = $derived(
    draft?.localizations ?? access.data?.localizations ?? [],
  );
  const languages = $derived(
    getDisplayLanguageItems({
      displayLocale: getLocale(),
      codes: ZodSupportedDisplayLanguageCodes.options,
    }),
  );
  const availableLanguages = $derived(
    languages.filter(
      ({ value }) =>
        value !== originalLanguage &&
        !localizations.some(({ languageCode }) => languageCode === value),
    ),
  );
  const dropArea = $derived({
    label: m.org_drop(),
    requirements: m.org_image_requirements(),
    types: organizationImageTypes,
  });
  const textFrom = ({ displayName, description }: OrganizationProfileText) => ({
    displayName: displayName.trim(),
    description: description.trim(),
  });
  const textChanges = $derived.by(() => {
    if (!draft) return undefined;
    const { base } = draft;
    const original = textFrom(draft.original);
    const localizations = draft.localizations
      .map((item) => ({ languageCode: item.languageCode, ...textFrom(item) }))
      .filter((item) => {
        const saved = base.localizations.find(
          ({ languageCode }) => languageCode === item.languageCode,
        );
        return (
          !saved || !sameOrganizationProfileText({ left: item, right: saved })
        );
      });
    return {
      websiteUrl:
        trimmedWebsiteUrl === (base.websiteUrl ?? "")
          ? undefined
          : trimmedWebsiteUrl,
      original: sameOrganizationProfileText({
        left: original,
        right: base.original,
      })
        ? undefined
        : original,
      localizations: localizations.length ? localizations : undefined,
    };
  });
  const dirty = $derived(
    textChanges?.websiteUrl !== undefined ||
      Boolean(
        textChanges?.original ??
        textChanges?.localizations ??
        draft?.images.logo ??
        draft?.images.cover,
      ),
  );
  const needsUpload = $derived(
    draft?.images.logo?.kind === "replace" ||
      draft?.images.cover?.kind === "replace",
  );
  const valid = $derived(
    !websiteInvalid &&
      Boolean(original?.displayName.trim()) &&
      localizations.every(({ displayName }) => Boolean(displayName.trim())) &&
      (!needsUpload || access.data?.uploadsEnabled === true),
  );

  function languageName(code: string) {
    return languages.find(({ value }) => value === code)?.label ?? code;
  }
  function edit(update: (value: OrganizationProfileDraft) => void) {
    if (!access.data || frozen) return;
    draft ??= {
      base: access.data,
      original: { ...access.data.original },
      localizations: access.data.localizations.map((item) => ({ ...item })),
      images: {},
    };
    update(draft);
    status = "idle";
    // Keep trailing whitespace while typing; only the submitted values are trimmed.
  }
  function editOriginal(update: (text: OrganizationProfileText) => void) {
    edit((value) => {
      update(value.original);
    });
  }

  const lifecycle = new AbortController();
  onDestroy(() => {
    lifecycle.abort();
  });
  const registration = getEditorRegistration();
  let continueNavigation = $state.raw<() => void>();
  function guard() {
    return registration?.({
      skipWhenClean: true,
      needsDecision: () =>
        !busy && (dirty || pending || status === "uncertain"),
      requestClose(afterClose) {
        continueNavigation = afterClose;
      },
    });
  }
  function reset() {
    draft = undefined;
    submitted = undefined;
    review = undefined;
    status = "idle";
    pickerRevision++;
  }
  function clearDeniedDraft() {
    if (access.data !== null) return;
    // The form is already hidden by the time the denied read clears its draft.
    untrack(reset);
    continueNavigation = undefined;
  }
  $effect(clearDeniedDraft);
  async function discard() {
    reset();
    const proceed = continueNavigation;
    continueNavigation = undefined;
    await tick();
    proceed?.();
  }

  function refreshProfileReaders() {
    refreshPublicProjectCredits(cache);
    const roster = { queryKey: [organizationRosterKey, session.userId] };
    void cache.cancelQueries(roster);
    void cache.invalidateQueries(roster);
  }
  function confirmed() {
    reset();
    status = "saved";
    refreshProfileReaders();
  }
  function applyReview({
    current,
    choices,
  }: {
    current: OrganizationProfileEdit;
    choices?: ProfileChoices;
  }) {
    if (!draft) return false;
    const result = reviewOrganizationProfile({
      draft,
      current,
      stagedAssets,
      choices,
    });
    if (result.kind !== "ready") {
      review = result;
      status = "idle";
      return false;
    }
    review = undefined;
    draft = result.draft;
    if (!dirty) {
      if (choices) reset();
      else confirmed();
      return false;
    }
    return true;
  }
  async function closeReview(choices?: ProfileChoices) {
    if (!review) return;
    if (choices) applyReview({ current: review.current, choices });
    else review = undefined;
    // The trigger was disabled during the read, before the dialog took focus.
    await tick();
    const save = document.getElementById(saveButtonId);
    if (save instanceof HTMLButtonElement) {
      if (save.disabled)
        document.getElementById(`${profileFormId}-name`)?.focus();
      else save.focus();
    }
  }
  function reconcile(current: OrganizationProfileEdit) {
    if (!submitted || !draft) return;
    submitted = undefined;
    // Compare every intended outcome, including exact staged asset IDs.
    // The API groups name and description in a single replacement object.
    if (applyReview({ current })) status = "not-saved";
    if (status !== "saved") refreshProfileReaders();
  }
  async function checkSave(rejected = false) {
    const userId = session.userId;
    const patch = submitted;
    if (!patch || !userId) return;
    const active = () =>
      !lifecycle.signal.aborted &&
      session.userId === userId &&
      submitted === patch;
    const filter = { queryKey: options.queryKey, exact: true };
    status = "checking";
    // A read already in flight before the save cannot confirm its outcome.
    await cache.cancelQueries(filter);
    if (!active()) return;
    const observed = await access.refetch();
    if (!active()) return;
    if (observed.data === null) reset();
    else if (observed.isError || !observed.data) {
      // A stale revision was definitely rejected. A failed reread must not
      // lock the draft as if this write could have committed.
      if (rejected) {
        submitted = undefined;
        status = "not-saved";
      } else status = "uncertain";
    } else reconcile(observed.data);
  }
  function reconcileRefresh() {
    const profile = access.data;
    if (!access.isSuccess || !profile) return;
    if (status === "uncertain") {
      // Reconnect or resume may have completed the read that previously failed.
      untrack(() => {
        reconcile(profile);
      });
    } else if (
      status === "idle" &&
      draft &&
      !dirty &&
      !pending &&
      draft.base.revision !== profile.revision
    ) {
      // Reverting every edit must not pin the form to an obsolete revision.
      untrack(reset);
    }
  }
  $effect(reconcileRefresh);
  async function save(event: SubmitEvent) {
    event.preventDefault();
    const userId = session.userId;
    const client = session.client;
    if (!userId || !client || !draft || !dirty || !valid || frozen || pending)
      return;
    const filter = { queryKey: options.queryKey, exact: true };
    const editing = draft;
    status = "checking";
    // Read before staging files. The write still checks this exact revision
    // under lock; changes racing this read go through read-only recovery.
    const latest = await access.refetch();
    if (
      lifecycle.signal.aborted ||
      session.userId !== userId ||
      draft !== editing
    )
      return;
    if (latest.data === null) {
      reset();
      return;
    }
    if (latest.isError || !latest.data) {
      status = "idle";
      return;
    }
    if (!applyReview({ current: latest.data })) return;
    if (!latest.data.uploadsEnabled && needsUpload) {
      status = "idle";
      return;
    }
    const current = draft;
    const active = () =>
      !lifecycle.signal.aborted &&
      session.userId === userId &&
      draft === current &&
      !!cache.getQueryData(filter.queryKey);
    const body: OrganizationProfileSave = {
      organizationSlugId,
      expectedRevision: current.base.revision,
      ...textChanges,
    };
    const fields: OrganizationProfileImageField[] = ["logo", "cover"];
    const replacements = fields.flatMap((field) => {
      const change = current.images[field];
      return change?.kind === "replace" ? [change] : [];
    });
    status = "saving";
    let data: OrganizationProfileEdit;
    try {
      await stageImages({
        files: replacements,
        stagedAssets,
        upload: ({ file, purpose }) =>
          stageOrganizationProfileImage({
            client,
            organizationSlugId: body.organizationSlugId,
            purpose,
            file,
            signal: lifecycle.signal,
          }),
        verifyScope() {
          if (!active()) throw new SessionChangedError();
        },
      });
      if (!active()) return;
      for (const field of fields) {
        const change = current.images[field];
        if (!change) continue;
        if (change.kind === "remove") {
          body[field] = { kind: "remove" };
          continue;
        }
        const assetSlugId = stagedAssets.get(change);
        if (!assetSlugId) throw new Error("Missing staged image ID");
        body[field] = { kind: "replace", assetSlugId };
      }
      submitted = body;
      data = await saveOrganizationProfile({
        client,
        body,
        getUserId: () => session.userId,
        signal: lifecycle.signal,
      });
    } catch (error) {
      if (session.userId !== userId) return;
      session.reportSessionError(error);
      if (isOrganizationProfileDenied(error)) {
        denyOrganizationProfileAccess({
          cache,
          userId,
          organizationSlugId: body.organizationSlugId,
        });
        return;
      }
      if (!active()) {
        if (submitted) {
          void cache.invalidateQueries(filter);
          refreshProfileReaders();
        }
        return;
      }
      if (submitted && (isUncertainWrite(error) || hasHttpStatus(error, 409))) {
        await checkSave(hasHttpStatus(error, 409));
      } else {
        if (submitted && hasHttpStatus(error, 410)) {
          for (const replacement of replacements)
            stagedAssets.delete(replacement);
        }
        submitted = undefined;
        status = "failed";
      }
      return;
    }
    if (session.userId !== userId) return;
    await cache.cancelQueries(filter);
    if (session.userId !== userId) return;
    if (active()) {
      cache.setQueryData<OrganizationProfileEdit | null>(
        filter.queryKey,
        (cached) => {
          if (!cached) return cached;
          const baseHandle = current.base.organizationHandle;
          return cached.organizationHandle !== baseHandle &&
            data.organizationHandle === baseHandle
            ? { ...data, organizationHandle: cached.organizationHandle }
            : data;
        },
      );
      confirmed();
    } else {
      void cache.invalidateQueries(filter);
      refreshProfileReaders();
    }
  }
</script>

{#if !denied}
  <header
    class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
  >
    <WorkspacePageHeading title={m.org_profile_edit()} />
    {#if session.userId && access.data}
      <Button
        href={exploreOrganizationHref(access.data.organizationHandle)}
        variant="unstyled"
        title={m.org_view_public()}
        class="
          inline-flex min-h-8 min-w-0 items-center gap-1.5 text-sm font-medium
          text-primary-dark
          hover:underline
        "
      >
        <span class="sr-only">{m.org_view_public()}</span>
        <bdi dir="ltr" class="wrap-anywhere"
          >@{access.data.organizationHandle}</bdi
        >
        <span
          class="icon-[lucide--arrow-up-right] size-4 shrink-0"
          aria-hidden="true"
        ></span>
      </Button>
    {/if}
  </header>
{/if}
<Panel>
  <div
    class="
      @container grid grid-cols-1 gap-5 wrap-anywhere
      [&_:is(button,input,textarea)]:scroll-mb-24
    "
  >
    {#if session.userId && failed && status !== "checking" && status !== "uncertain"}
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <p role="status">{m.org_profile_load_error()}</p>
        <Button
          variant="neutral"
          loading={access.isFetching}
          onclick={() => void access.refetch({ cancelRefetch: false })}
          >{m.auth_retry()}</Button
        >
      </div>
    {/if}
    {#if denied}
      <OrganizationUnavailable
        {organizationSlugId}
        rechecking={access.isFetching}
        mode="check-admin"
      />
    {:else if loading}
      <div
        class="flex items-center gap-4"
        role="progressbar"
        aria-label={m.org_profile()}
      >
        <Skeleton class="size-16 rounded-lg" />
        <Skeleton class="h-10 w-36" />
      </div>
    {:else if access.data && original}
      {@const profile = access.data}
      <div class="grid grid-cols-1 gap-3 border-b border-sky-lighter pb-4">
        {#key pickerRevision}
          {@render imagePicker(
            "logo",
            m.org_logo(),
            profile,
            (value) => (logoPending = value),
          )}
        {/key}
        {#if !profile.uploadsEnabled}
          <p class="text-sm text-ink-light"
            >{m.org_profile_uploads_disabled()}</p
          >
        {/if}
      </div>
    {/if}
    {#if session.userId && !denied}
      <!-- The handle has its own save and recovery flow. Associate the profile
         inputs with their form explicitly so the forms never nest. -->
      <fieldset class="grid min-w-0 grid-cols-1 gap-5">
        {#if originalLanguage}
          <legend
            class={localizations.length
              ? "mb-3 text-sm font-medium text-ink-light"
              : "sr-only"}
            dir="auto"
          >
            {m.org_profile_original({
              language: languageName(originalLanguage),
            })}
          </legend>
        {/if}
        <div
          class="
            grid min-w-0 grid-cols-1 items-start gap-4
            @lg:grid-cols-2
          "
        >
          {#if original}
            {@render nameField(original, editOriginal, profileFormId)}
          {:else if loading}
            <Skeleton class="h-20 w-full" />
          {/if}
          <OrganizationHandleEditor {organizationSlugId} />
        </div>
        {#if original}
          {@render descriptionField(original, editOriginal, profileFormId)}
        {/if}
      </fieldset>
    {/if}
    {#if session.userId && access.data && original}
      {@const profile = access.data}
      <form id={profileFormId} {@attach guard} onsubmit={save} class="contents">
        <Field
          label={m.org_website()}
          placeholder="https://example.org"
          bind:value={
            () => websiteUrl,
            (url: string) => {
              edit((value) => {
                value.websiteUrl = url;
              });
            }
          }
          error={websiteInvalid ? m.org_website_invalid() : undefined}
          inputProps={{
            type: "url",
            dir: "ltr",
            disabled: frozen,
            autocapitalize: "none",
            spellcheck: false,
          }}
        />
        {#key pickerRevision}
          {@render imagePicker(
            "cover",
            m.org_cover(),
            profile,
            (value) => (coverPending = value),
          )}
        {/key}
        {#each localizations as localization (localization.languageCode)}
          {@const editTranslation = (
            update: (text: OrganizationProfileText) => void,
          ) => {
            edit((value) => {
              const entry = value.localizations.find(
                ({ languageCode }) =>
                  languageCode === localization.languageCode,
              );
              if (entry) update(entry);
            });
          }}
          <fieldset
            class="
              grid min-w-0 grid-cols-1 gap-4 rounded-xl bg-sky-off-white p-4
            "
          >
            <legend class="float-start flex items-center gap-2 font-semibold">
              <span
                class="
                  icon-[lucide--languages] size-5 shrink-0 text-primary-dark
                "
                aria-hidden="true"
              ></span>
              <bdi>{languageName(localization.languageCode)}</bdi>
            </legend>
            {@render nameField(localization, editTranslation)}
            {@render descriptionField(localization, editTranslation)}
            {#if draft && !draft.base.localizations.some(({ languageCode }) => languageCode === localization.languageCode)}
              <Button
                variant="quiet"
                size="control"
                type="button"
                class="max-w-full justify-self-start"
                disabled={frozen}
                onclick={() => {
                  edit((value) => {
                    value.localizations = value.localizations.filter(
                      ({ languageCode }) =>
                        languageCode !== localization.languageCode,
                    );
                  });
                }}
                ><span class="whitespace-normal"
                  >{m.org_profile_remove_translation({
                    language: languageName(localization.languageCode),
                  })}</span
                ></Button
              >
            {/if}
          </fieldset>
        {/each}
        {#if availableLanguages.length}
          <Select
            type="single"
            items={availableLanguages}
            label={m.org_profile_add_translation()}
            placeholder={m.language_label()}
            variant="field"
            dir={getTextDirection()}
            value={undefined}
            disabled={frozen}
            onValueChange={(
              languageCode:
                OrganizationProfileLocalization["languageCode"] | undefined,
            ) => {
              if (languageCode)
                edit((value) => {
                  value.localizations.push({
                    languageCode,
                    displayName: "",
                    description: "",
                  });
                });
            }}
          />
        {/if}
        <div
          class={[
            `
              flex flex-wrap items-center justify-end gap-3 border-t
              border-sky-lighter bg-sky-white pt-3
            `,
            (dirty || status === "saved") &&
              !review &&
              "sticky bottom-0 z-10 -mb-3 pb-3",
          ]}
        >
          {#if status === "uncertain"}
            <p role="status" class="me-auto text-sm"
              >{m.org_write_uncertain()}</p
            >
            <Button
              type="button"
              size="control"
              variant="neutral"
              onclick={() => void checkSave()}>{m.org_check_again()}</Button
            >
          {:else if review?.kind === "language-changed"}
            <p role="status">{m.org_profile_conflict()}</p>
            <div
              class="
                grid w-full grid-cols-1 gap-3 rounded-lg border
                border-sky-lighter p-4
              "
            >
              <h3 class="font-semibold">{m.org_profile_latest()}</h3>
              <p
                >{m.org_profile_original({
                  language: languageName(review.current.defaultLanguageCode),
                })}</p
              >
              {@render reviewValue(review.current.original.displayName)}
              {@render reviewValue(review.current.original.description)}
            </div>
            <Button
              type="button"
              size="control"
              onclick={() => void closeReview()}
              >{m.editor_keep_editing()}</Button
            >
            <Button
              type="button"
              variant="neutral"
              size="control"
              onclick={reset}>{m.editor_discard_changes()}</Button
            >
          {:else}
            {#if status === "saved"}<p
                role="status"
                class="
                  me-auto flex items-center gap-2 text-sm text-primary-dark
                "
              >
                <span
                  class="icon-[lucide--check] size-4 shrink-0"
                  aria-hidden="true"
                ></span>
                {m.org_profile_saved()}
              </p>
            {:else if status === "failed"}<p
                role="alert"
                class="me-auto text-sm text-red-darkest"
                >{m.authoring_action_failed()}</p
              >
            {:else if status === "not-saved"}<p
                role="status"
                class="me-auto text-sm text-red-darkest"
                >{m.org_profile_not_saved()}</p
              >
            {/if}
            <Button
              id={saveButtonId}
              class="
                max-w-full
                max-sm:w-full
              "
              size="control"
              variant="solid"
              type="submit"
              loading={busy}
              disabled={pending || !dirty || !valid}
              ><span class="whitespace-normal">{m.org_save_profile()}</span
              ></Button
            >
          {/if}
        </div>
      </form>
    {:else if session.userId && loading}
      <Skeleton class="h-32 w-full" />
      <Skeleton class="h-12 w-full" />
    {/if}
  </div>
</Panel>

{#snippet nameField(
  text: OrganizationProfileText,
  update: (apply: (next: OrganizationProfileText) => void) => void,
  form?: string,
)}
  <Field
    label={m.org_name()}
    bind:value={
      () => text.displayName,
      (displayName: string) => {
        update((next) => {
          next.displayName = displayName;
        });
      }
    }
    inputProps={{
      form,
      id: form ? `${form}-name` : undefined,
      required: true,
      maxlength: organizationProfileSchema.shape.name.maxLength ?? undefined,
      disabled: frozen,
      dir: "auto",
    }}
  />
{/snippet}
{#snippet descriptionField(
  text: OrganizationProfileText,
  update: (apply: (next: OrganizationProfileText) => void) => void,
  form?: string,
)}
  <Field
    label={m.org_description()}
    multiline
    bind:value={
      () => text.description,
      (description: string) => {
        update((next) => {
          next.description = description;
        });
      }
    }
    textareaProps={{
      form,
      maxlength:
        organizationProfileSchema.shape.description.maxLength ?? undefined,
      disabled: frozen,
      dir: "auto",
    }}
  />
{/snippet}

{#snippet imagePicker(
  field: OrganizationProfileImageField,
  label: string,
  profile: OrganizationProfileEdit,
  onPendingChange: (value: boolean) => void,
)}
  {@const change = draft?.images[field]}
  {@const savedImage = (draft?.base ?? profile)[field]}
  {@const file = change?.kind === "replace" ? change.file : undefined}
  {@const disabled = frozen || !profile.uploadsEnabled}
  {@const savedUrl = !change ? savedImage?.url : undefined}
  <ImagePicker
    {label}
    {disabled}
    dropArea={{
      ...dropArea,
      compactPreview: field === "logo" ? "beside" : "above",
    }}
    maxBytes={organizationImageMaxBytes}
    value={file}
    hasImage={Boolean(savedImage && !change)}
    {onPendingChange}
    onValueChange={(file: File | undefined) => {
      if (file) {
        edit((value) => {
          value.images[field] = { kind: "replace", file, purpose: field };
        });
      }
    }}
  >
    {#snippet renderPreview(attachment)}
      {#if field === "logo"}
        <OrganizationLogo
          name={original?.displayName.trim()
            ? original.displayName
            : profile.original.displayName}
          image={attachment ?? savedUrl}
          alt={m.image_picker_preview({ label })}
          size="large"
        />
      {:else if attachment}
        <img
          {@attach attachment}
          alt={m.image_picker_preview({ label })}
          class="aspect-3/1 w-full rounded-lg object-cover"
        />
      {:else if savedUrl}
        <OrganizationCover
          src={savedUrl}
          alt={m.image_picker_preview({ label })}
          class="aspect-3/1 w-full rounded-lg object-cover"
        />
      {/if}
    {/snippet}
    {#snippet actions()}
      {#if change}
        <Button
          variant="quiet"
          size="control"
          class="max-w-full"
          type="button"
          disabled={frozen || pending}
          aria-label={m.org_profile_reset_image({ label })}
          onclick={() => {
            edit((value) => {
              value.images[field] = undefined;
            });
          }}
          ><span class="whitespace-normal"
            >{m.org_profile_reset_image({ label })}</span
          ></Button
        >
      {:else if savedImage}
        <Button
          variant="quiet"
          size="control"
          class="max-w-full"
          type="button"
          disabled={frozen || pending}
          aria-label={m.image_picker_remove_label({ label })}
          onclick={() => {
            edit((value) => {
              value.images[field] = { kind: "remove" };
            });
          }}
          ><span class="whitespace-normal">{m.image_picker_remove()}</span
          ></Button
        >
      {/if}
    {/snippet}
  </ImagePicker>
{/snippet}

{#snippet reviewValue(value: ProfileValue, key?: string)}
  {#if !value}
    <span class="italic">{m.editor_conflict_empty()}</span>
  {:else if typeof value === "string"}
    <span dir="auto" class="block wrap-anywhere whitespace-pre-wrap"
      >{value}</span
    >
  {:else if key === "logo"}
    <OrganizationLogo
      name={original?.displayName ?? ""}
      image={value instanceof File ? value : value.url}
      alt={value instanceof File ? value.name : ""}
      size="large"
    />
  {:else if value instanceof File}
    <img
      {@attach fileImagePreview(value)}
      alt={value.name}
      class="h-20 rounded-lg object-contain"
    />
  {:else}
    <OrganizationCover
      src={value.url}
      sizes="240px"
      alt=""
      class="h-20 rounded-lg object-contain"
    />
  {/if}
{/snippet}

{#if review?.kind === "conflict" && access.data}
  {@const labels = {
    displayName: m.org_name(),
    description: m.org_description(),
    websiteUrl: m.org_website(),
    translation: m.org_profile(),
    logo: m.org_logo(),
    cover: m.org_cover(),
  }}
  <EditConflictDialog
    conflicts={review.conflicts.map((item) => ({
      ...item,
      label: item.languageCode
        ? `${labels[item.field]} · ${languageName(item.languageCode)}`
        : labels[item.field],
    }))}
    renderValue={reviewValue}
    oncancel={() => void closeReview()}
    onresolve={closeReview}
  />
{/if}

<EditorDecisionDialog
  mode={continueNavigation ? "discard" : undefined}
  dir={getTextDirection()}
  oncancel={() => (continueNavigation = undefined)}
  onresolve={discard}
/>
