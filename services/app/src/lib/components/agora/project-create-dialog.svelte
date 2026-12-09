<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";

  import type { ProjectsApi } from "#lib/api/agora/projects.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import {
    type CreateProjectInput,
    createProjectInputSchema,
    createProjectSlug,
    type ProjectLanguageCode,
    projectLanguageSchema,
    projectTitleSchema,
    type WorkspaceProject,
  } from "$logic/agora/project-creation.js";
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import AdaptiveSingleSelect from "$ui/shared/adaptive-single-select.svelte";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import RequiredFieldsNote from "$ui/shared/required-fields-note.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Spinner from "$ui/shared/spinner.svelte";

  import EditorDialog from "./editor-dialog.svelte";
  import ProjectAccessFields from "./project-access-fields.svelte";
  import {
    getNativeEmailTypeMismatch,
    validateProjectForm,
  } from "./project-form-validation.js";
  import ProjectLanguageFields from "./project-language-fields.svelte";
  import {
    getActiveProjectLocalizationDrafts,
    getProjectBodyEditorFeedback,
    getProjectLocalizationRows,
  } from "./project-presentation.js";
  import ProjectSectionNavigation from "./project-section-navigation.svelte";
  import ProjectValidationSummary from "./project-validation-summary.svelte";
  import { createSettingsSectionScroller } from "./settings-section-scroller.js";

  let {
    api,
    oncreated,
    dir,
    open = $bindable(true),
  }: {
    api: Pick<ProjectsApi, "getCreationOptions" | "create">;
    oncreated: (project: WorkspaceProject) => Promise<void> | void;
    dir?: "ltr" | "rtl";
    open?: boolean;
  } = $props();

  const id = $props.id();
  let projectTitle = $state("");
  let body = $state("");
  const bodyStatus = $derived(getProjectBodyStatus(body));
  let attempted = $state(false);
  let ownerOrganizationSlug = $state<string | undefined>();
  let initialOwner = $state<string>();
  let ownerItems = $state.raw<{ value: string; label: string }[]>([]);
  let authentication = $state<CreateProjectInput["authentication"]>("guest");
  let emailUpdates = $state<CreateProjectInput["emailUpdates"]>("off");
  let contactEmail = $state("");
  let emailTypeMismatch = $state(false);
  let targetLanguageCodes = $state<ProjectLanguageCode[]>([]);
  let dynamicTranslationEnabled = $state(false);
  let localizationDrafts = $state(
    projectLanguageSchema.options.map((languageCode) => ({
      languageCode,
      projectTitle: "",
      body: "",
    })),
  );
  let optionsStatus = $state<"loading" | "ready" | "error">("loading");
  const localizationRows = $derived(
    getProjectLocalizationRows(localizationDrafts),
  );
  let activeLocalizations = $derived(
    getActiveProjectLocalizationDrafts({
      drafts: localizationRows,
      targetLanguageCodes,
      dynamicTranslationEnabled,
    }),
  );
  const email = $derived(emailUpdates === "ask" ? contactEmail : undefined);
  const input = $derived({
    ownerOrganizationSlugs: ownerOrganizationSlug
      ? [ownerOrganizationSlug]
      : [],
    projectTitle,
    body,
    authentication,
    emailUpdates,
    contact: email === undefined ? undefined : { email },
    languageSettings: { targetLanguageCodes, dynamicTranslationEnabled },
    contentLocalizations: activeLocalizations
      .filter(({ translationRequired }) => translationRequired)
      .map(({ draft }) => ({ ...draft })),
  });
  const dirty = $derived(
    projectTitle !== "" ||
      ownerOrganizationSlug !== initialOwner ||
      bodyStatus.html !== "" ||
      bodyStatus.failure !== undefined ||
      authentication !== "guest" ||
      emailUpdates !== "off" ||
      contactEmail !== "" ||
      targetLanguageCodes.length > 0 ||
      dynamicTranslationEnabled ||
      localizationRows.some(
        ({ draft, status }) =>
          draft.projectTitle !== "" ||
          status.html !== "" ||
          status.failure !== undefined,
      ),
  );
  let submitting = $state(false);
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
      localizations: activeLocalizations,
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

  async function loadOptions(): Promise<void> {
    optionsStatus = "loading";
    try {
      const options = await api.getCreationOptions();
      ownerItems = options.organizations.map((org) => ({
        value: org.organizationSlug,
        label: org.name,
      }));
      ownerOrganizationSlug = options.organizations.find(
        (organization) =>
          organization.organizationSlug ===
          options.defaultOwnerOrganizationSlug,
      )?.organizationSlug;
      initialOwner = ownerOrganizationSlug;
      optionsStatus = "ready";
    } catch {
      optionsStatus = "error";
    }
  }

  onMount(() => {
    void loadOptions();
  });

  async function focusInvalid(target: {
    section: NavigationSection;
    targetId: string;
  }) {
    await tick();
    if (!submitting && !scroller.reveal(target))
      scroller.reveal({ section: target.section });
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (
      submitting ||
      optionsStatus !== "ready" ||
      ownerOrganizationSlug === undefined
    )
      return;
    failure = undefined;
    emailTypeMismatch = getNativeEmailTypeMismatch(event.currentTarget);
    attempted = true;
    if (validation?.sections[0]) {
      await focusInvalid(validation.sections[0]);
      return;
    }
    const submittedInput = input;
    let createdProject: WorkspaceProject | undefined;
    try {
      const data = createProjectInputSchema.parse({
        ...submittedInput,
        projectSlug: createProjectSlug({
          title: projectTitle,
          uniquePart: Array.from(
            crypto.getRandomValues(new Uint8Array(6)),
            (byte) => byte.toString(16).padStart(2, "0"),
          ).join(""),
        }),
      });
      submitting = true;
      const result = await api.create(data);
      if (!result.success) {
        failure = {
          input: submittedInput,
          message:
            result.reason === "organization_not_allowed"
              ? m.project_create_organization_error()
              : m.project_create_slug_error(),
        };
        return;
      }
      createdProject = result.project;
    } catch {
      failure = { input: submittedInput, message: m.project_create_error() };
    } finally {
      submitting = false;
      if (error) {
        await tick();
        document.getElementById(`${id}-save-error`)?.focus();
      }
    }
    if (createdProject && !retired) {
      open = false;
      await oncreated(createdProject);
    }
  }
