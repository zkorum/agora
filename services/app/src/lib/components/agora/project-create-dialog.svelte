<script lang="ts" generics="Project">
  import { onDestroy, onMount, tick } from "svelte";

  import { hasHttpStatus } from "#lib/api/api-request-error.js";
  import type {
    ProjectCreationApi,
    ProjectCreationOrganization,
  } from "#lib/api/project-creation.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    type CreateProjectInput,
    type ProjectLanguageCode,
    projectTitleSchema,
  } from "$logic/agora/project-creation.js";
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import LoadingStatus from "$ui/shared/loading-status.svelte";
  import RequiredFieldsNote from "$ui/shared/required-fields-note.svelte";
  import { desktopMediaQueries } from "$ui/shared/responsive.js";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import ProjectAccessFields from "./project-access-fields.svelte";
  import {
    getNativeEmailTypeMismatch,
    validateProjectForm,
  } from "./project-form-validation.js";
  import ProjectLanguageFields from "./project-language-fields.svelte";
  import ProjectOwnerSelection from "./project-owner-selection.svelte";
  import { getProjectBodyEditorFeedback } from "./project-presentation.js";
  import ProjectSectionNavigation from "./project-section-navigation.svelte";
  import ProjectValidationSummary from "./project-validation-summary.svelte";
  import { createSettingsSectionScroller } from "./settings-section-scroller.js";

  let {
    api,
    oncreated,
    onnoowner,
    recovery,
    dir,
    open = $bindable(true),
  }: {
    api: ProjectCreationApi<Project>;
    oncreated: (project: Project) => Promise<void> | void;
    onnoowner?: (request: {
      refreshOwners: () => void;
      opener?: HTMLElement;
    }) => void;
    recovery?: { checking: boolean; check: () => void; stop?: () => void };
    dir?: "ltr" | "rtl";
    open?: boolean;
  } = $props();

  const id = $props.id();
  let projectTitle = $state("");
  let body = $state("");
  const bodyStatus = $derived(getProjectBodyStatus(body));
  let attempted = $state(false);
  let selectedOwners = $state.raw<readonly string[]>([]);
  let initialOwner = $state<string>();
  let ownerItems = $state.raw<readonly ProjectCreationOrganization[]>([]);
  let authentication = $state<CreateProjectInput["authentication"]>("guest");
  let emailUpdates = $state<CreateProjectInput["emailUpdates"]>("off");
  let contactEmail = $state("");
  let emailTypeMismatch = $state(false);
  let targetLanguageCodes = $state<ProjectLanguageCode[]>([]);
  let dynamicTranslationEnabled = $state(false);
  let optionsStatus = $state<"loading" | "ready" | "error" | "retrying">(
    "loading",
  );
  const email = $derived(emailUpdates === "ask" ? contactEmail : undefined);
  const input = $derived({
    owners: selectedOwners,
    projectTitle,
    body,
    authentication,
    emailUpdates,
    contact: email === undefined ? undefined : { email },
    languageSettings: { targetLanguageCodes, dynamicTranslationEnabled },
  });
  const dirty = $derived(
    projectTitle !== "" ||
      selectedOwners.length > 1 ||
      selectedOwners[0] !== initialOwner ||
      bodyStatus.html !== "" ||
      bodyStatus.failure !== undefined ||
      authentication !== "guest" ||
      emailUpdates !== "off" ||
      contactEmail !== "" ||
      targetLanguageCodes.length > 0 ||
      dynamicTranslationEnabled,
  );
  let submitting = $state(false);
  const creating = $derived(
    submitting && !recovery && optionsStatus === "ready",
  );
  const fieldsDisabled = $derived(submitting || recovery !== undefined);
  const validation = $derived.by(() => {
    if (!attempted) return undefined;
    return validateProjectForm({
      id,
      navigation,
      projectTitle,
      bodyStatus,
      contactEmail: email,
      emailRequired: emailUpdates === "ask",
      emailTypeMismatch,
      emailSection: "email",
      targetLanguageCodes,
    });
  });
  let failure = $state.raw<{
    input: typeof input;
    message: string;
  }>();
  const error = $derived.by(() => {
    if (!failure) return undefined;
    return failure.input === input ? failure.message : undefined;
  });
  type NavigationSection = "details" | "authentication" | "email" | "languages";
  let activeSection = $state<NavigationSection>("details");
  const direction = $derived(dir ?? getTextDirection());
  let retired = false;
  onDestroy(() => {
    retired = true;
  });
  const navigation: { id: NavigationSection; label: string }[] = $derived([
    { id: "details", label: m.project_create_details() },
    { id: "authentication", label: m.project_create_authentication() },
    { id: "email", label: m.project_create_email_updates() },
    { id: "languages", label: m.project_create_languages() },
  ]);
  const scroller = createSettingsSectionScroller<NavigationSection>({
    id,
    sections: () => navigation,
    onActiveChange: (section) => {
      activeSection = section;
    },
  });

  function requestOrganization(opener?: HTMLElement) {
    onnoowner?.({
      opener,
      refreshOwners: () => {
        void loadOptions();
        if (opener)
          void focusField({ section: "details", targetId: `${id}-name` });
      },
    });
  }

  async function loadOptions(): Promise<void> {
    optionsStatus = optionsStatus === "error" ? "retrying" : "loading";
    try {
      const options = await api.getCreationOptions();
      if (retired) return;
      if (!options.organizations.length && onnoowner && !dirty) {
        requestOrganization();
        return;
      }
      ownerItems = options.organizations;
      if (!selectedOwners.length) {
        initialOwner = ownerItems.find(
          ({ organizationSlugId }) =>
            organizationSlugId === options.defaultOwner,
        )?.organizationSlugId;
        selectedOwners = initialOwner ? [initialOwner] : [];
      } else {
        const eligible = new Set(
          ownerItems
            .filter((org) => selectedOwners.length === 1 || org.canManageOwners)
            .map((org) => org.organizationSlugId),
        );
        // Never substitute the default or silently submit a subset after a denial.
        if (!selectedOwners.every((owner) => eligible.has(owner))) {
          selectedOwners = [];
        }
      }
      optionsStatus = "ready";
    } catch {
      optionsStatus = "error";
    }
  }

  onMount(() => {
    void loadOptions();
  });

  function focusNameOnOpen(event: Event) {
    if (
      attempted ||
      fieldsDisabled ||
      !window.matchMedia(`${desktopMediaQueries.md} and (pointer: fine)`)
        .matches
    )
      return;
    const name = document.getElementById(`${id}-name`);
    if (!name) return;
    event.preventDefault();
    name.focus({ preventScroll: true });
  }

  async function refreshOwners() {
    await loadOptions();
    if (optionsStatus === "ready" && ownerItems.length)
      failure = { input, message: m.project_create_organization_error() };
  }

  async function focusField(target: {
    section: NavigationSection;
    targetId: string;
  }) {
    await tick();
    if (retired || !open || fieldsDisabled) return;
    if (!scroller.reveal(target)) scroller.reveal({ section: target.section });
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (fieldsDisabled || optionsStatus !== "ready" || !selectedOwners.length)
      return;
    failure = undefined;
    emailTypeMismatch = getNativeEmailTypeMismatch(event.currentTarget);
    attempted = true;
    if (validation?.sections[0]) {
      await focusField(validation.sections[0]);
      return;
    }
    const submittedInput = input;
    try {
      submitting = true;
      const result = await api.create(submittedInput);
      if (retired) return;
      if (!result.success) {
        if (result.reason === "organization_not_allowed") await refreshOwners();
        else if (result.reason === "project_slug_already_exists")
          failure = {
            input: submittedInput,
            message: m.project_create_slug_error(),
          };
        return;
      }
      open = false;
      await oncreated(result.project);
    } catch (error) {
      if (retired) return;
      if (hasHttpStatus(error, 403)) await refreshOwners();
      else
        failure = { input: submittedInput, message: m.project_create_error() };
    } finally {
      submitting = false;
      if (!retired && open && !recovery) {
        await tick();
        const target = error ? "save-error" : "owner-action";
        document.getElementById(`${id}-${target}`)?.focus();
      }
    }
  }
