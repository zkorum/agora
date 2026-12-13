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
  import EditConflictDialog from "./edit-conflict-dialog.svelte";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import {
    type OrganizationProfileDraft,
    type ProfileChoices,
    type ProfileReview,
    type ProfileValue,
    reviewOrganizationProfile,
  } from "./organization-profile-review.js";
  import { getProjectManagementSession } from "./project-management-session.js";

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
  const saveButtonId = $props.id();

  let draft = $state<OrganizationProfileDraft>();
  const stagedAssets = new WeakMap<File, string>();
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
    void cache.invalidateQueries({ queryKey: ["organization-pages"] });
    void cache.invalidateQueries({
      queryKey: [organizationRosterKey, session.userId],
    });
  }
  function confirmed() {
    reset();
    status = "saved";
    refreshProfileReaders();
  }
  function forgetStagedImages(images: OrganizationProfileDraft["images"]) {
    for (const change of [images.logo, images.cover]) {
      if (change?.kind === "replace") stagedAssets.delete(change.file);
    }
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
      if (save.disabled) save.form?.querySelector("input")?.focus();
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
    status = "saving";
    let data: OrganizationProfileEdit;
    try {
      for (const field of [
        "logo",
        "cover",
      ] satisfies OrganizationProfileImageField[]) {
        const change = current.images[field];
        if (!change) continue;
        if (change.kind === "remove") {
          body[field] = { kind: "remove" };
          continue;
        }
        let assetSlugId = stagedAssets.get(change.file);
        if (!assetSlugId) {
          assetSlugId = await stageOrganizationProfileImage({
            client,
            organizationSlugId,
            file: change.file,
            signal: lifecycle.signal,
          });
          if (!active()) return;
          stagedAssets.set(change.file, assetSlugId);
        }
        body[field] = { kind: "replace", assetSlugId };
      }
      if (!active()) return;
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
        // A 410 from Save invalidates the staged IDs, not the selected files.
        // Otherwise an acknowledged upload can be reused on the next Save.
        if (submitted && hasHttpStatus(error, 410)) {
          forgetStagedImages(current.images);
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
      cache.setQueryData(filter.queryKey, data);
      confirmed();
    } else {
      void cache.invalidateQueries(filter);
      refreshProfileReaders();
    }
  }
</script>

<Panel title={m.org_profile()}>
  {#if session.userId && access.isError && status !== "checking" && status !== "uncertain"}
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <p role="status">{m.authoring_action_failed()}</p>
      <Button
        variant="neutral"
        loading={access.isFetching}
        onclick={() => void access.refetch()}>{m.auth_retry()}</Button
      >
    </div>
  {/if}
  {#if !session.userId || access.data === null}
    <p role="status">{m.org_unavailable()}</p>
  {:else if access.data && original}
    {@const profile = access.data}
    <form {@attach guard} onsubmit={save} class="grid gap-5">
      <fieldset class="grid gap-3">
        <legend class="mb-3 font-semibold" dir="auto">
          {m.org_profile_original({
            language: languageName(
              draft?.base.defaultLanguageCode ?? profile.defaultLanguageCode,
            ),
          })}
        </legend>
        {@render textFields(original, (update) => {
          edit((value) => {
            update(value.original);
          });
        })}
      </fieldset>
      {#each localizations as localization (localization.languageCode)}
        <fieldset class="grid gap-3">
          <legend class="mb-3 font-semibold" dir="auto">
            {languageName(localization.languageCode)}
          </legend>
          {@render textFields(localization, (update) => {
            edit((value) => {
              const entry = value.localizations.find(
                ({ languageCode }) =>
                  languageCode === localization.languageCode,
              );
              if (entry) update(entry);
            });
          })}
          {#if draft && !draft.base.localizations.some(({ languageCode }) => languageCode === localization.languageCode)}
            <Button
              variant="quiet"
              type="button"
              class="justify-self-start"
              disabled={frozen}
              onclick={() => {
                edit((value) => {
                  value.localizations = value.localizations.filter(
                    ({ languageCode }) =>
                      languageCode !== localization.languageCode,
                  );
                });
              }}
              >{m.org_profile_remove_translation({
                language: languageName(localization.languageCode),
              })}</Button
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
      {#if !profile.uploadsEnabled}
        <p class="text-sm text-ink-light">{m.org_profile_uploads_disabled()}</p>
      {/if}
      {#key pickerRevision}
        {@render imagePicker(
          "logo",
          m.org_logo(),
          profile,
          (value) => (logoPending = value),
        )}
        {@render imagePicker(
          "cover",
          m.org_cover(),
          profile,
          (value) => (coverPending = value),
        )}
      {/key}
      {#if status === "uncertain"}
        <p role="status">{m.org_write_uncertain()}</p>
        <Button
          type="button"
          class="justify-self-start"
          onclick={() => void checkSave()}>{m.org_check_again()}</Button
        >
      {:else if review?.kind === "language-changed"}
        <p role="status">{m.org_profile_conflict()}</p>
        <div class="grid gap-3 rounded-lg border border-sky-lighter p-4">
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
          class="justify-self-start"
          onclick={() => void closeReview()}>{m.editor_keep_editing()}</Button
        >
        <Button
          type="button"
          variant="neutral"
          class="justify-self-start"
          onclick={reset}>{m.editor_discard_changes()}</Button
        >
      {:else}
        {#if status === "saved"}<p role="status">{m.org_profile_saved()}</p>
        {:else if status === "failed"}<p role="alert"
            >{m.authoring_action_failed()}</p
          >
        {:else if status === "not-saved"}<p role="status"
            >{m.org_profile_not_saved()}</p
          >
        {/if}
        <Button
          id={saveButtonId}
          class="justify-self-start"
          variant="solid"
          type="submit"
          loading={busy}
          disabled={pending || !dirty || !valid}>{m.org_save_profile()}</Button
        >
      {/if}
      <Button
        href={exploreOrganizationHref(profile.organizationHandle)}
        variant="unstyled"
        class="justify-self-start">{m.org_view_public()}</Button
      >
    </form>
  {:else if !access.isError}
    <Skeleton class="h-20 w-full" />
  {/if}
</Panel>

{#snippet textFields(
  text: OrganizationProfileText,
  update: (apply: (next: OrganizationProfileText) => void) => void,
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
      required: true,
      maxlength: organizationProfileSchema.shape.name.maxLength ?? undefined,
      disabled: frozen,
      dir: "auto",
    }}
  />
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
  <ImagePicker
    {label}
    {disabled}
    {dropArea}
    maxBytes={organizationImageMaxBytes}
    value={file}
    hasImage={Boolean(savedImage && !change)}
    {onPendingChange}
    onValueChange={(file: File | undefined) => {
      if (file) {
        edit((value) => {
          value.images[field] = { kind: "replace", file };
        });
      }
    }}
  >
    {#snippet renderPreview(attachment)}
      {#if attachment}
        <img
          {@attach attachment}
          alt={m.image_picker_preview({ label })}
          class={field === "logo"
            ? "size-20 rounded-lg object-cover"
            : "aspect-3/1 w-full rounded-lg object-cover"}
        />
      {:else if !change && savedImage}
        <img
          src={savedImage.url}
          alt={m.image_picker_preview({ label })}
          class={field === "logo"
            ? "size-20 rounded-lg object-cover"
            : "aspect-3/1 w-full rounded-lg object-cover"}
        />
      {/if}
    {/snippet}
    {#snippet actions()}
      {#if change}
        <Button
          variant="quiet"
          type="button"
          disabled={frozen || pending}
          aria-label={m.org_profile_reset_image({ label })}
          onclick={() => {
            edit((value) => {
              value.images[field] = undefined;
            });
          }}>{m.org_profile_reset_image({ label })}</Button
        >
      {:else if savedImage}
        <Button
          variant="quiet"
          type="button"
          disabled={frozen || pending}
          aria-label={m.image_picker_remove_label({ label })}
          onclick={() => {
            edit((value) => {
              value.images[field] = { kind: "remove" };
            });
          }}>{m.image_picker_remove()}</Button
        >
      {/if}
    {/snippet}
  </ImagePicker>
{/snippet}

{#snippet reviewValue(value: ProfileValue)}
  {#if !value}
    <span class="italic">{m.editor_conflict_empty()}</span>
  {:else if typeof value === "string"}
    <span dir="auto" class="block wrap-anywhere whitespace-pre-wrap"
      >{value}</span
    >
  {:else if value instanceof File}
    <img
      {@attach fileImagePreview(value)}
      alt={value.name}
      class="h-20 rounded-lg object-contain"
    />
  {:else}
    <img src={value.url} alt="" class="h-20 rounded-lg object-contain" />
  {/if}
{/snippet}

{#if review?.kind === "conflict" && access.data}
  {@const labels = {
    displayName: m.org_name(),
    description: m.org_description(),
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
