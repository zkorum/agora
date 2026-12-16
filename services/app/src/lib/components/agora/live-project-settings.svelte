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

  import { isUncertainWrite } from "#lib/api/api-request-error.js";
  import {
    clearUnavailableProjectSettings,
    isProjectSettingsConflict,
    isProjectSettingsUnavailable,
    type ProjectManagementSettings,
    projectManagementSettingsOptions,
    projectSettingsMatches,
    refreshProjectManagementAfterSettingsSave,
    saveProjectManagementSettings,
    type SaveProjectManagementSettingsRequest,
  } from "#lib/api/project-management-settings.js";
  import { isTransientReadFailure } from "#lib/api/safe-read-retry.js";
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
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import RichTextEditor from "$ui/shared/rich-text-editor.svelte";
  import Skeleton from "$ui/shared/skeleton.svelte";
  import { showSuccessToast } from "$ui/shared/toast.js";

  import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
  import {
    MAX_LENGTH_NAME_CREATOR,
    MAX_LENGTH_TITLE,
  } from "../../../../../shared/src/shared.js";
  import EditorDecisionDialog from "./editor-decision-dialog.svelte";
  import EditorDialog from "./editor-dialog.svelte";
  import EmailUpdateSettingsSection from "./email-update-settings-section.svelte";
  import LiveDeletionSection from "./live-deletion-section.svelte";
  import LiveProjectAttributions from "./live-project-attributions.svelte";
  import LiveProjectBanner from "./live-project-banner.svelte";
  import LiveProjectDefaults from "./live-project-defaults.svelte";
  import LiveProjectOwnershipSettings from "./live-project-ownership-settings.svelte";
  import LiveProjectSummary from "./live-project-summary.svelte";
  import { managementProjectSlugHref } from "./management-navigation.js";
  import { organizationBackLink } from "./organization-navigation.js";
  import ProjectConflictDialog from "./project-conflict-dialog.svelte";
  import { getProjectManagementSession } from "./project-management-session.js";
  import {
    getProjectBodyEditorFeedback,
    projectBodyError,
    projectParticipationModeLabel,
  } from "./project-presentation.js";
  import {
    contactFields,
    contactLabels,
    createProjectSettingsDraft,
    type ProjectChoices,
    type ProjectConflictReview,
    type ProjectSettingsDraft,
    reviewProjectSettings,
  } from "./project-settings-review.js";
  import {
    projectSettingsHash,
    type ProjectSettingsLink,
    type ProjectSettingsTarget,
  } from "./project-settings-target.js";
  import ProjectSurveyDialog from "./project-survey-dialog.svelte";
  import {
    pinnedQuestion,
    surveyQuestionBookmark,
  } from "./ranking-source-navigation.js";

  let {
    projectSlugId,
    userId,
    focusOpener,
    overviewHeading,
    editField,
  }: {
    projectSlugId: string;
    userId: string;
    focusOpener: () => void;
  } & (
    | {
        overviewHeading: Snippet<[save: Snippet]>;
        editField: ProjectSettingsLink;
      }
    | { overviewHeading?: never; editField?: never }
  ) = $props();
  const session = getProjectManagementSession();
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
  const saveButtonId = `${id}-save`;
  let surveyEditorEpoch = $state(0);
  let open = $state(true);
  let closeFailed = $state(false);
  let busy = $state(false);
  let defaultsBusy = $state(false);
  let defaultsDirty = $state(false);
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
    await tick();
    if (!active()) return;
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
  const dirty = $derived(
    !unavailable && (dirtyContent || dirtyContact || dirtySurvey),
  );

  const fieldsDisabled = $derived(
    busy ||
      defaultsBusy ||
      issue?.kind === "checking" ||
      issue?.kind === "conflict",
  );
  function edit(update: (value: Draft) => void) {
    if (!editor || !values || fieldsDisabled) return;
    editor.draft ??= values;
    editor.issue = undefined;
    update(editor.draft);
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
  const contactEmailRequired = $derived(
    !!query.data?.emailUpdatesEnabled || (dirtyContact && populatedContact),
  );
  const contactResult = $derived(
    projectParticipantContactSchema.safeParse(contactInputs),
  );
  const errors = $derived.by(() => {
    const errors: Record<string, string | undefined> = {};
    if (!editor?.attempted) return errors;
    if (dirtyContent && values) {
      if (!projectTitleSchema.safeParse(values.projectTitle).success)
        errors[titleId] = m.project_form_name_required();
      const originalBodyError = projectBodyError(bodyStatus.failure);
      if (originalBodyError) errors[bodyId] = originalBodyError;
    }
    if (dirtyContact && contactEmailRequired && !contactResult.success) {
      for (const { path } of contactResult.error.issues) {
        if (path[0] === "email")
          errors[`${id}-email`] = m.project_form_email_invalid();
        else if (path[0] === "websiteUrl")
          errors[`${id}-websiteUrl`] = m.project_form_https_url();
      }
    }
    return errors;
  });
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
    busy = false;
    showSuccessToast({
      id: "project-settings-saved",
      message: m.project_workspace_settings_saved(),
    });
    if (!exit && !overviewHeading && !defaultsDirty) {
      open = false;
      await close();
    }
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
  function defaultsUnavailable() {
    clearUnavailableProjectSettings({ cache, userId, projectSlugId });
    if (active()) cache.setQueryData(options.queryKey, null);
  }
  async function acceptDefaults({
    opening,
    confirmed,
    recovered,
  }: {
    opening: ProjectManagementSettings;
    confirmed: ProjectManagementSettings;
    recovered: boolean;
  }) {
    const key = options.queryKey;
    await cache.cancelQueries({ queryKey: key, exact: true });
    if (!active() || unavailable) return;
    if (query.data?.editToken === opening.editToken)
      cache.setQueryData(key, confirmed);
    // Merge our own save into the staged text editor only when its original
    // baseline still matches. On recovery also verify independently editable text.
    if (
      draft?.baseline.editToken === opening.editToken &&
      (!recovered ||
        (opening.projectTitle === confirmed.projectTitle &&
          opening.body === confirmed.body &&
          JSON.stringify(opening.contact) ===
            JSON.stringify(confirmed.contact)))
    ) {
      draft.baseline = {
        ...confirmed,
        survey: draft.baseline.survey,
        surveyRevision: draft.baseline.surveyRevision,
        surveyQuestionSlugIds: draft.baseline.surveyQuestionSlugIds,
      };
    }
    void refreshProjectManagementAfterSettingsSave({
      cache,
      userId,
      projectSlugId,
    });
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
    busy = true;
    try {
      await reconcile(issue);
    } finally {
      busy = false;
    }
    if (issue !== originalIssue && open) await focusIssue();
  }
  async function focusIssue() {
    await tick();
    document.getElementById(issueId)?.focus();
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
    document
      .getElementById(
        dirty ? saveButtonId : overviewHeading ? "project-survey" : titleId,
      )
      ?.focus();
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void save({ exit: false });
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
      fieldsDisabled ||
      saveBlockedByRead
    )
      return false;
    if (!(dirtyContent || dirtyContact || hasSurveyEdit)) {
      if (exit) discard();
      return exit;
    }
    editing.attempted = true;
    editing.issue = undefined;
    const firstError = Object.keys(errors)[0];
    if (firstError) {
      if (surveyEdit) return false;
      await tick();
      document.getElementById(firstError)?.focus();
      return undefined;
    }
    busy = true;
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
      // The mail preference can change independently while Settings is open.
      if (
        current.emailUpdatesEnabled &&
        dirtyContact &&
        !review.draft.contact.email.trim()
      ) {
        editing.draft = review.draft;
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
          impact &&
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
      if (isProjectSettingsUnavailable(error)) {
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
      busy = false;
    }
  }
  function issueMessage() {
    if (issue?.kind === "checking")
      return m.project_settings_save_unconfirmed();
    if (issue?.kind === "changed") return m.project_settings_save_conflict();
    if (issue?.kind === "failed") return m.project_workspace_settings_error();
  }
  function surveyNavigationError() {
    if (Object.keys(errors).length) return m.project_settings_leave_invalid();
    return issueMessage();
  }

  function discard() {
    if (!editor) return;
    editor.draft = undefined;
    editor.attempted = false;
    editor.issue = undefined;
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
    impact: "retirement" | "review";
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
      needsDecision: () => dirty || busy || !!leaving,
      requestClose(resume) {
        if (!resume || busy || leaving) return;
        if (dirty) leaving = { resume };
        else resume();
      },
    });
  }
  async function resolveOverviewLeave(action: "save" | "discard") {
    const request = leaving;
    if (!request || busy) return;
    if (action === "save") {
      const saved = await save({ exit: true });
      if (leaving !== request || !active()) return;
      if (!saved) {
        leaving = undefined;
        if (issue) await focusIssue();
        return;
      }
    } else discard();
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
    if (!overviewHeading || page.url.hash !== "#project-survey") return;
    const frame = requestAnimationFrame(() => {
      heading.scrollIntoView({ block: "start" });
      if (!bookmarkedQuestion) heading.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }
  function focusSettingsField(form: HTMLFormElement) {
    const hash = page.url.hash;
    const selectors = {
      name: `#${CSS.escape(titleId)}`,
      description: `#${CSS.escape(bodyId)}`,
      contact: `#${CSS.escape(`${id}-email`)}`,
      banner: "[data-project-banner]",
      credits: "[data-project-credits]",
      participation: "[data-project-defaults] [role=combobox]",
      survey: "[data-project-survey] button",
    } satisfies Record<ProjectSettingsTarget, string>;
    const target = Object.entries(selectors).find(
      ([key]) => hash === `#project-${key}`,
    );
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      const field = form.querySelector<HTMLElement>(target[1]);
      if (field) revealField(field);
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
  ): ComponentProps<typeof ProjectSurveyDialog>["editor"] {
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
  <Dialog
    headingRole="confirmation"
    dir={getTextDirection()}
    bind:open={
      () => impactReview?.owner === owner,
      (next) => {
        if (!next) impactReview?.resolve(false);
      }
    }
    title={impactReview?.impact === "retirement"
      ? m.project_survey_retirement_confirm_title()
      : m.project_survey_review_confirm_title()}
    description={impactReview?.impact === "retirement"
      ? m.project_survey_retirement_confirm_description()
      : m.project_survey_review_confirm_description()}
    closeLabel={m.workspace_dialog_close()}
  >
    {#snippet footer()}
      <Button
        variant="neutral"
        size="control"
        onclick={() => impactReview?.resolve(false)}
        >{m.project_survey_back()}</Button
      >
      <Button
        variant="solid"
        size="control"
        onclick={() => impactReview?.resolve(true)}
        >{impactReview?.impact === "retirement"
          ? m.project_survey_outer_save()
          : m.project_survey_review_confirm_save()}</Button
      >
    {/snippet}
  </Dialog>
{/snippet}

{#snippet projectImpactConfirmation()}
  {@render impactConfirmation("project")}
{/snippet}

{#snippet surveyImpactConfirmation()}
  {@render impactConfirmation("survey-editor")}
{/snippet}

{#snippet projectSurveyField(opening: Draft, heading: boolean)}
  <section class="grid min-w-0 gap-2" aria-labelledby="project-survey">
    {#if heading}
      <div class="flex items-center gap-1">
        <h3
          id="project-survey"
          tabindex="-1"
          class="font-semibold"
          {@attach focusSurveyHeading}>{m.project_survey_heading()}</h3
        >
        {@render editField?.("survey", m.project_survey_heading())}
      </div>
    {:else}
      <h2 id="project-survey" class="text-lg font-semibold">
        {m.project_survey_heading()}
      </h2>
    {/if}
    {#if overviewHeading && unavailableSurveyPin}
      <p role="status">{m.plural_source_unavailable()}</p>
    {:else}
      {#key `${surveyEditorEpoch}:${overviewHeading ? page.url.search : ""}`}
        <ProjectSurveyDialog
          initialQuestion={overviewHeading ? surveyPin : undefined}
          questionSlugIds={opening.baseline.surveyQuestionSlugIds}
          editor={stagedProjectSurveyEditor(opening)}
          dir={getTextDirection()}
          disabled={fieldsDisabled || saveBlockedByRead}
        />
      {/key}
    {/if}
  </section>
{/snippet}

{#snippet settingsReadIssue()}
  <div class="flex flex-wrap items-center gap-3">
    <p role="status">{m.project_create_workspace_error()}</p>
    <Button
      variant="neutral"
      size="control"
      loading={query.isFetching}
      onclick={() => void query.refetch()}>{m.project_create_retry()}</Button
    >
  </div>
{/snippet}

{#snippet saveIssue()}
  {#if issue?.kind === "conflict" && !unavailable}
    <ProjectConflictDialog review={issue} onclose={resolveConflict} />
  {:else if issue && !unavailable}
    <div class="flex flex-wrap items-center gap-2">
      <p id={issueId} role="status" tabindex="-1">
        {issueMessage()}
      </p>
      {#if issue.kind === "checking"}
        <Button variant="neutral" size="control" loading={busy} onclick={check}>
          {m.project_create_check_again()}
        </Button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet overviewSave()}
  <Button
    id={saveButtonId}
    variant="solid"
    size="control"
    loading={busy && !impactReview && issue?.kind !== "checking"}
    disabled={fieldsDisabled || saveBlockedByRead || !dirty}
    onclick={() => save({ exit: false })}
    >{m.project_survey_outer_save()}</Button
  >
{/snippet}

{#if overviewHeading && editField}
  {@render overviewHeading(overviewSave)}
  {#if values}
    <LiveProjectSummary settings={values.baseline} {userId} {editField} />
  {/if}
  <section
    {@attach registerOverview}
    aria-labelledby={`${id}-participation`}
    class="grid gap-3"
  >
    <h2 id={`${id}-participation`} class="text-title-sm font-semibold">
      {m.project_detail_participation()}
    </h2>
    {#if unavailable}
      <p role="status">{m.project_create_not_found()}</p>
    {:else}
      {#if query.isError && issue?.kind !== "checking" && !busy}
        {@render settingsReadIssue()}
      {/if}
      {#if values}
        <div
          class="
            grid min-w-0 gap-4
            sm:grid-cols-2
          "
        >
          <div>
            <div class="flex items-center gap-1">
              <h3 class="font-semibold">{m.project_create_authentication()}</h3>
              {@render editField(
                "participation",
                m.project_create_authentication(),
              )}
            </div>
            <p class="text-sm"
              >{projectParticipationModeLabel(
                values.baseline.participationMode,
              )}</p
            >
          </div>
          {@render projectSurveyField(values, true)}
        </div>
        {@render saveIssue()}
      {:else if !query.isError}
        <p class="sr-only" role="status">{m.project_create_loading()}</p>
        <Skeleton class="h-14 w-full" />
      {/if}
    {/if}
  </section>
  {#if leaving}
    <EditorDecisionDialog
      mode="save-changes"
      dir={getTextDirection()}
      pending={busy}
      saveDisabled={fieldsDisabled || saveBlockedByRead}
      saveDescription={m.project_settings_leave_description()}
      saveConfirmation={projectImpactConfirmation}
      oncancel={() => (leaving = undefined)}
      onresolve={resolveOverviewLeave}
    />
  {:else}
    {@render projectImpactConfirmation()}
  {/if}
{:else}
  <EditorDialog
    bind:open
    dirty={dirty || defaultsDirty}
    busy={busy || defaultsBusy}
    onLocalClose={close}
    onNavigationDiscard={discard}
    saveConfirmation={projectImpactConfirmation}
    saveOnExit={{
      save: () => save({ exit: true }),
      disabled: fieldsDisabled || saveBlockedByRead || defaultsDirty,
      description: m.project_settings_leave_description(),
      includeCancel: true,
      getErrorMessage: issueMessage,
    }}
    title={m.project_detail_settings()}
    description={m.project_settings_editor_description()}
    closeLabel={m.project_workspace_settings_closed()}
    dir={getTextDirection()}
    variant="settings"
    contentProps={{
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        focusOpener();
      },
      escapeKeydownBehavior: busy || defaultsBusy ? "ignore" : "close",
      interactOutsideBehavior: busy || defaultsBusy ? "ignore" : "close",
    }}
  >
    {#if unavailable}
      <p role="status">{m.project_create_not_found()}</p>
    {:else if values}
      <form
        {@attach focusSettingsField}
        id={formId}
        novalidate
        autocomplete="off"
        class="
          h-full overflow-y-auto overscroll-contain [--field-radius:0.75rem]
        "
        onsubmit={submit}
        aria-busy={busy}
      >
        <div
          class="
            mx-auto grid max-w-3xl min-w-0 gap-6 pb-3
            sm:px-2
          "
        >
          {#if query.isError && issue?.kind !== "checking" && !busy}
            {@render settingsReadIssue()}
          {/if}
          <fieldset disabled={fieldsDisabled} class="grid min-w-0 gap-6">
            <section class="grid gap-4" aria-labelledby={`${id}-original`}>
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
            </section>
            {#if session.userId}
              {#key session.userId}
                <LiveProjectOwnershipSettings {projectSlugId} />
              {/key}
            {/if}
            {#if query.data}
              <LiveProjectDefaults
                saved={query.data}
                {userId}
                dir={getTextDirection()}
                disabled={busy ||
                  saveBlockedByRead ||
                  issue?.kind === "checking"}
                bind:busy={defaultsBusy}
                bind:dirty={defaultsDirty}
                {readFresh}
                onUnavailable={defaultsUnavailable}
                onConfirmed={acceptDefaults}
              />
              {#key `${userId}:${projectSlugId}`}
                <LiveProjectBanner
                  {userId}
                  {projectSlugId}
                  disabled={busy ||
                    defaultsBusy ||
                    saveBlockedByRead ||
                    issue?.kind === "checking"}
                />
              {/key}
            {/if}
            <section
              class="grid gap-4 border-t border-sky-lighter pt-6"
              aria-labelledby={`${id}-contact`}
            >
              <h2 id={`${id}-contact`} class="text-lg font-semibold">
                {m.project_create_contact_heading()}
              </h2>
              <p class="text-ink-light"
                >{m.project_create_contact_description()}</p
              >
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
            <div data-project-survey class="border-t border-sky-lighter pt-6">
              {@render projectSurveyField(values, false)}
            </div>
          </fieldset>
          {#key `${userId}:${projectSlugId}`}
            <LiveProjectAttributions
              {userId}
              {projectSlugId}
              disabled={fieldsDisabled || saveBlockedByRead}
            />
          {/key}
          {#if !saveBlockedByRead}
            <EmailUpdateSettingsSection
              id="email-updates"
              disabled={fieldsDisabled}
              scope={{ projectSlugId }}
            />
            <LiveDeletionSection
              {userId}
              target={{ kind: "project", projectSlugId }}
              disabled={fieldsDisabled || dirty}
            />
          {/if}
        </div>
      </form>
    {:else if query.isError}
      {@render settingsReadIssue()}
    {:else}
      <p class="sr-only" role="status">{m.project_create_loading()}</p>
      <div aria-hidden="true" class="grid gap-4">
        <Skeleton class="h-12 w-full" />
        <Skeleton class="h-32 w-full" />
      </div>
    {/if}
    {#snippet footer(requestCancel)}
      <div class="grid w-full gap-2">
        {#if closeFailed}
          <p role="alert">{m.authoring_action_failed()}</p>
        {/if}
        {@render saveIssue()}
        <div class="flex flex-wrap justify-end gap-3">
          <Button
            variant="neutral"
            size="control"
            disabled={busy}
            onclick={requestCancel}
          >
            {m.project_create_cancel()}
          </Button>
          {#if values}
            <Button
              id={saveButtonId}
              variant="solid"
              size="control"
              type="submit"
              form={formId}
              loading={busy && issue?.kind !== "checking"}
              disabled={fieldsDisabled || saveBlockedByRead || !dirty}
            >
              {busy && issue?.kind !== "checking"
                ? m.project_workspace_settings_saving()
                : m.project_workspace_settings_save()}
            </Button>
          {/if}
        </div>
      </div>
    {/snippet}
  </EditorDialog>
{/if}
