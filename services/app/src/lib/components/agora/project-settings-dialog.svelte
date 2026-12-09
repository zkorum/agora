<script lang="ts">
  import { onMount, tick, untrack } from "svelte";

  import type {
    ProjectsApi,
    ProjectSettingsSection,
    UpdateProjectSettingsInput,
  } from "#lib/api/agora/projects.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import {
    getProjectAttributionInput,
    type ProjectAttributionDraft,
  } from "$logic/agora/project-attribution.js";
  import {
    createProjectInputSchema,
    type ProjectLanguageCode,
    projectLanguageSchema,
    type ProjectOrganization,
    projectPublicOrganizationChoices,
    projectTitleSchema,
    type WorkspaceProject,
  } from "$logic/agora/project-creation.js";
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import { getOrganizationWorkspace } from "$state/agora/organization-workspace.svelte.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import RequiredFieldsNote from "$ui/shared/required-fields-note.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Spinner from "$ui/shared/spinner.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import EditorDialog from "./editor-dialog.svelte";
  import EmailUpdateSettingsSection from "./email-update-settings-section.svelte";
  import { membershipHref, organizationsHref } from "./organization-links.js";
  import ProjectAccessFields from "./project-access-fields.svelte";
  import ProjectAttributionsEditor from "./project-attributions-editor.svelte";
  import {
    getNativeEmailTypeMismatch,
    getProjectOrganizationErrors,
    validateProjectForm,
  } from "./project-form-validation.js";
  import ProjectHeaderBackgroundField from "./project-header-background-field.svelte";
  import ProjectLanguageFields from "./project-language-fields.svelte";
  import ProjectOrganizationPicker from "./project-organization-picker.svelte";
  import { createProjectOwnerPresentation } from "./project-owner-presentation.svelte.js";
  import {
    getActiveProjectLocalizationDrafts,
    getProjectBodyEditorFeedback,
    getProjectLocalizationRows,
  } from "./project-presentation.js";
  import ProjectSectionNavigation from "./project-section-navigation.svelte";
  import ProjectValidationSummary from "./project-validation-summary.svelte";
  import { createSettingsSectionScroller } from "./settings-section-scroller.js";
  import type { OpenEmailUpdates } from "./view-types.js";
  import WorkspaceDeletion from "./workspace-deletion.svelte";

  let {
    project,
    api,
    direction,
    section,
    pending,
    canManageOwners,
    canOpenOrganizationWorkspace,
    canDelete = false,
    open = $bindable(),
    onsave,
    onEmailUpdates,
  }: {
    project: WorkspaceProject;
    api: Pick<ProjectsApi, "getCreationOptions">;
    direction: "ltr" | "rtl";
    section: ProjectSettingsSection;
    pending: boolean;
    canManageOwners: boolean;
    canOpenOrganizationWorkspace: boolean;
    canDelete?: boolean;
    open: boolean;
    onEmailUpdates?: OpenEmailUpdates;
    onsave: (
      input: UpdateProjectSettingsInput,
    ) => Promise<WorkspaceProject | undefined>;
  } = $props();

  const id = $props.id();
  const formId = `${id}-form`;
  const nameId = `${id}-name`;
  const bodyId = `${id}-body`;
  const descriptionId = `${id}-description`;
  const contactEmailId = `${id}-contact-email`;
  let projectTitle = $state(untrack(() => project.projectTitle));
  let body = $state(untrack(() => project.body));
  const bodyStatus = $derived(getProjectBodyStatus(body));
  let headerBackgroundChange =
    $state.raw<UpdateProjectSettingsInput["headerBackgroundChange"]>();
  let checkingHeaderBackground = $state(false);
  let authentication = $state(untrack(() => project.authentication));
  let emailUpdates = $state(untrack(() => project.emailUpdates));
  let contactEmail = $state(untrack(() => project.contact?.email ?? ""));
  let emailTypeMismatch = $state(false);
  let owners = $state(
    untrack(() =>
      project.ownerOrganizationSlugs.map((slug, id) => ({ id, slug })),
    ),
  );
  let nextOwnerId = untrack(() => project.ownerOrganizationSlugs.length);
  let targetLanguageCodes = $state<ProjectLanguageCode[]>(
    untrack(() => [...project.languageSettings.targetLanguageCodes]),
  );
  let dynamicTranslationEnabled = $state(
    untrack(() => project.languageSettings.dynamicTranslationEnabled),
  );
  let localizationDrafts = $state(
    untrack(() =>
      projectLanguageSchema.options.map((languageCode) => {
        const saved = project.contentLocalizations.find(
          (entry) => entry.languageCode === languageCode,
        );
        return {
          languageCode,
          projectTitle: saved?.projectTitle ?? "",
          body: saved?.body ?? "",
        };
      }),
    ),
  );
  let attributions = $state<ProjectAttributionDraft[]>(
    untrack(() =>
      project.attributions.map((attribution, id) =>
        attribution.source === "organization"
          ? { ...attribution, id }
          : {
              id,
              source: attribution.source,
              role: attribution.role,
              defaultLanguageCode: attribution.defaultLanguageCode,
              displayName: attribution.displayName,
              description: attribution.description ?? "",
              websiteUrl: attribution.websiteUrl ?? "",
              imagePath: attribution.imagePath ?? "",
            },
      ),
    ),
  );
  let publicOrganizations = $state.raw<readonly ProjectOrganization[]>([]);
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
  const ownerOrganizationSlugs = $derived(owners.map(({ slug }) => slug));
  const creditInputs = $derived(attributions.map(getProjectAttributionInput));
  const comparableLocalizations = $derived(
    localizationRows.map(({ draft, status }) => ({
      languageCode: draft.languageCode,
      projectTitle: draft.projectTitle,
      body: status.failure ? draft.body : status.html,
    })),
  );
  // Compare editable values even when incomplete/invalid, not validation
  // state, asynchronous organization choices, or temporary row IDs.
  const draftSignature = $derived(
    JSON.stringify({
      projectTitle,
      body: bodyStatus.failure ? body : bodyStatus.html,
      authentication,
      emailUpdates,
      contactEmail,
      owners: ownerOrganizationSlugs,
      languages: [...targetLanguageCodes].sort(),
      dynamicTranslationEnabled,
      localizationDrafts: comparableLocalizations,
      attributions: creditInputs,
    }),
  );
  const openingSignature = untrack(() => draftSignature);
  const dirty = $derived(
    headerBackgroundChange !== undefined || draftSignature !== openingSignature,
  );
  let eligibleOwnerOrganizations = $state.raw<readonly ProjectOrganization[]>(
    [],
  );
  let optionsStatus = $state<"loading" | "ready" | "error">("loading");
  let submitting = $state(false);
  let attempted = $state(false);
  let creditEditor: { revealErrors: () => void } | undefined;
  type NavigationSection =
    | Exclude<ProjectSettingsSection, "name" | "description" | "public-credits">
    | "danger-zone";
  let activeSection = $state<NavigationSection>("details");
  let opener: HTMLButtonElement | undefined;
  const navigation: { id: NavigationSection; label: string }[] = $derived([
    { id: "details", label: m.project_create_details() },
    { id: "organizations", label: m.project_create_organizations() },
    { id: "access", label: m.project_workspace_settings_access() },
    { id: "languages", label: m.project_create_languages() },
    ...(onEmailUpdates
      ? ([{ id: "email-updates", label: m.email_update_section() }] as const)
      : []),
    ...(canDelete
      ? ([
          { id: "danger-zone", label: m.account_deletion_danger_zone() },
        ] as const)
      : []),
  ]);
  const {
    attach,
    reveal: revealSection,
    findTarget: findPanelTarget,
  } = createSettingsSectionScroller<NavigationSection>({
    id,
    sections: () => navigation,
    onActiveChange: (section) => {
      activeSection = section;
    },
  });
  const busy = $derived(submitting || pending);
  const showContactEmail = $derived(project.contact !== undefined);
  const contactEmailRequired = $derived.by(() => {
    if (emailUpdates === "ask") return true;
    const contact = project.contact;
    if (contact === undefined) return false;
    return [
      contact.firstName,
      contact.lastName,
      contact.roleLabel,
      contact.websiteUrl,
      contact.imagePath,
      contact.organizationSlug,
    ].some((value) => value !== undefined);
  });
  const presentOwner = createProjectOwnerPresentation();
  const readOrganizations = getOrganizationWorkspace();
  const displayedOwners = $derived(
    project.ownerOrganizations.map((owner) => presentOwner(owner).organization),
  );
  const organizationLinks = $derived.by(() => {
    if (!canOpenOrganizationWorkspace) return [];
    const workspace = readOrganizations();
    const managedOwners =
      workspace?.organizations.filter(
        (org) =>
          project.ownerOrganizationSlugs.includes(org.organizationSlug) &&
          (workspace.canManageMembers(org) || workspace.canEditProfile(org)),
      ) ?? [];
    return [
      ...managedOwners.map((org) => ({
        href: membershipHref(org.organizationSlug),
        label: m.project_workspace_manage_organization({ name: org.name }),
      })),
      { href: organizationsHref(), label: m.org_mine() },
    ];
  });
  const ownerOrganizationChoices = $derived(
    optionsStatus === "ready"
      ? [
          ...new Map(
            [...displayedOwners, ...eligibleOwnerOrganizations].map((org) => [
              org.organizationSlug,
              org,
            ]),
          ).values(),
        ]
      : displayedOwners,
  );
  const creditOrganizationChoices = $derived(
    projectPublicOrganizationChoices({ project, publicOrganizations }),
  );
  const allowedOwnerSlugs = $derived(
    new Set(ownerOrganizationChoices.map((org) => org.organizationSlug)),
  );
  const allowedCreditSlugs = $derived(
    new Set(creditOrganizationChoices.map((org) => org.organizationSlug)),
  );
  async function loadOrganizations(): Promise<void> {
    try {
      const options = await api.getCreationOptions();
      publicOrganizations = options.publicOrganizations;
      eligibleOwnerOrganizations = options.organizations;
      optionsStatus = "ready";
    } catch {
      optionsStatus = "error";
    }
  }

  onMount(() => {
    void loadOrganizations();
  });

  function retryOrganizations(): void {
    if (optionsStatus !== "error") return;
    optionsStatus = "loading";
    void loadOrganizations();
  }

  async function addOwner() {
    const owner = { id: nextOwnerId++, slug: "" };
    owners = [...owners, owner];
    await tick();
    findPanelTarget(`${id}-owner-${owner.id}`)?.focus();
  }

  async function removeOwner(index: number) {
    owners = owners.filter((_, position) => position !== index);
    const adjacent = owners.at(index) ?? owners.at(-1);
    await tick();
    if (adjacent) findPanelTarget(`${id}-owner-${adjacent.id}`)?.focus();
  }

  function settingsNotShownOnProject(project: UpdateProjectSettingsInput) {
    return {
      emailUpdates: project.emailUpdates,
      languageSettings: project.languageSettings,
      contentLocalizations: project.contentLocalizations,
    };
  }

  function focusInitialTarget(event: Event): void {
    const focused = document.activeElement;
    opener = focused instanceof HTMLButtonElement ? focused : undefined;
    let didFocus: boolean;
    if (section === "name") {
      didFocus = revealSection({ section: "details", targetId: nameId });
    } else if (section === "description") {
      // Tiptap is lazy; its group is a focusable landing point before it mounts.
      didFocus = revealSection({
        section: "details",
        targetId: findPanelTarget(bodyId) ? bodyId : descriptionId,
      });
    } else if (section === "public-credits") {
      didFocus = revealSection({
        section: "organizations",
        targetId: `${id}-public-credits`,
      });
    } else {
      didFocus = revealSection({ section });
    }
    if (didFocus) event.preventDefault();
  }

  function restoreOpenerFocus(event: Event): void {
    if (opener?.isConnected && !opener.disabled) {
      event.preventDefault();
      opener.focus({ preventScroll: true });
    }
    opener = undefined;
  }

  const email = $derived(
    emailUpdates === "ask" || showContactEmail ? contactEmail.trim() : "",
  );
  const input = $derived({
    projectSlug: project.projectSlug,
    projectTitle,
    body,
    authentication,
    emailUpdates,
    ownerOrganizationSlugs,
    contact: email === "" ? undefined : { ...project.contact, email },
    languageSettings: { dynamicTranslationEnabled, targetLanguageCodes },
    contentLocalizations: activeLocalizations
      .filter(({ translationRequired }) => translationRequired)
      .map(({ draft }) => ({ ...draft })),
    attributions: creditInputs,
  });
  let failedInput = $state.raw<typeof input>();
  const organizationErrors = $derived(
    getProjectOrganizationErrors({
      owners,
      credits: attributions,
      allowedOwnerSlugs,
      allowedCreditSlugs,
    }),
  );
  const validation = $derived.by(() => {
    if (!attempted) return undefined;
    return validateProjectForm({
      id,
      navigation,
      projectTitle,
      bodyStatus,
      contactEmail: email,
      emailRequired: contactEmailRequired,
      emailTypeMismatch,
      emailSection: "access",
      localizations: activeLocalizations,
      targetLanguageCodes,
      organizationErrors,
    });
  });
  const error = $derived(
    failedInput && failedInput === input
      ? m.project_workspace_settings_error()
      : undefined,
  );

  async function focusInvalid(target: {
    section: NavigationSection;
    targetId: string;
  }) {
    creditEditor?.revealErrors();
    await tick();
    if (!busy && !checkingHeaderBackground && !revealSection(target))
      revealSection({ section: target.section });
  }

  function validate() {
    emailTypeMismatch = getNativeEmailTypeMismatch(
      document.getElementById(formId),
    );
    attempted = true;
    failedInput = undefined;
    return !validation?.sections.length;
  }
  async function focusFirstInvalid() {
    if (validation?.sections[0]) await focusInvalid(validation.sections[0]);
  }
  async function save() {
    if (busy || checkingHeaderBackground) return false;
    const submittedInput = input;
    const parsed = createProjectInputSchema.safeParse(submittedInput);
    if (!parsed.success) {
      failedInput = submittedInput;
      return false;
    }
    const hiddenChanges =
      JSON.stringify(settingsNotShownOnProject(parsed.data)) !==
      JSON.stringify(settingsNotShownOnProject(project));
    const visibleChanges =
      parsed.data.projectTitle !== project.projectTitle ||
      parsed.data.body !== project.body ||
      parsed.data.authentication !== project.authentication ||
      JSON.stringify(parsed.data.contact) !== JSON.stringify(project.contact) ||
      JSON.stringify(parsed.data.ownerOrganizationSlugs) !==
        JSON.stringify(project.ownerOrganizationSlugs) ||
      JSON.stringify(parsed.data.attributions) !==
        JSON.stringify(project.attributions);
    const headerBackgroundChanged = headerBackgroundChange !== undefined;
    if (!hiddenChanges && !visibleChanges && !headerBackgroundChanged)
      return true;
    submitting = true;
    try {
      if (
        await onsave(
          headerBackgroundChange === undefined
            ? parsed.data
            : { ...parsed.data, headerBackgroundChange },
        )
      ) {
        if (hiddenChanges || headerBackgroundChanged) {
          showSuccessToast({
            id: "project-settings-saved",
            message: m.project_workspace_settings_saved(),
          });
        }
        return true;
      } else failedInput = submittedInput;
    } catch {
      failedInput = submittedInput;
    } finally {
      submitting = false;
    }
    return false;
  }
  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || checkingHeaderBackground) return;
    if (!validate()) await focusFirstInvalid();
    else if (await save()) open = false;
    else if (error) {
      await tick();
      document.getElementById(`${id}-save-error`)?.focus();
    }
  }