</script>

<svelte:window
  ononline={() => {
    if (optionsStatus === "error") void loadOptions();
  }}
/>

<EditorDialog
  {dirty}
  busy={submitting}
  title={m.project_create_title()}
  description={m.project_create_description()}
  variant="settings"
  closeLabel={m.project_create_close()}
  contentProps={{ onOpenAutoFocus: focusNameOnOpen }}
  dir={direction}
  bind:open
>
  <form
    novalidate
    id={`${id}-form`}
    onsubmit={submit}
    aria-busy={submitting}
    class="
      relative flex h-full min-w-0 items-start gap-4 [--field-padding:17px]
      [--field-radius:0.75rem]
      max-sm:flex-col
    "
  >
    <ProjectSectionNavigation
      {id}
      dir={direction}
      label={m.project_create_title()}
      sections={navigation}
      active={activeSection}
      onSelect={(section: NavigationSection) => {
        scroller.reveal({ section });
      }}
    />
    <fieldset
      class="
        flex max-h-full min-h-0 min-w-0 flex-1 scroll-pt-3 flex-col gap-7
        overflow-y-auto overscroll-contain rounded-2xl border border-sky-lighter
        bg-sky-white p-7
        max-sm:w-full max-sm:px-4 max-sm:py-5
      "
      disabled={fieldsDisabled}
      {@attach scroller.attach}
    >
      <section
        class="flex shrink-0 scroll-mt-3 flex-col gap-6"
        id={`${id}-details`}
        aria-labelledby={`${id}-details-heading`}
        tabindex="-1"
      >
        <h2
          id={`${id}-details-heading`}
          class="m-0 text-lg/6 font-semibold text-ink-darker"
        >
          {m.project_create_details()}
        </h2>
        <RequiredFieldsNote />
        <Field
          label={m.project_create_name()}
          placeholder={m.project_create_name_placeholder()}
          bind:value={projectTitle}
          error={validation?.errors.get(`${id}-name`)}
          inputProps={{
            id: `${id}-name`,
            required: true,
            maxlength: projectTitleSchema.maxLength ?? undefined,
          }}
        />
        {#if optionsStatus === "loading"}
          <div class="flex min-h-20 items-center">
            <LoadingStatus label={m.project_create_options_loading()} />
          </div>
        {:else if optionsStatus === "ready" && ownerItems.length}
          <ProjectOwnerSelection
            dir={direction}
            organizations={ownerItems}
            bind:value={selectedOwners}
            disabled={fieldsDisabled}
          />
        {:else if optionsStatus === "ready" && onnoowner}
          <Button
            id={`${id}-owner-action`}
            variant="neutral"
            size="control"
            class="self-start whitespace-normal"
            disabled={fieldsDisabled}
            onclick={(
              event: MouseEvent & { currentTarget: HTMLButtonElement },
            ) => {
              requestOrganization(event.currentTarget);
            }}
          >
            {m.org_create()}
          </Button>
        {/if}
        <RichTextEditor
          id={`${id}-body`}
          label={m.project_create_body()}
          value={body}
          onValueChange={(value: string) => {
            body = value;
          }}
          placeholder={m.project_create_body_placeholder()}
          disabled={fieldsDisabled}
          {...getProjectBodyEditorFeedback({ status: bodyStatus })}
        />
      </section>
      <ProjectAccessFields
        {id}
        layout="creation"
        {direction}
        disabled={fieldsDisabled}
        bind:authentication
        bind:emailUpdates
        bind:contactEmail
        bind:emailTypeMismatch
        contactEmailError={validation?.errors.get(`${id}-contact-email`)}
        showContactEmail={false}
        contactEmailRequired={emailUpdates === "ask"}
      />
      <section
        id={`${id}-languages`}
        aria-labelledby={`${id}-languages-heading`}
        tabindex="-1"
        class="
          flex shrink-0 scroll-mt-3 flex-col gap-6 border-t border-sky-lighter
          pt-7
        "
      >
        <ProjectLanguageFields
          {id}
          {direction}
          disabled={fieldsDisabled}
          errors={validation?.errors}
          bind:targetLanguageCodes
          bind:dynamicTranslationEnabled
        />
      </section>
    </fieldset>
  </form>
  {#snippet footer(requestClose)}
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <ProjectValidationSummary
        sections={validation?.sections ?? []}
        disabled={fieldsDisabled}
        onSelect={focusField}
      />
      {#if error}<p
          class="m-0 text-sm leading-[1.4] text-red-darkest"
          role="alert"
          tabindex="-1"
          id={`${id}-save-error`}
        >
          {error}
        </p>{/if}
      {#if recovery}
        <p role="status">{m.project_create_check_pending()}</p>
        <Button
          variant="neutral"
          size="control"
          class="self-end"
          loading={recovery.checking}
          onclick={recovery.check}>{m.project_create_check_again()}</Button
        >
        {#if recovery.stop}
          {@const stop = recovery.stop}
          <Button
            variant="quiet"
            class="self-end"
            disabled={recovery.checking}
            onclick={() => {
              stop();
              void focusField({ section: "details", targetId: `${id}-name` });
            }}
          >
            {m.project_create_stop_checking()}
          </Button>
        {/if}
      {/if}
      {#if optionsStatus === "error" || optionsStatus === "retrying"}
        <p class="m-0 text-sm leading-[1.4] text-red-darkest" role="alert">
          {m.project_create_options_error()}
        </p>
        <Button
          id={`${id}-owner-action`}
          variant="neutral"
          size="control"
          class="self-end"
          loading={optionsStatus === "retrying"}
          onclick={() => loadOptions()}>{m.project_create_retry()}</Button
        >
      {:else if optionsStatus === "ready" && !selectedOwners.length}
        <p class="m-0 text-base leading-[1.4] text-ink-light" role="status">
          {ownerItems.length
            ? m.project_create_choose_organization()
            : m.project_create_no_organizations()}
        </p>
      {/if}
      <div class="flex flex-wrap justify-end gap-3">
        <Button
          variant="neutral"
          size="control"
          disabled={submitting}
          onclick={requestClose}>{m.project_create_cancel()}</Button
        >
        <Button
          variant="solid"
          size="control"
          type="submit"
          form={`${id}-form`}
          loading={creating}
          disabled={fieldsDisabled ||
            optionsStatus !== "ready" ||
            !selectedOwners.length}
        >
          {creating ? m.project_create_submitting() : m.project_create_submit()}
        </Button>
      </div>
    </div>
  {/snippet}
</EditorDialog>
