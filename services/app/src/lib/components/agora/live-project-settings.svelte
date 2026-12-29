<script lang="ts">
  import {
    createQuery,
    matchQuery,
    useQueryClient,
  } from "@tanstack/svelte-query";
  import {
    type ComponentProps,
    onDestroy,
    onMount,
    type Snippet,
    tick,
  } from "svelte";

  import {
    hasHttpStatus,
    isUncertainWrite,
  } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsConflict,
    isProjectSettingsUnavailable,
    projectDefaultsMatch,
    type ProjectManagementSettings,
    projectManagementSettingsOptions,
    projectSettingsMatches,
    refreshProjectManagementAfterSettingsSave,
    saveProjectManagementSettings,
    type SaveProjectManagementSettingsRequest,
  } from "#lib/api/project-management-settings.js";
  import {
    isTransientReadFailure,
    showReadRetry,
  } from "#lib/api/safe-read-retry.js";
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { getDisplayLocale } from "$components/shared/display-language-navigation.js";
  import { projectParticipantContactSchema } from "$logic/agora/project-contact.js";
  import { projectTitleSchema } from "$logic/agora/project-creation.js";
  import { optionalProjectText } from "$logic/agora/project-fields.js";
  import { getProjectBodyStatus } from "$logic/agora/project-rich-text.js";
  import {
    projectSurveyEditImpact,
    projectSurveysMatch,
  } from "$logic/agora/project-survey.js";
  import { getEditorRegistration } from "$state/agora/editor-navigation.js";
  import Button from "$ui/shared/button.svelte";
  import Field from "$ui/shared/field.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import Panel from "$ui/shared/panel.svelte";
  import ReadRetry from "$ui/shared/read-retry.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import {
    MAX_LENGTH_NAME_CREATOR,
    MAX_LENGTH_TITLE,
  } from "../../../../../shared/src/shared.js";
  import type { SurveyImpact } from "../../../../../shared/src/surveyChoice.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailUpdateSettingsSection from "./email-update-settings-section.svelte";
  import LiveDeletionSection from "./live-deletion-section.svelte";
  import LiveProjectAttributions from "./live-project-attributions.svelte";
  import LiveProjectBanner from "./live-project-banner.svelte";
  import LiveProjectDefaults from "./live-project-defaults.svelte";
  import LiveProjectOwnershipSettings from "./live-project-ownership-settings.svelte";
  import LiveProjectSummary from "./live-project-summary.svelte";
  import ManagementEditActions from "./management-edit-actions.svelte";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import { getManagementToolbar } from "./management-toolbar.js";
  import { organizationBackLink } from "./organization-navigation.js";
  import ProjectConflictDialog from "./project-conflict-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getProjectBodyEditorFeedback,
    projectBodyError,
    projectParticipationModeIcon,
    projectParticipationModeLabel,
  } from "./project-presentation.js";
  import {
    contactFields,
    contactLabels,
    createProjectSettingsDraft,
    type ProjectChoices,
    type ProjectConflictReview,
    type ProjectDefaults,
    type ProjectSettingsDraft,
    reviewProjectSettings,
  } from "./project-settings-review.js";
  import {
    projectSettingsHash,
    type ProjectSettingsLink,
    type ProjectSettingsTarget,
  } from "./project-settings-target.js";
  import {
    pinnedQuestion,
    surveyQuestionBookmark,
  } from "./ranking-source-navigation.js";
  import { createSettingsSectionScroller } from "./settings-section-scroller.js";
  import SettingsSections from "./settings-sections.svelte";
  import SurveyEditorDialog from "./survey-editor-dialog.svelte";
  import SurveyImpactDialog from "./survey-impact-dialog.svelte";

  let {
    projectSlugId,
    userId,
    focusOpener,
    overviewHeading,
    overviewReady,
    settingsOpen,
    openingSettings,
    openSettings,
    actions,
    linkSettings,
    settingsTrigger,
    editField,
  }: {
    projectSlugId: string;
    userId: string;
    focusOpener: () => void;
    overviewHeading: Snippet<[stagedTitle?: string]>;
    overviewReady: boolean;
    settingsOpen: boolean;
    openingSettings: boolean;
    openSettings: (event: MouseEvent) => Promise<void>;
    actions: Snippet;
    linkSettings: Snippet | undefined;
    settingsTrigger: Snippet;
    editField: ProjectSettingsLink;
  } = $props();
  const session = getProjectManagementSession();
  const toolbar = getManagementToolbar();
  const cache = useQueryClient();
  const locale = $derived(getDisplayLocale());
  const options = $derived(
    projectManagementSettingsOptions({
      client: session.client,
      getUserId: () => session.userId,
      onSessionError: session.reportSessionError,
      projectSlugId,
      locale,
    }),
  );
  const query = createQuery(() => options);
  const showRetry = $derived(showReadRetry(query));
  let mustVerifyRead = $state(false);
  const saveBlockedByRead = $derived(
    mustVerifyRead || (query.isError && !isTransientReadFailure(query.error)),
  );
  // Only a successful fetch clears this latch. A later transient error (or
  // a manual cache update) does not verify a previously rejected read.
  onMount(() =>
    cache.getQueryCache().subscribe((event) => {
      if (
        event.type !== "updated" ||
        !matchQuery({ queryKey: options.queryKey, exact: true }, event.query)
      )
        return;
      if (
        event.action.type === "error" &&
        !isTransientReadFailure(event.action.error)
      )
        mustVerifyRead = true;
      else if (event.action.type === "success" && !event.action.manual)
        mustVerifyRead = false;
    }),
  );
  const id = $props.id();
  const formId = `${id}-form`;
  const titleId = `${id}-name`;
  const bodyId = `${id}-body`;
  const issueId = `${id}-issue`;
  const validationId = `${id}-validation`;
  const saveButtonId = `${id}-save`;
  let surveyEditorEpoch = $state(0);
  let open = $derived(settingsOpen);
  let closeFailed = $state(false);
  let operation = $state<"save" | "leave" | "check">();
  const busy = $derived(operation !== undefined);
  let banner = $state<{
    isDirty(): boolean;
    isBusy(): boolean;
    clearDraft(): void;
  }>();
  const bannerDirty = $derived(!!banner?.isDirty());
  const settingsBusy = $derived(busy || !!banner?.isBusy());
  type NavigationSection =
    | "details"
    | "links"
    | "organizations"
    | "access"
    | "moderation"
    | "languages"
    | "contact"
    | "email-updates"
    | "danger-zone";
  let activeSection = $state<NavigationSection>("details");
  const navigation: { id: NavigationSection; label: string }[] = $derived([
    { id: "details", label: m.project_create_details() },
    ...(!saveBlockedByRead && linkSettings
      ? ([{ id: "links", label: m.project_address_links() }] satisfies {
          id: NavigationSection;
          label: string;
        }[])
      : []),
    { id: "organizations", label: m.app_account_organizations() },
    { id: "access", label: m.project_detail_participation() },
    { id: "moderation", label: m.moderation_section() },
    { id: "languages", label: m.project_create_languages() },
    { id: "contact", label: m.project_create_contact_heading() },
    ...(!saveBlockedByRead
      ? ([
          { id: "email-updates", label: m.email_update_section() },
          { id: "danger-zone", label: m.account_deletion_danger_zone() },
        ] satisfies { id: NavigationSection; label: string }[])
      : []),
  ]);
  const scroller = createSettingsSectionScroller<NavigationSection>({
    id,
    sections: () => navigation,
    onActiveChange: (section) => {
      activeSection = section;
    },
  });
  let mounted = true;
  onDestroy(() => {
    mounted = false;
  });
  function active() {
    return mounted && session.userId === userId;
  }
  function hasCurrentAccess() {
    return active() && !saveBlockedByRead;
  }
  async function close() {
    closeFailed = false;
    open = false;
    await tick();
    if (!active() || !settingsOpen) return;
    try {
      const parent = managementProjectSlugHref(projectSlugId);
      const replace = (href: string) =>
        goto(href, { replace: true, reset: false });
      const previous = organizationBackLink({
        origin: page.state.previousScreen,
        observedPush: true,
        replace,
      });
      if (previous && new URL(previous.href).pathname === parent) {
        await previous.follow();
      } else {
        await replace(parent);
      }
    } catch {
      if (!active()) return;
      closeFailed = true;
      open = true;
    }
  }

  // Keep the first edited revision as the baseline even when a background
  // read updates the query. A pristine editor always shows the latest read.
  type Draft = ProjectSettingsDraft;
  type SaveIssue =
    | { kind: "failed" | "changed" }
    | {
        kind: "checking";
        request: SaveProjectManagementSettingsRequest;
        baseline: ProjectManagementSettings;
        exit: boolean;
      }
    | ProjectConflictReview;
  const unavailable = $derived(query.data === null);
  // Tie the draft's lifetime to access, not to background data refreshes.
  const editor = $derived.by(() => {
    if (unavailable || session.userId !== userId) return;
    const state = $state<{
      draft?: Draft;
      issue?: SaveIssue;
      attempted?: boolean;
    }>({});
    return state;
  });
  const draft = $derived(editor?.draft);
  const issue = $derived(editor?.issue);
  const values = $derived(
    editor && query.data
      ? (draft ?? createProjectSettingsDraft(query.data))
      : undefined,
  );
  const bodyStatus = $derived(getProjectBodyStatus(values?.body ?? ""));
  function hasBodyEdit({
    value,
    status,
    saved,
  }: {
    value: string;
    status: ReturnType<typeof getProjectBodyStatus>;
    saved: string;
  }) {
    return (
      value !== saved &&
      (status.failure !== undefined ||
        status.html !== getProjectBodyStatus(saved).html)
    );
  }
  const dirtyContent = $derived(
    draft !== undefined &&
      (draft.projectTitle !== draft.baseline.projectTitle ||
        hasBodyEdit({
          value: draft.body,
          status: bodyStatus,
          saved: draft.baseline.body,
        })),
  );
  const dirtyContact = $derived(
    draft !== undefined &&
      JSON.stringify(draft.contact) !==
        JSON.stringify(contactFields(draft.baseline.contact)),
  );
  const dirtySurvey = $derived(
    draft !== undefined &&
      !projectSurveysMatch({ from: draft.baseline.survey, to: draft.survey }),
  );
  const dirtyDefaults = $derived(
    draft !== undefined &&
      !projectDefaultsMatch({
        settings: draft.baseline,
        defaults: draft.defaults,
      }),
  );
  const emailChangeDenied = $derived(
    !query.data?.canConfigureEmailUpdates &&
      draft?.defaults.emailUpdatesEnabled !==
        draft?.baseline.emailUpdatesEnabled,
  );
  const emailIssue = $derived(
    emailChangeDenied
      ? m.email_unavailable()
      : values?.defaults.emailUpdatesEnabled &&
          values.defaults.participationMode !== "email_verification" &&
          (!values.baseline.emailUpdatesEnabled ||
            values.defaults.participationMode !==
              values.baseline.participationMode)
        ? values.baseline.emailUpdatesEnabled
          ? m.project_defaults_email_guard()
          : m.email_updates_require_verification()
        : undefined,
  );
  const mode = $derived(values?.defaults.participationMode);
  const dirty = $derived(
    !unavailable &&
      (dirtyContent || dirtyContact || dirtySurvey || dirtyDefaults),
  );

  const fieldsDisabled = $derived(
    busy || issue?.kind === "checking" || issue?.kind === "conflict",
  );
  function edit(update: (value: Draft) => void) {
    if (!editor || !values || fieldsDisabled) return;
    editor.draft ??= values;
    editor.issue = undefined;
    update(editor.draft);
    if (!dirty) discard();
  }
  function displayedTitle() {
    return values?.projectTitle ?? "";
  }
  function displayedContactField(field: ContactField) {
    return values?.contact[field] ?? "";
  }
  const contactInputs = $derived({
    email: optionalProjectText(values?.contact.email ?? ""),
    firstName: optionalProjectText(values?.contact.firstName ?? ""),
    lastName: optionalProjectText(values?.contact.lastName ?? ""),
    roleLabel: optionalProjectText(values?.contact.roleLabel ?? ""),
    websiteUrl: optionalProjectText(values?.contact.websiteUrl ?? ""),
  });
  const populatedContact = $derived(
    Object.values(contactInputs).some((value) => value !== undefined),
  );
  const contactRemovalBlocked = $derived(
    !!query.data?.contactRemovalBlocked && !!values?.baseline.contact,
  );
  const emailRequiredForUpdates = $derived(
    !!values?.defaults.emailUpdatesEnabled &&
      (dirtyContact || !values.baseline.emailUpdatesEnabled),
  );
  const missingContact = $derived(
    dirtyContact && !populatedContact && contactRemovalBlocked
      ? m.project_contact_removal_blocked()
      : emailRequiredForUpdates && !contactInputs.email
        ? m.conversation_settings_contact()
        : undefined,
  );
  const contactEmailRequired = $derived(
    emailRequiredForUpdates ||
      (dirtyContact && (populatedContact || contactRemovalBlocked)),
  );
  const contactResult = $derived(
    projectParticipantContactSchema.safeParse(contactInputs),
  );
  const errors = $derived.by(() => {
    const errors: Record<string, string | undefined> = {};
    if (editor?.attempted && dirtyContent && values) {
      if (!projectTitleSchema.safeParse(values.projectTitle).success)
        errors[titleId] = m.project_form_name_required();
      const originalBodyError = projectBodyError(bodyStatus.failure);
      if (originalBodyError) errors[bodyId] = originalBodyError;
    }
    if (
      editor?.attempted &&
      dirtyContact &&
      contactEmailRequired &&
      !contactResult.success
    ) {
      for (const { path } of contactResult.error.issues) {
        if (path[0] === "email")
          errors[`${id}-email`] = m.project_form_email_invalid();
        else if (path[0] === "websiteUrl")
          errors[`${id}-websiteUrl`] = m.project_form_https_url();
      }
    }
    if (missingContact) errors[`${id}-email`] = missingContact;
    return errors;
  });
  const validationMessage = $derived(
    emailIssue ??
      missingContact ??
      (Object.keys(errors).length
        ? m.project_settings_leave_invalid()
        : undefined),
  );
  const saveDisabled = $derived(
    fieldsDisabled || saveBlockedByRead || !!emailIssue || !!missingContact,
  );
  type ContactField = keyof Draft["contact"];
  async function accept({
    confirmed,
    editToken,
    exit,
  }: {
    confirmed: ProjectManagementSettings;
    editToken: string;
    exit: boolean;
  }) {
    const savingEditor = editor;
    if (!active() || !savingEditor) return;
    if (
      query.data?.editToken === editToken &&
      query.data.surveyRevision <= confirmed.surveyRevision
    ) {
      await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
      if (!active() || editor !== savingEditor) return;
      cache.setQueryData(options.queryKey, confirmed);
    }
    void refreshProjectManagementAfterSettingsSave({
      cache,
      userId,
      projectSlugId,
    });
    savingEditor.draft = undefined;
    savingEditor.issue = undefined;
    savingEditor.attempted = false;
    operation = undefined;
    showSuccessToast({
      id: "project-settings-saved",
      message: m.project_workspace_settings_saved(),
    });
    if (!exit && !settingsOpen) await focusToolbar();
  }
  async function readFresh() {
    // Neither preflight nor recovery can use a read started before Save.
    const key = options.queryKey;
    await cache.cancelQueries({ queryKey: key, exact: true });
    if (!active() || unavailable || key !== options.queryKey) return;
    try {
      const result = await query.refetch({ throwOnError: true });
      if (result.isSuccess && active() && key === options.queryKey)
        return result.data ?? undefined;
    } catch {
      // The query owns read errors. A cancellation must not promote cached
      // data to a fresh confirmation or be classified as a failed write.
      return;
    }
  }
  async function reconcile(attempt: Extract<SaveIssue, { kind: "checking" }>) {
    const checkingEditor = editor;
    if (!checkingEditor) return;
    const confirmed = await readFresh();
    if (!confirmed || checkingEditor !== editor || !draft) return false;
    if (
      !projectSettingsMatches({
        confirmed,
        requested: attempt.request,
        baseline: attempt.baseline,
      })
    ) {
      const review = reviewProjectSettings({ draft, current: confirmed });
      if (review.kind === "conflict") {
        checkingEditor.issue = review;
        return false;
      }
      checkingEditor.draft = review.draft;
      if (dirty) {
        // A recheck can update untouched fields, but never submits the draft.
        checkingEditor.issue = {
          kind:
            confirmed.editToken !== attempt.request.editToken ||
            confirmed.surveyRevision !== attempt.baseline.surveyRevision
              ? "changed"
              : "failed",
        };
        return false;
      }
    }
    await accept({
      confirmed,
      editToken: attempt.request.editToken,
      exit: attempt.exit,
    });
    return true;
  }
  async function check() {
    if (busy || issue?.kind !== "checking") return;
    const originalIssue = issue;
    operation = "check";
    try {
      await reconcile(issue);
    } finally {
      operation = undefined;
    }
    if (issue !== originalIssue) await focusIssue();
  }
  async function focusIssue() {
    await tick();
    if (active()) document.getElementById(issueId)?.focus();
  }
  async function resolveConflict(choices?: ProjectChoices) {
    if (!active() || !editor || issue?.kind !== "conflict" || !draft) return;
    if (choices) {
      const review = reviewProjectSettings({
        draft,
        current: issue.current,
        choices,
      });
      if (review.kind !== "ready") return;
      editor.draft = review.draft;
      if (!dirty) discard();
    }
    editor.issue = undefined;
    await tick();
    if (!active()) return;
    if (settingsOpen) document.getElementById(titleId)?.focus();
    else if (dirty) document.getElementById(saveButtonId)?.focus();
    else focusOpener();
  }
  async function done(event: SubmitEvent) {
    event.preventDefault();
    if (settingsBusy || !editor) return;
    if (bannerDirty) {
      const form = document.getElementById(formId);
      const target =
        form?.querySelector<HTMLElement>("[data-banner-action]:enabled") ??
        form?.querySelector<HTMLElement>(
          "[data-banner-recovery] button:enabled",
        ) ??
        form?.querySelector<HTMLElement>("[data-project-banner]");
      if (target) revealField(target);
      return;
    }
    editor.attempted = true;
    const firstError = Object.keys(errors)[0];
    if (firstError) {
      await tick();
      if (active()) document.getElementById(firstError)?.focus();
      return;
    }
    if (emailIssue) {
      scroller.reveal({ section: "access" });
      return;
    }
    await close();
  }
  function settingsRequest(current: Draft) {
    const request: SaveProjectManagementSettingsRequest = {
      projectSlugId,
      editToken: current.baseline.editToken,
    };
    if (dirtyContent) {
      request.content = {
        projectTitle: current.projectTitle.trim(),
        body: bodyStatus.html,
      };
    }
    if (dirtyContact) {
      if (!populatedContact) request.contact = null;
      else if (contactResult.success)
        request.contact = { ...contactInputs, email: contactResult.data.email };
      else return;
    }
    if (dirtySurvey) {
      request.surveyEdit = {
        expectedRevision: current.baseline.surveyRevision,
        survey: current.survey ?? null,
      };
    }
    if (dirtyDefaults) {
      request.defaults = {
        participationMode: current.defaults.participationMode,
        emailUpdatesEnabled:
          current.defaults.emailUpdatesEnabled !==
          current.baseline.emailUpdatesEnabled
            ? current.defaults.emailUpdatesEnabled
            : undefined,
        preModerationEnabled:
          current.defaults.preModerationEnabled !==
          current.baseline.preModerationEnabled
            ? current.defaults.preModerationEnabled
            : undefined,
        languageSettings: $state.snapshot(current.defaults.languageSettings),
      };
    }
    return request;
  }
  async function save({
    exit,
    surveyEdit,
  }: {
    exit: boolean;
    surveyEdit?: { opening: Draft; survey: ProjectSurvey | undefined };
  }): Promise<boolean | undefined> {
    const client = session.client;
    const editing = editor;
    const opening = draft ?? surveyEdit?.opening ?? values;
    const editedSurvey = surveyEdit ? surveyEdit.survey : values?.survey;
    const hasSurveyEdit =
      opening !== undefined &&
      !projectSurveysMatch({ from: opening.baseline.survey, to: editedSurvey });
    if (
      !opening ||
      !client ||
      !editing ||
      !active() ||
      (bannerDirty && !surveyEdit) ||
      settingsBusy ||
      fieldsDisabled ||
      saveBlockedByRead ||
      emailIssue
    )
      return false;
    if (!(dirtyContent || dirtyContact || dirtyDefaults || hasSurveyEdit)) {
      if (exit) discard();
      return exit;
    }
    editing.attempted = true;
    editing.issue = undefined;
    const firstError = Object.keys(errors)[0];
    if (firstError) {
      if (surveyEdit) return false;
      await tick();
      if (active())
        document.getElementById(open ? firstError : validationId)?.focus();
      return undefined;
    }
    operation = exit ? "leave" : "save";
    // Hold the bookmarked question's opening revision while the nested
    // editor is still responsible for a possibly cancelled leave attempt.
    if (surveyEdit) editing.draft ??= opening;
    let attempt: Extract<SaveIssue, { kind: "checking" }> | undefined;
    try {
      const current = await readFresh();
      if (!current || editing !== editor || !hasCurrentAccess()) return false;
      const candidate = { ...opening, survey: editedSurvey };
      const review = reviewProjectSettings({ draft: candidate, current });
      if (review.kind === "conflict") {
        editing.draft = candidate;
        editing.issue = review;
        // Move the leave attempt into the outer editor; a stale child copy
        // must not be able to undo the user's conflict decisions.
        if (surveyEdit) surveyEditorEpoch++;
        return undefined;
      }
      if (
        !projectSurveysMatch({ from: current.survey, to: review.draft.survey })
      ) {
        const impact = projectSurveyEditImpact({
          previous: current.survey,
          next: review.draft.survey,
        });
        if (
          (impact.required.length ||
            impact.clearedWriteIns.length ||
            impact.removed.length ||
            (current.survey && impact.optional.length)) &&
          !(await confirmImpact({
            impact,
            owner: surveyEdit ? "survey-editor" : "project",
          }))
        )
          return undefined;
      }
      if (!hasCurrentAccess() || editing !== editor) return false;
      // An explicit Save from the leave decision owns this candidate from
      // here on, including if the write's outcome needs to be checked.
      editing.draft = review.draft;
      // Recheck the combined defaults and contact after merging concurrent edits.
      if (validationMessage) {
        if (surveyEdit) surveyEditorEpoch++;
        return undefined;
      }
      if (!dirty) {
        await accept({
          confirmed: current,
          editToken: current.editToken,
          exit,
        });
        return true;
      }
      const request = settingsRequest(review.draft);
      if (!request) {
        editing.issue = { kind: "failed" };
        return false;
      }
      attempt = { kind: "checking", request, baseline: current, exit };
      const confirmed = await saveProjectManagementSettings({
        client,
        request,
        locale,
      });
      if (editing !== editor || !active()) return false;
      await accept({ confirmed, editToken: request.editToken, exit });
      return true;
    } catch (error) {
      if (!active()) return false;
      session.reportSessionError(error);
      if (
        attempt &&
        ((attempt.request.contact === null && hasHttpStatus(error, 400)) ||
          (attempt.request.defaults?.emailUpdatesEnabled !== undefined &&
            hasHttpStatus(error, 403)))
      ) {
        // A rejected email change need not mean project access was revoked.
        editing.issue = { kind: "failed" };
        await readFresh();
        if (editing !== editor) return false;
        if (surveyEdit) surveyEditorEpoch++;
        if (exit) return undefined;
      } else if (isProjectSettingsUnavailable(error)) {
        clearUnavailableProjectSettings({
          cache,
          userId,
          projectSlugId,
        });
      } else if (editing !== editor) {
        return false;
      } else if (
        attempt &&
        (isProjectSettingsConflict(error) || isUncertainWrite(error))
      ) {
        editing.issue = isProjectSettingsConflict(error)
          ? { kind: "changed" }
          : attempt;
        if (await reconcile(attempt)) return true;
        if (surveyEdit) surveyEditorEpoch++;
        if (exit) return undefined;
      } else {
        editing.issue = { kind: "failed" };
        if (surveyEdit && attempt) {
          surveyEditorEpoch++;
          return undefined;
        }
      }
      if (issue && !exit) await focusIssue();
      return false;
    } finally {
      operation = undefined;
    }
  }
  export async function saveBeforeActivityDraft(dismissPicker: () => void) {
    if (!active()) return false;
    const ready =
      !settingsBusy && !leaving && (!dirty || (await save({ exit: true })));
    if (ready && active() && !dirty) return true;
    dismissPicker();
    await tick();
    if (active())
      document
        .getElementById(validationMessage ? validationId : issueId)
        ?.focus();
    return false;
  }
  function issueMessage() {
    if (issue?.kind === "checking")
      return m.project_settings_save_unconfirmed();
    if (issue?.kind === "changed") return m.project_settings_save_conflict();
    if (issue?.kind === "failed") return m.project_workspace_settings_error();
  }
  function surveyNavigationError() {
    return validationMessage ?? issueMessage();
  }

  function discard() {
    if (!editor) return;
    editor.draft = undefined;
    editor.attempted = false;
    editor.issue = undefined;
  }
  async function focusToolbar() {
    await tick();
    if (active() && !settingsOpen && !dirty) focusOpener();
  }
  function applySurvey({
    opening,
    survey,
  }: {
    opening: Draft;
    survey: ProjectSurvey | undefined;
  }) {
    if (!editor || fieldsDisabled) return;
    editor.draft ??= opening;
    editor.draft.survey = survey;
    editor.issue = undefined;
    if (!dirty) discard();
  }
  interface ImpactReview {
    impact: SurveyImpact;
    owner: "survey-editor" | "project";
    resolve: (approved: boolean) => void;
  }
  let impactReview = $state.raw<ImpactReview>();
  function confirmImpact(review: Omit<ImpactReview, "resolve">) {
    return new Promise<boolean>((resolve) => {
      impactReview = {
        ...review,
        resolve(approved) {
          impactReview = undefined;
          resolve(approved);
        },
      };
    });
  }
  onDestroy(() => impactReview?.resolve(false));

  const register = getEditorRegistration();
  let leaving = $state.raw<{ resume: () => void }>();
  function registerOverview() {
    return register?.({
      skipWhenClean: true,
      needsDecision: () =>
        settingsBusy ||
        !!leaving ||
        (bannerDirty && open) ||
        (dirty && !openingSettings && (!settingsOpen || open)),
      requestClose(resume) {
        if (impactReview) {
          impactReview.resolve(false);
          return;
        }
        if (!resume || settingsBusy || leaving) return;
        if (dirty || bannerDirty) leaving = { resume };
        else resume();
      },
    });
  }
  async function resolveOverviewLeave(action: "save" | "discard") {
    const request = leaving;
    if (!request || settingsBusy) return;
    if (action === "save") {
      const saved = await save({ exit: true });
      if (leaving !== request || !active()) return;
      if (!saved) {
        leaving = undefined;
        if (issue) await focusIssue();
        return;
      }
    } else {
      banner?.clearDraft();
      discard();
    }
    leaving = undefined;
    request.resume();
  }
  const surveyPin = $derived(surveyQuestionBookmark(page.url));
  const bookmarkedQuestion = $derived(
    pinnedQuestion({
      pin: surveyPin,
      survey: values?.baseline.survey,
      questionSlugIds: values?.baseline.surveyQuestionSlugIds,
    }),
  );
  const unavailableSurveyPin = $derived(
    (page.url.searchParams.has("surveyQuestion") ||
      page.url.searchParams.has("surveyVersion")) &&
      !bookmarkedQuestion,
  );
  function focusSurveyHeading(heading: HTMLElement) {
    if (settingsOpen || page.url.hash !== "#project-survey") return;
    const frame = requestAnimationFrame(() => {
      heading.scrollIntoView({ block: "start" });
      if (!bookmarkedQuestion) heading.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
  // A child dialog's shallow history pop can replace page.url without
  // changing the target. Let the child restore focus to its opener.
  const settingsHash = $derived(page.url.hash);
  function focusSettingsField(form: HTMLFormElement) {
    const selectors = {
      name: `#${CSS.escape(titleId)}`,
      description: `#${CSS.escape(bodyId)}`,
      contact: `#${CSS.escape(`${id}-email`)}`,
      banner: "[data-project-banner]",
      ownership: "[data-project-ownership]",
      credits: "[data-project-credits]",
      participation: "[data-project-defaults] [role=combobox]",
      survey: "[data-project-survey] button",
    } satisfies Record<ProjectSettingsTarget, string>;
    const target = Object.entries(selectors).find(
      ([key]) => settingsHash === `#project-${key}`,
    );
    const frame = requestAnimationFrame(() => {
      if (!active() || !open) return;
      if (!target) {
        activeSection = "details";
        return;
      }
      const field = form.querySelector<HTMLElement>(target[1]);
      if (!field) return;
      if (target[0] === "ownership") {
        scroller.reveal({ section: "organizations", targetId: field.id });
      } else revealField(field);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
  function revealField(field: HTMLElement) {
    if (!active() || !open || !field.isConnected) return;
    field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }
  function descriptionReady(field: HTMLElement) {
    // The rich-text runtime may arrive after the dialog's opening focus.
    if (page.url.hash !== projectSettingsHash("description")) return;
    if (!field.closest("form")?.contains(document.activeElement))
      revealField(field);
  }
  function stagedProjectSurveyEditor(
    opening: Draft,
  ): ComponentProps<typeof SurveyEditorDialog>["editor"] {
    return {
      action: "edit",
      scope: "project",
      survey: opening.survey,
      confirmedSurvey: opening.baseline.survey,
      apply(survey: ProjectSurvey | undefined) {
        applySurvey({ opening, survey });
      },
      saveOnNavigation: (survey: ProjectSurvey | undefined) =>
        save({ exit: true, surveyEdit: { opening, survey } }),
      discardOnNavigation: discard,
      saveConfirmation: surveyImpactConfirmation,
      saveDescription: m.project_settings_leave_description(),
      navigationError: surveyNavigationError,
    };
  }
</script>

{#snippet impactConfirmation(owner: ImpactReview["owner"])}
  <SurveyImpactDialog
    scope="project"
    impact={impactReview?.owner === owner ? impactReview.impact : undefined}
    oncancel={() => impactReview?.resolve(false)}
    onconfirm={() => impactReview?.resolve(true)}
  />
{/snippet}

{#snippet projectImpactConfirmation()}
  {@render impactConfirmation("project")}
{/snippet}

{#snippet surveyImpactConfirmation()}
  {@render impactConfirmation("survey-editor")}
{/snippet}

{#snippet projectSurveyField(opening: Draft, inSettings: boolean)}
  {@const heading = inSettings ? `${id}-survey` : "project-survey"}
  <section
    data-project-survey
    id={heading}
    tabindex="-1"
    class="grid min-w-0 gap-2"
    aria-label={m.project_survey_heading()}
    {@attach !inSettings && focusSurveyHeading}
  >
    {#if inSettings}
      <h3 class="text-lg font-semibold">{m.project_survey_heading()}</h3>
    {/if}
    {#if !inSettings && unavailableSurveyPin}
      <p role="status">{m.plural_source_unavailable()}</p>
    {:else}
      {#key `${surveyEditorEpoch}:${inSettings ? "" : page.url.search}`}
        <SurveyEditorDialog
          initialQuestion={inSettings ? undefined : surveyPin}
          questionSlugIds={opening.baseline.surveyQuestionSlugIds}
          editor={stagedProjectSurveyEditor(opening)}
          dir={getTextDirection()}
          disabled={fieldsDisabled || saveBlockedByRead}
        />
      {/key}
      {#if !inSettings}
        <p class="text-ink-dark">
          {m.project_detail_participation_description()}
        </p>
      {/if}
    {/if}
  </section>
{/snippet}

{#snippet settingsReadIssue()}
  <ReadRetry
    message={m.project_load_error()}
    label={m.project_create_retry()}
    loading={query.isFetching}
    retry={() => void query.refetch()}
  />
{/snippet}

{#snippet saveIssue()}
  {#if issue?.kind === "conflict" && !unavailable}
    <ProjectConflictDialog review={issue} onclose={resolveConflict} />
  {:else if issue && !unavailable}
    <div class="flex flex-wrap items-center gap-2">
      <p id={issueId} role="status" tabindex="-1">
        {issueMessage()}
      </p>
      {#if issue.kind === "checking" && (!busy || operation === "check")}
        <Button
          variant="neutral"
          size="control"
          loading={operation === "check"}
          onclick={check}
        >
          {m.project_create_check_again()}
        </Button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet edits()}
  {@render settingsTrigger()}
  <ManagementEditActions
    scope="project"
    saveId={saveButtonId}
    saving={operation === "save" && !impactReview}
    saveDisabled={!impactReview && (saveDisabled || !dirty)}
    discardDisabled={fieldsDisabled}
    onsave={() => void save({ exit: false })}
    ondiscard={() => {
      discard();
      void focusToolbar();
    }}
  />
{/snippet}

{#snippet decisions()}
  {#if leaving}
    <EditorDecisionDialog
      mode={bannerDirty ? "discard" : "save-changes"}
      dir={getTextDirection()}
      pending={settingsBusy}
      {saveDisabled}
      saveDescription={m.project_settings_leave_description()}
      saveConfirmation={projectImpactConfirmation}
      oncancel={() => (leaving = undefined)}
      onresolve={resolveOverviewLeave}
    />
  {:else}
    {@render projectImpactConfirmation()}
  {/if}
{/snippet}

<div
  class="contents"
  {@attach registerOverview}
  {@attach toolbar.register({ actions, edits, dirty: () => dirty })}
>
  {#if overviewReady}
    <header
      class="
        grid min-w-0 grid-cols-1 justify-items-start gap-1 border-b
        border-sky-lighter pb-4
      "
    >
      {@render overviewHeading(
        draft && draft.projectTitle !== draft.baseline.projectTitle
          ? draft.projectTitle
          : undefined,
      )}
      {#if values}
        <LiveProjectSummary
          {projectSlugId}
          body={bodyStatus.html}
          {userId}
          {openSettings}
          {editField}
        />
      {:else if query.isPending && !showRetry}
        <Skeleton class="w-2/3" />
        <Skeleton class="mt-2 h-7 w-40 max-w-full" />
      {/if}
    </header>
    <Panel appearance="project" labelledby={`${id}-participation`}>
      <h2
        id={`${id}-participation`}
        class="
          mb-4 border-b border-sky-lighter pb-3 text-lg font-semibold
          text-ink-darker
        "
      >
        {m.project_detail_participation()}
      </h2>
      {#if unavailable}
        <p role="status">{m.project_create_not_found()}</p>
      {:else}
        {#if showRetry && issue?.kind !== "checking" && !busy}
          {@render settingsReadIssue()}
        {/if}
        {#if values && mode}
          <div
            class="
              grid min-w-0
              grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))]
              items-start gap-4
            "
          >
            <Button
              variant="neutral"
              size="control"
              class="min-h-[54px] justify-start text-start whitespace-normal"
              aria-haspopup="dialog"
              aria-label={m.project_summary_edit({
                field: m.project_create_authentication(),
              })}
              aria-describedby={`${id}-mode`}
              href={`${managementProjectSlugHref(projectSlugId, "settings")}${projectSettingsHash("participation")}`}
              data-project-settings-opener={projectSettingsHash(
                "participation",
              )}
              onclick={openSettings}
            >
              <Icon name={projectParticipationModeIcon(mode)} size={18} />
              <span
                id={`${id}-mode`}
                class="min-w-0 flex-1 wrap-anywhere whitespace-normal"
                >{projectParticipationModeLabel(mode)}</span
              >
              <Icon name="chevron" size={16} />
            </Button>
            {@render projectSurveyField(values, false)}
          </div>
        {:else if !showRetry}
          <p class="sr-only" role="status">{m.workspace_page_loading()}</p>
          <Skeleton class="h-14 w-full" />
        {/if}
      {/if}
    </Panel>
  {/if}
  {#if !settingsOpen}
    {#if validationMessage}
      <p id={validationId} role="alert" tabindex="-1">
        {validationMessage}
      </p>
    {/if}
    {@render saveIssue()}
    {@render decisions()}
  {/if}
</div>

{#if settingsOpen}
  <EditorDialog
    bind:open
    dirty={bannerDirty}
    guardNavigation={false}
    busy={settingsBusy}
    onLocalClose={close}
    title={m.project_detail_settings()}
    description={m.project_settings_editor_description()}
    closeLabel={m.project_workspace_settings_closed()}
    dir={getTextDirection()}
    variant="settings"
    contentProps={{
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
      },
    }}
  >
    {#if unavailable}
      <p role="status">{m.project_create_not_found()}</p>
    {:else if values}
      {@const opening = values}
      <form
        {@attach focusSettingsField}
        id={formId}
        novalidate
        autocomplete="off"
        class="
          relative flex h-full min-w-0 [--field-padding:17px]
          [--field-radius:0.75rem]
        "
        onsubmit={done}
        aria-busy={settingsBusy}
      >
        <SettingsSections
          variant="project"
          {id}
          dir={getTextDirection()}
          label={m.project_detail_settings()}
          sections={navigation}
          active={activeSection}
          {scroller}
          disabled={fieldsDisabled}
        >
          {#if showRetry && issue?.kind !== "checking" && !busy}
            <div data-banner-recovery>
              {@render settingsReadIssue()}
            </div>
          {/if}
          <section
            id={`${id}-details`}
            tabindex="-1"
            class="
              grid shrink-0 gap-4
              sm:gap-6
            "
            aria-labelledby={`${id}-original`}
          >
            <h2 id={`${id}-original`} class="text-lg font-semibold">
              {m.project_create_details()}
            </h2>
            <Field
              label={m.project_create_name()}
              bind:value={
                displayedTitle,
                (value: string) => {
                  edit((draft) => {
                    draft.projectTitle = value;
                  });
                }
              }
              error={errors[titleId]}
              inputProps={{
                id: titleId,
                required: true,
                maxlength: MAX_LENGTH_TITLE,
              }}
            />
            <RichTextEditor
              id={bodyId}
              onready={descriptionReady}
              label={m.project_create_body()}
              value={values.body}
              onValueChange={(value: string) => {
                edit((draft) => {
                  draft.body = value;
                });
              }}
              placeholder={m.project_create_body_placeholder()}
              disabled={fieldsDisabled}
              {...getProjectBodyEditorFeedback({ status: bodyStatus })}
            />
            <LiveProjectBanner
              bind:this={banner}
              {userId}
              {projectSlugId}
              disabled={fieldsDisabled || saveBlockedByRead}
            />
          </section>
          {#if !saveBlockedByRead && linkSettings}
            <section
              id={`${id}-links`}
              tabindex="-1"
              class="grid shrink-0 gap-4"
            >
              <h2 class="text-lg font-semibold">{m.project_address_links()}</h2>
              {@render linkSettings()}
            </section>
          {/if}
          <div
            id={`${id}-organizations`}
            tabindex="-1"
            class="grid shrink-0 gap-6"
            role="group"
            aria-label={m.app_account_organizations()}
          >
            <LiveProjectOwnershipSettings {projectSlugId} />
            <LiveProjectAttributions
              {userId}
              {projectSlugId}
              disabled={fieldsDisabled || saveBlockedByRead}
            />
          </div>
          <LiveProjectDefaults
            {id}
            allowStrong={values.baseline.participationMode ===
              "strong_verification"}
            value={values.defaults}
            dir={getTextDirection()}
            disabled={fieldsDisabled || saveBlockedByRead}
            {emailIssue}
            canConfigureEmailUpdates={!!query.data?.canConfigureEmailUpdates ||
              emailChangeDenied}
            needsContact={emailRequiredForUpdates && !contactInputs.email}
            onchange={(change: Partial<ProjectDefaults>) => {
              edit((draft) => {
                draft.defaults = { ...draft.defaults, ...change };
              });
            }}
          >
            {#snippet survey()}
              {@render projectSurveyField(opening, true)}
            {/snippet}
          </LiveProjectDefaults>
          <section
            id={`${id}-contact`}
            tabindex="-1"
            class="grid shrink-0 gap-4 border-t border-sky-lighter pt-6"
            aria-labelledby={`${id}-contact-heading`}
          >
            <h2 id={`${id}-contact-heading`} class="text-lg font-semibold">
              {m.project_create_contact_heading()}
            </h2>
            <p class="text-ink-light"
              >{m.project_create_contact_description()}</p
            >
            {#if contactRemovalBlocked && !missingContact}
              <p id={`${id}-contact-restriction`} class="text-ink-light">
                {m.project_contact_removal_blocked()}
              </p>
            {/if}
            <div
              class="
                grid gap-4
                sm:grid-cols-2
              "
            >
              {#each contactLabels as [field, label] (field)}
                <Field
                  label={label()}
                  bind:value={
                    () => displayedContactField(field),
                    (value: string) => {
                      edit((draft) => {
                        draft.contact[field] = value;
                      });
                    }
                  }
                  hint={field === "email"
                    ? m.project_create_contact_email_public()
                    : undefined}
                  error={errors[`${id}-${field}`]}
                  inputProps={{
                    id: `${id}-${field}`,
                    "aria-describedby":
                      field === "email" &&
                      contactRemovalBlocked &&
                      !missingContact
                        ? `${id}-contact-restriction`
                        : undefined,
                    autocomplete: "off",
                    type:
                      field === "email"
                        ? "email"
                        : field === "websiteUrl"
                          ? "url"
                          : "text",
                    maxlength:
                      field === "firstName" || field === "lastName"
                        ? MAX_LENGTH_NAME_CREATOR
                        : field === "roleLabel"
                          ? MAX_LENGTH_TITLE
                          : undefined,
                    required: field === "email" && contactEmailRequired,
                  }}
                />
              {/each}
            </div>
          </section>
          {#if !saveBlockedByRead}
            <EmailUpdateSettingsSection
              id={`${id}-email-updates`}
              disabled={fieldsDisabled}
              scope={{ projectSlugId }}
            />
            <div
              id={`${id}-danger-zone`}
              tabindex="-1"
              role="group"
              aria-label={m.account_deletion_danger_zone()}
              class="shrink-0"
            >
              <LiveDeletionSection
                {userId}
                target={{ kind: "project", projectSlugId }}
                disabled={fieldsDisabled ||
                  dirty ||
                  bannerDirty ||
                  settingsBusy}
              />
            </div>
          {/if}
        </SettingsSections>
      </form>
    {:else if showRetry}
      {@render settingsReadIssue()}
    {:else}
      <p class="sr-only" role="status">{m.workspace_page_loading()}</p>
      <div aria-hidden="true" class="grid gap-4">
        <Skeleton class="h-12 w-full" />
        <Skeleton class="h-32 w-full" />
      </div>
    {/if}
    {@render decisions()}
    {#snippet footer(requestCancel)}
      <div class="grid w-full gap-2">
        {#if closeFailed}
          <p role="alert">{m.authoring_action_failed()}</p>
        {/if}
        {@render saveIssue()}
        <div class="flex flex-wrap justify-end gap-3">
          {#if values}
            <Button
              variant="solid"
              size="control"
              type="submit"
              form={formId}
              disabled={settingsBusy}
            >
              {m.authoring_done()}
            </Button>
          {:else}
            <Button
              variant="neutral"
              size="control"
              disabled={busy}
              onclick={requestCancel}
            >
              {m.project_create_cancel()}
            </Button>
          {/if}
        </div>
      </div>
    {/snippet}
  </EditorDialog>
{/if}