</script>

<EditorDialog
  {dirty}
  saveOnExit={{ save, validate, focusInvalid: focusFirstInvalid }}
  busy={busy || checkingHeaderBackground}
  title={m.project_detail_settings()}
  description={m.project_workspace_settings_description()}
  variant="settings"
  closeLabel={m.project_workspace_settings_closed()}
  dir={direction}
  contentProps={{
    onOpenAutoFocus: focusInitialTarget,
    onCloseAutoFocus: restoreOpenerFocus,
    escapeKeydownBehavior: busy ? "ignore" : "close",
    interactOutsideBehavior: busy ? "ignore" : "close",
  }}
  bind:open
>
  <form
    novalidate
    id={formId}
    class="
      relative flex h-full min-w-0 gap-4 [--field-padding:17px]
      [--field-radius:0.75rem]
      max-sm:flex-col max-sm:gap-3
    "
    onsubmit={submit}
    aria-busy={busy}
  >
    <ProjectSectionNavigation
      {id}
      dir={direction}
      label={m.project_detail_settings()}
      sections={navigation}
      active={activeSection}
      onSelect={(section: NavigationSection) => {
        revealSection({ section });
      }}
    />
    <fieldset
      class="
        flex min-h-0 min-w-0 flex-1 scroll-pt-0 flex-col gap-4 overflow-y-auto
        overscroll-contain
        sm:scroll-pt-7 sm:gap-7 sm:rounded-2xl sm:border sm:border-sky-lighter
        sm:bg-sky-white sm:p-7
      "
      disabled={busy}
      {@attach attach}
    >
      <section
        class="
          flex shrink-0 flex-col gap-4
          focus-visible:outline-2 focus-visible:-outline-offset-2
          focus-visible:outline-primary-base
          sm:gap-6
        "
        id={`${id}-details`}
        aria-labelledby={`${id}-details-heading`}
        tabindex="-1"
      >
        <h2
          class="m-0 text-lg/6 font-semibold text-ink-darker"
          id={`${id}-details-heading`}
        >
          {m.project_create_details()}
        </h2>
        <RequiredFieldsNote />
        <Field
          label={m.project_create_name()}
          bind:value={projectTitle}
          error={validation?.errors.get(nameId)}
          placeholder={m.project_create_name_placeholder()}
          inputProps={{
            id: nameId,
            required: true,
            maxlength: projectTitleSchema.maxLength ?? undefined,
          }}
        />
        <div
          id={descriptionId}
          tabindex="-1"
          class="
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
          role="group"
          aria-label={m.project_create_body()}
        >
          <RichTextEditor
            id={bodyId}
            label={m.project_create_body()}
            value={body}
            onValueChange={(value: string) => {
              body = value;
            }}
            placeholder={m.project_create_body_placeholder()}
            disabled={busy}
            {...getProjectBodyEditorFeedback({ status: bodyStatus })}
          />
        </div>
        <ProjectHeaderBackgroundField
          savedImageSrc={project.headerBackgroundImageSrc}
          change={headerBackgroundChange}
          disabled={busy}
          onChange={(
            change: UpdateProjectSettingsInput["headerBackgroundChange"],
          ) => {
            headerBackgroundChange = change;
            failedInput = undefined;
          }}
          onPendingChange={(checking: boolean) => {
            checkingHeaderBackground = checking;
          }}
        />
      </section>
      <section
        class="
          flex shrink-0 flex-col gap-4 border-t border-sky-lighter pt-4
          focus-visible:outline-2 focus-visible:-outline-offset-2
          focus-visible:outline-primary-base
          sm:gap-6 sm:pt-7
        "
        id={`${id}-organizations`}
        aria-labelledby={`${id}-organizations-heading`}
        tabindex="-1"
      >
        <h2
          class="m-0 text-lg/6 font-semibold text-ink-darker"
          id={`${id}-organizations-heading`}
        >
          {m.project_create_organizations()}
        </h2>
        <div class="grid min-w-0 gap-3">
          <div class="grid min-w-0 gap-1">
            <h3 class="m-0 text-base font-semibold text-ink-darker">
              {m.project_create_owner_heading()}
            </h3>
            <p class="m-0 text-ink-light">
              {m.project_create_owners_description()}
            </p>
          </div>
          {#if optionsStatus === "loading"}
            <p
              class="m-0 flex flex-wrap items-start gap-2 text-ink-light"
              role="status"
            >
              <Spinner />
              {m.project_create_options_loading()}
            </p>
          {:else if optionsStatus === "error"}
            <p class="m-0 text-ink-light" role="alert">
              {m.project_create_options_error()}
            </p>
            <Button
              variant="neutral"
              size="control"
              class="justify-self-start"
              onclick={retryOrganizations}>{m.project_create_retry()}</Button
            >
          {/if}
          {#if !canManageOwners}
            <p dir="auto"
              >{new Intl.ListFormat(getLocale()).format(
                displayedOwners.map((org) => org.name),
              )}</p
            >
          {:else}
            {#each owners as owner, index (owner.id)}
              <div
                class="
                  flex items-end gap-2
                  *:first:min-w-0 *:first:flex-1
                "
              >
                <ProjectOrganizationPicker
                  inputId={`${id}-owner-${owner.id}`}
                  error={validation?.errors.get(`${id}-owner-${owner.id}`)}
                  organizations={ownerOrganizationChoices}
                  {direction}
                  label={m.project_create_organization_label({
                    number: formatExactAmount(index + 1),
                  })}
                  bind:value={
                    () => owner.slug || undefined,
                    (value: string | undefined) => {
                      owner.slug = value ?? "";
                    }
                  }
                  disabled={busy || optionsStatus !== "ready"}
                  name="ownerOrganizationSlugs"
                  required
                  disabledSlugs={owners
                    .filter((entry) => entry.id !== owner.id)
                    .map((entry) => entry.slug)}
                />
                {#if owners.length > 1}
                  <Button
                    variant="neutral"
                    size="icon"
                    disabled={busy || optionsStatus !== "ready"}
                    aria-label={m.project_create_remove_organization({
                      number: formatExactAmount(index + 1),
                    })}
                    onclick={() => removeOwner(index)}
                    ><Icon name="close" /></Button
                  >
                {/if}
              </div>
            {/each}
            {#if optionsStatus === "ready" && owners.length < ownerOrganizationChoices.length}
              <Button
                variant="quiet"
                size="control"
                class="justify-self-start"
                disabled={busy}
                onclick={addOwner}
                ><Icon
                  name="plus"
                  size={16}
                />{m.project_create_add_organization()}</Button
              >
            {/if}
          {/if}
          {#if organizationLinks.length}
            <div class="flex flex-wrap gap-2">
              {#each organizationLinks as link (link.href)}
                <Button
                  variant="neutral"
                  size="control"
                  href={link.href}
                  class="min-h-11 max-w-full text-start"
                  disabled={busy}
                >
                  <span class="min-w-0 wrap-anywhere whitespace-normal"
                    >{link.label}</span
                  >
                </Button>
              {/each}
            </div>
          {/if}
        </div>
        <div
          class="
            grid min-w-0 gap-3
            focus-visible:outline-2 focus-visible:-outline-offset-2
            focus-visible:outline-primary-base
          "
          id={`${id}-public-credits`}
          role="group"
          aria-labelledby={`${id}-public-credits-heading`}
          tabindex="-1"
        >
          <div class="grid min-w-0 gap-1">
            <h3
              class="m-0 text-base font-semibold text-ink-darker"
              id={`${id}-public-credits-heading`}
            >
              {m.project_create_credits()}
            </h3>
            <p class="m-0 text-ink-light">
              {m.project_create_credits_description()}
            </p>
          </div>
          <ProjectAttributionsEditor
            id={`${id}-credit`}
            bind:this={creditEditor}
            errors={validation?.errors}
            bind:drafts={attributions}
            organizations={creditOrganizationChoices}
            {direction}
            disabled={busy}
          />
        </div>
      </section>
      <section
        class="
          flex shrink-0 flex-col gap-3 border-t border-sky-lighter pt-4
          focus-visible:outline-2 focus-visible:-outline-offset-2
          focus-visible:outline-primary-base
          sm:gap-6 sm:pt-7
        "
        id={`${id}-access`}
        aria-labelledby={`${id}-access-heading`}
        tabindex="-1"
      >
        <h2
          class="m-0 text-lg/6 font-semibold text-ink-darker"
          id={`${id}-access-heading`}
        >
          {m.project_workspace_settings_access()}
        </h2>
        <ProjectAccessFields
          {id}
          layout="settings"
          {direction}
          disabled={busy}
          bind:authentication
          bind:emailUpdates
          bind:contactEmail
          bind:emailTypeMismatch
          contactEmailError={validation?.errors.get(contactEmailId)}
          {showContactEmail}
          {contactEmailRequired}
        />
      </section>
      <section
        class="
          flex shrink-0 flex-col gap-4 border-t border-sky-lighter pt-4
          focus-visible:outline-2 focus-visible:-outline-offset-2
          focus-visible:outline-primary-base
          sm:gap-6 sm:pt-7
        "
        id={`${id}-languages`}
        aria-labelledby={`${id}-languages-heading`}
        tabindex="-1"
      >
        <ProjectLanguageFields
          {id}
          {direction}
          disabled={busy}
          hasOriginalBody={bodyStatus.html !== ""}
          errors={validation?.errors}
          bind:targetLanguageCodes
          bind:dynamicTranslationEnabled
          bind:activeLocalizations
        />
      </section>
      {#if onEmailUpdates}
        <EmailUpdateSettingsSection
          id={`${id}-email-updates`}
          disabled={busy || checkingHeaderBackground}
          onopen={onEmailUpdates}
        />
      {/if}
      {#if canDelete}
        <WorkspaceDeletion
          target={{ kind: "project", project }}
          dir={direction}
          sectionId={`${id}-danger-zone`}
          disabled={busy || checkingHeaderBackground}
        />
      {/if}
    </fieldset>
  </form>
  {#snippet footer(requestClose)}
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <ProjectValidationSummary
        sections={validation?.sections ?? []}
        disabled={busy || checkingHeaderBackground}
        onSelect={focusInvalid}
      />
      {#if error}
        <p
          class="m-0 text-red-darkest"
          role="alert"
          tabindex="-1"
          id={`${id}-save-error`}
        >
          {error}
        </p>
      {/if}
      <div class="flex flex-wrap justify-end gap-3">
        <Button
          variant="neutral"
          size="control"
          disabled={busy || checkingHeaderBackground}
          onclick={requestClose}
        >
          {m.project_create_cancel()}
        </Button>
        <Button
          type="submit"
          form={formId}
          variant="solid"
          size="control"
          disabled={busy || checkingHeaderBackground}
        >
          {#if busy}<Spinner />{/if}
          {busy
            ? m.project_workspace_settings_saving()
            : m.project_workspace_settings_save()}
        </Button>
      </div>
    </div>
  {/snippet}
</EditorDialog>