</script>

<EditorDialog
  {dirty}
  busy={submitting}
  title={m.project_create_title()}
  description={m.project_create_description()}
  variant="settings"
  closeLabel={m.project_create_close()}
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
      disabled={submitting}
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
        {#if optionsStatus === "ready" && ownerItems.length}
          <AdaptiveSingleSelect
            dir={direction}
            label={m.org_managing()}
            placeholder={m.project_create_choose_organization()}
            hint={m.org_owner_hint()}
            items={ownerItems}
            bind:value={ownerOrganizationSlug}
            disabled={submitting}
            required
          />
        {/if}
        <Field
          label={m.project_create_name()}
          bind:value={projectTitle}
          error={validation?.errors.get(`${id}-name`)}
          placeholder={m.project_create_name_placeholder()}
          inputProps={{
            id: `${id}-name`,
            required: true,
            maxlength: projectTitleSchema.maxLength ?? undefined,
          }}
        />
        <RichTextEditor
          id={`${id}-body`}
          label={m.project_create_body()}
          value={body}
          onValueChange={(value: string) => {
            body = value;
          }}
          placeholder={m.project_create_body_placeholder()}
          disabled={submitting}
          {...getProjectBodyEditorFeedback({ status: bodyStatus })}
        />
      </section>
      <ProjectAccessFields
        {id}
        layout="creation"
        {direction}
        disabled={submitting}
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
          disabled={submitting}
          hasOriginalBody={bodyStatus.html !== ""}
          errors={validation?.errors}
          bind:targetLanguageCodes
          bind:dynamicTranslationEnabled
          bind:activeLocalizations
        />
      </section>
    </fieldset>
  </form>
  {#snippet footer(requestClose)}
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <ProjectValidationSummary
        sections={validation?.sections ?? []}
        disabled={submitting}
        onSelect={focusInvalid}
      />
      {#if error}<p
          class="m-0 text-sm leading-[1.4] text-red-darkest"
          role="alert"
          tabindex="-1"
          id={`${id}-save-error`}
        >
          {error}
        </p>{/if}
      {#if optionsStatus === "loading"}
        <p
          class="
            m-0 flex items-center gap-2 text-base leading-[1.4] text-ink-light
          "
          role="status"
        >
          <Spinner />
          {m.project_create_options_loading()}
        </p>
      {:else if optionsStatus === "error"}
        <p class="m-0 text-sm leading-[1.4] text-red-darkest" role="alert">
          {m.project_create_options_error()}
        </p>
        <Button
          variant="neutral"
          size="control"
          class="self-end"
          onclick={loadOptions}>{m.project_create_retry()}</Button
        >
      {:else if ownerOrganizationSlug === undefined}
        <p class="m-0 text-base leading-[1.4] text-ink-light" role="status">
          {m.project_create_no_organizations()}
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
          disabled={submitting ||
            optionsStatus !== "ready" ||
            ownerOrganizationSlug === undefined}
        >
          {#if submitting}<Spinner />{/if}
          {submitting
            ? m.project_create_submitting()
            : m.project_create_submit()}
        </Button>
      </div>
    </div>
  {/snippet}
</EditorDialog>
