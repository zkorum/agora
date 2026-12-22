<script lang="ts">
  import { onMount, type Snippet, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import * as m from "#lib/paraglide/messages.js";
  import { projectSurveyEditImpact } from "$logic/agora/project-survey.js";
  import { createProjectSurveyExample } from "$logic/agora/project-survey-examples.js";
  import { formatExactAmount } from "$logic/shared/format-amount.js";
  import Button from "$ui/shared/button.svelte";
  import CheckboxField from "$ui/shared/checkbox-field.svelte";
  import Dialog from "$ui/shared/dialog.svelte";
  import Field from "$ui/shared/field.svelte";
  import FieldLabel from "$ui/shared/field-label.svelte";
  import Icon from "$ui/shared/icon.svelte";
  import NumberField from "$ui/shared/number-field.svelte";
  import RequiredFieldsNote from "$ui/shared/required-fields-note.svelte";
  import Select from "$ui/shared/select.svelte";

  import {
    finalizeSurveyEdit,
    type ProjectSurvey,
    type ProjectSurveyQuestion,
    projectSurveyQuestionErrors,
    projectSurveySchema,
  } from "../../../../../shared/src/projectSurvey.js";
  import {
    isPostgresText,
    MAX_LENGTH_SURVEY_OPTION,
    MAX_LENGTH_SURVEY_QUESTION,
  } from "../../../../../shared/src/shared.js";
  import type { SurveyImpact } from "../../../../../shared/src/surveyChoice.js";
  import type { SurveyGeography } from "../../../../../shared/src/surveyGeography.js";
  import type { ChoiceDisplays } from "./activity-survey-config.js";
  import EditorDialog from "./editor-dialog.svelte";
  import ProjectSurveyNavigation from "./project-survey-navigation.svelte";
  import ProjectSurveyPreview from "./project-survey-preview.svelte";
  import ProjectSurveyPrivacyField from "./project-survey-privacy-field.svelte";
  import ProjectSurveyProgress from "./project-survey-progress.svelte";
  import { pinnedQuestion } from "./ranking-source-navigation.js";
  import SurveyGeographyEditor from "./survey-geography-editor.svelte";
  import SurveyImpactDialog from "./survey-impact-dialog.svelte";
  import SurveyMeaningChangeField from "./survey-meaning-change-field.svelte";

  type SurveyValue = ProjectSurvey | undefined;
  type DraftField =
    ProjectSurveyQuestion | ProjectSurveyQuestion["options"][number];
  type Editor = { action: "edit" } & (
    | {
        scope: "project";
        survey: SurveyValue;
        save: (change: {
          survey: SurveyValue;
          expectedSurvey: SurveyValue;
        }) => Promise<boolean>;
      }
    | {
        scope: "activity";
        survey: SurveyValue;
        confirmedSurvey: SurveyValue;
        apply: (value: SurveyValue, displays: ChoiceDisplays) => void;
      }
    | {
        scope: "project";
        survey: SurveyValue;
        confirmedSurvey: SurveyValue;
        apply: (value: SurveyValue) => void;
        saveOnNavigation: (value: SurveyValue) => Promise<boolean | undefined>;
        discardOnNavigation: () => void;
        saveConfirmation: Snippet;
        saveDescription: string;
        navigationError: () => string | undefined;
      }
  );
  type SurveyControl =
    | Editor
    | { action: "link"; scope: "project"; survey: SurveyValue; href: string }
    | { action: "view"; scope: "activity" | "project"; survey: SurveyValue };
  let {
    editor,
    dir,
    disabled,
    initialQuestion,
    questionSlugIds,
    displays,
    activitySaveLabel,
    lockMessage,
    readFeedback,
  }: {
    editor: SurveyControl;
    activitySaveLabel?: string;
    lockMessage?: string;
    readFeedback?: Snippet;
    dir: "rtl" | "ltr";
    disabled: boolean;
    initialQuestion?: { questionId: string; version: number };
    questionSlugIds?: Readonly<Record<string, string>>;
    displays?: ChoiceDisplays;
  } = $props();
  const { scope, survey } = $derived(editor);
  const readOnly = $derived(editor.action !== "edit");
  const saveDisabled = $derived(disabled || readOnly);
  const questionCount = $derived(survey?.questions.length ?? 0);
  const stagesProjectSurvey = $derived(
    editor.action === "edit" && editor.scope === "project" && "apply" in editor,
  );
  const focusQuestion = $derived(
    pinnedQuestion({ survey, pin: initialQuestion, questionSlugIds }),
  );

  type LimitInputEvent = Event & { currentTarget: HTMLInputElement };
  type View =
    | { kind: "edit" | "remove" }
    | {
        kind: "preview";
        survey: ProjectSurvey;
        page: number;
        fromEditor: boolean;
      };
  const id = $props.id();
  let opener: HTMLButtonElement | undefined;
  let previewForm = $state.raw<{ canAdvance(): boolean }>();
  let view = $state.raw<View>();
  let review = $state.raw<{
    impact: SurveyImpact;
    saveProject: () => Promise<boolean>;
  }>();
  const confirmation = $derived(view?.kind === "remove");
  let baseline = $state.raw<{
    editor: Editor;
    confirmedSurvey: SurveyValue;
    openingQuestions: string;
  }>();
  const stagedProjectEditor = $derived(
    baseline?.editor.scope === "project" && "apply" in baseline.editor
      ? baseline.editor
      : undefined,
  );
  let questions = $state<ProjectSurveyQuestion[]>([]);
  let choices = $state<ChoiceDisplays>({});
  let saveFailed = $state(false);
  let pending = $state(false);
  // Only controls present at the last attempt should show live validation.
  // Removed questions and options need not stay in the editor's bookkeeping.
  let attemptedFields = $state.raw<WeakSet<DraftField>>();
  const parsedDraft = $derived(projectSurveySchema.safeParse({ questions }));
  const questionErrors = $derived(
    parsedDraft.success
      ? undefined
      : projectSurveyQuestionErrors(parsedDraft.error),
  );

  function surveyTextError({
    field,
    issue,
  }: {
    field: "prompt" | "label";
    issue: string | undefined;
  }) {
    if (!issue) return undefined;
    if (issue === "invalid_text") return m.survey_text_invalid();
    if (issue === "too_big")
      return m.survey_text_too_long({
        limit: formatExactAmount(
          field === "prompt"
            ? MAX_LENGTH_SURVEY_QUESTION
            : MAX_LENGTH_SURVEY_OPTION,
        ),
      });
    if (field === "label" && issue === "custom")
      return m.survey_option_duplicate();
    return field === "prompt"
      ? m.survey_question_text_required()
      : m.survey_option_text_required();
  }

  // valueAsNumber is NaN for unfinished input. Zod rejects that draft value;
  // never write it back to the control, which owns the user's partial text.
  function displayLimit(value: number | undefined) {
    return Number.isNaN(value) ? undefined : value;
  }

  function readMaximum(input: HTMLInputElement) {
    return input.value === "" && !input.validity.badInput
      ? undefined
      : input.valueAsNumber;
  }
  const confirmedQuestions = $derived(
    new Map(
      baseline?.confirmedSurvey?.questions.map((question) => [
        question.id,
        {
          question,
          optionsById: new Map(
            question.options.map((option) => [option.id, option]),
          ),
        },
      ]),
    ),
  );
  const formats = $derived([
    { value: "single", label: m.project_survey_single() },
    { value: "multiple", label: m.project_survey_multiple() },
    { value: "geography", label: m.survey_geography() },
  ] as const);
  type Format = (typeof formats)[number]["value"];
  const examples = $derived([
    { kind: "age", label: m.project_survey_age() },
    { kind: "sexAtBirth", label: m.project_survey_sex_at_birth() },
    { kind: "gender", label: m.project_survey_gender() },
  ] as const);

  function newOption() {
    return { id: crypto.randomUUID(), label: "" };
  }

  const alternateFormats = new WeakMap<
    ProjectSurveyQuestion,
    {
      format: ProjectSurveyQuestion;
      display: ChoiceDisplays[string] | undefined;
    }
  >();

  function changeFormat({
    question,
    value,
  }: {
    question: ProjectSurveyQuestion;
    value: Format | undefined;
  }) {
    if (!value || readOnly || pending) return;
    if (!!question.geography !== (value === "geography")) {
      const previous = alternateFormats.get(question);
      alternateFormats.set(question, {
        format: { ...question },
        display: choices[question.id],
      });
      delete question.maxSelections;
      question.minSelections = 1;
      if (value === "geography") {
        question.multiple = false;
        question.geography = previous?.format.geography ?? {
          edition: "",
          coverage: [],
          level: "country",
          outside: false,
        };
        question.options = previous?.format.options ?? [];
        if (displays) choices[question.id] = "dropdown";
        return;
      }
      delete question.geography;
      question.options = previous?.format.options ?? [newOption(), newOption()];
      if (previous?.display) choices[question.id] = previous.display;
      else {
        const { [question.id]: _, ...remaining } = choices;
        choices = remaining;
      }
      if (previous?.format.multiple && value === "multiple") {
        question.multiple = true;
        question.minSelections = previous.format.minSelections;
        question.maxSelections = previous.format.maxSelections;
        return;
      }
    }
    if (question.multiple === (value === "multiple")) return;
    question.multiple = value === "multiple";
    question.minSelections = 1;
    delete question.maxSelections;
  }

  function newQuestion(): ProjectSurveyQuestion {
    return {
      id: crypto.randomUUID(),
      prompt: "",
      multiple: true,
      minSelections: 1,
      required: false,
      isPublicAggregateSuppressionEnabled: true,
      options: [newOption(), newOption()],
    };
  }

  function startPreview(event?: MouseEvent) {
    if (disabled || pending || view || !survey?.questions.length) return;
    if (event?.currentTarget instanceof HTMLButtonElement)
      opener = event.currentTarget;
    view = { kind: "preview", survey, page: 0, fromEditor: false };
  }

  onMount(() => {
    const question = focusQuestion;
    if (!question || disabled || !survey) return;
    if (editor.action === "view")
      view = {
        kind: "preview",
        survey,
        page: survey.questions.indexOf(question),
        fromEditor: false,
      };
    else if (editor.action === "edit") startEdit();
  });
  function startEdit(event?: MouseEvent) {
    if (disabled || pending || view || editor.action !== "edit") return;
    if (event?.currentTarget instanceof HTMLButtonElement)
      opener = event.currentTarget;
    // The working copy may already include staged activity edits. Compare it
    // to what was confirmed when editing began, including on save retries.
    questions = survey ? $state.snapshot(survey.questions) : [newQuestion()];
    choices = { ...displays };
    baseline = {
      editor,
      confirmedSurvey: $state.snapshot(
        "confirmedSurvey" in editor ? editor.confirmedSurvey : editor.survey,
      ),
      openingQuestions: JSON.stringify({ questions, choices }),
    };
    view = { kind: "edit" };
    saveFailed = false;
  }

  function close() {
    cancelPaste();
    review = undefined;
    view = undefined;
    baseline = undefined;
    questions = [];
    attemptedFields = undefined;
    saveFailed = false;
  }

  async function focusField(fieldId: string) {
    const current = view;
    await tick();
    if (view !== current) return;
    const field = document.getElementById(`${id}-${fieldId}`);
    if (current?.kind === "preview")
      field?.closest("[data-dialog-scroll-body]")?.scrollTo({ top: 0 });
    field?.focus({ preventScroll: current?.kind === "preview" });
  }

  function addQuestion() {
    const question = newQuestion();
    questions.push(question);
    void focusField(question.id);
  }

  function addOption(question: ProjectSurveyQuestion) {
    const option = newOption();
    question.options.push(option);
    void focusField(`${question.id}-${option.id}`);
  }

  function canFillOption({
    question,
    option,
  }: {
    question: ProjectSurveyQuestion;
    option: ProjectSurveyQuestion["options"][number];
  }) {
    return (
      !option.label.trim() &&
      !option.allowsText &&
      !confirmedQuestions.get(question.id)?.optionsById.has(option.id)
    );
  }

  function addOther(question: ProjectSurveyQuestion) {
    const label = m.survey_other();
    const existing = question.options.find(
      (option) => option.label.trim().toLowerCase() === label.toLowerCase(),
    );
    const last = question.options.at(-1);
    const empty =
      last && canFillOption({ question, option: last }) ? last : undefined;
    const option: ProjectSurveyQuestion["options"][number] =
      existing ?? empty ?? newOption();
    if (!existing) option.label = label;
    option.allowsText = true;
    if (!existing && !empty) question.options.push(option);
    void focusField(`${question.id}-${option.id}`);
  }

  let pasteTarget = $state.raw<ProjectSurveyQuestion>();
  let pasteText = $state("");
  const pastedLabels = $derived(
    pasteText
      .split(/\r\n?|\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const pasteError = $derived.by(() => {
    if (!pasteTarget) return;
    const seen = new SvelteSet(
      pasteTarget.options.map(({ label }) => label.trim().toLowerCase()),
    );
    for (const label of pastedLabels) {
      if (label.length > MAX_LENGTH_SURVEY_OPTION)
        return surveyTextError({ field: "label", issue: "too_big" });
      if (!isPostgresText(label)) return m.survey_text_invalid();
      const key = label.toLowerCase();
      if (seen.has(key)) return m.survey_option_duplicate();
      seen.add(key);
    }
  });

  function cancelPaste() {
    pasteTarget = undefined;
    pasteText = "";
  }

  function addPastedOptions() {
    const question = pasteTarget;
    if (!question || pending || readOnly || pasteError || !pastedLabels.length)
      return;
    const empty = question.options.filter((option) =>
      canFillOption({ question, option }),
    );
    for (const [index, label] of pastedLabels.entries()) {
      const option = empty.at(index);
      if (option) option.label = label;
      else question.options.push({ ...newOption(), label });
    }
    cancelPaste();
  }

  function move({
    items,
    index,
    offset,
    fieldId,
  }: {
    items: DraftField[];
    index: number;
    offset: number;
    fieldId: string;
  }) {
    const [item] = items.splice(index, 1);
    items.splice(index + offset, 0, item);
    void focusField(fieldId);
  }

  function addExample(kind: Parameters<typeof createProjectSurveyExample>[0]) {
    const question = createProjectSurveyExample(kind);
    const starter = questions.at(0);
    // Replace only the untouched initial placeholder, not partially configured questions.
    if (
      !baseline?.editor.survey &&
      questions.length === 1 &&
      starter?.prompt === "" &&
      starter.multiple &&
      !starter.required &&
      starter.minSelections === 1 &&
      starter.maxSelections === undefined &&
      starter.isPublicAggregateSuppressionEnabled &&
      starter.options.length === 2 &&
      starter.options.every(
        (option) => option.label === "" && !option.allowsText,
      )
    ) {
      questions = [question];
    } else questions.push(question);
    void focusField(question.id);
  }

  function removeItem({
    items,
    index,
    questionId,
  }: {
    items: { id: string }[];
    index: number;
    questionId?: string;
  }) {
    items.splice(index, 1);
    const next = items.at(index) ?? items.at(-1);
    if (next)
      void focusField(questionId ? `${questionId}-${next.id}` : next.id);
  }

  async function focusInvalidField() {
    const current = view;
    attemptedFields = new WeakSet(
      questions.flatMap((question) => [question, ...question.options]),
    );
    await tick();
    if (view !== current || current?.kind !== "edit") return;
    const form = document.getElementById(`${id}-form`);
    form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  function preview() {
    if (!parsedDraft.success) {
      void focusInvalidField();
      return;
    }
    view = {
      kind: "preview",
      survey: parsedDraft.data,
      page: 0,
      fromEditor: true,
    };
    saveFailed = false;
    void focusField("page-0");
  }

  function goToPage(index: number) {
    if (view?.kind !== "preview") return;
    view = { ...view, page: index };
    void focusField(`page-${index}`);
  }

  function back() {
    const previous = view?.kind;
    view = { kind: "edit" };
    saveFailed = false;
    void focusField(previous === "preview" ? "open-preview" : "open-remove");
  }

  const canGoBack = $derived(
    view?.kind === "remove" || (view?.kind === "preview" && view.fromEditor),
  );
  const surveyTitle = $derived(
    scope === "activity"
      ? m.activity_survey_title()
      : m.project_survey_heading(),
  );

  function advancePreview() {
    if (view?.kind !== "preview") return;
    if (view.page + 1 < view.survey.questions.length) goToPage(view.page + 1);
    else if (!view.fromEditor) close();
    else back();
  }

  const projectImpact = $derived.by(() => {
    if (
      view?.kind !== "edit" ||
      baseline?.editor.scope !== "project" ||
      "apply" in baseline.editor ||
      !parsedDraft.success
    )
      return;
    try {
      const impact = projectSurveyEditImpact({
        previous: baseline.confirmedSurvey,
        next: finalizeSurveyEdit({
          confirmedSurvey: baseline.confirmedSurvey,
          survey: parsedDraft.data,
        }),
      });
      if (
        impact.required.length ||
        impact.removed.length ||
        (baseline.confirmedSurvey && impact.optional.length)
      )
        return impact;
    } catch {
      return "invalid";
    }
  });
  async function save(source: "edit" | "remove" | "review") {
    if (
      saveDisabled ||
      pending ||
      !baseline ||
      !view ||
      (review ? source !== "review" : view.kind !== source)
    )
      return false;
    saveFailed = false;
    let survey: SurveyValue;
    if (source === "edit") {
      if (!parsedDraft.success) {
        await focusInvalidField();
        return false;
      }
      survey = parsedDraft.data;
    }
    pending = true;
    try {
      let saveProject: () => Promise<boolean>;
      if (review) {
        saveProject = review.saveProject;
      } else {
        const { editor: target, confirmedSurvey: expectedSurvey } = baseline;
        if (target.scope === "activity") {
          // A ranking selected before the outer settings save must pin the
          // version that save will confirm, not the pre-edit question version.
          target.apply(
            survey &&
              finalizeSurveyEdit({ confirmedSurvey: expectedSurvey, survey }),
            $state.snapshot(choices),
          );
          return true;
        }
        if ("apply" in target) {
          target.apply(survey);
          return true;
        }
        saveProject = () => target.save({ survey, expectedSurvey });
        if (projectImpact === "invalid") {
          saveFailed = true;
          return false;
        }
        if (projectImpact) {
          review = { impact: projectImpact, saveProject };
          return false;
        }
      }
      if (await saveProject()) return true;
      saveFailed = true;
    } catch {
      saveFailed = true;
    } finally {
      pending = false;
    }
    return false;
  }
  async function submit(source: "edit" | "remove" | "review") {
    if (await save(source)) close();
    else if (saveFailed && !review) void focusField("error");
  }
  async function saveOnExit(exitingThroughNavigation: boolean) {
    if (saveDisabled) return false;
    if (!stagedProjectEditor) return save("edit");
    // Closing just the survey editor never writes. Only the outer leave
    // decision can commit the full project draft.
    if (!exitingThroughNavigation) return undefined;
    if (view?.kind === "remove")
      return stagedProjectEditor.saveOnNavigation(undefined);
    if (parsedDraft.success)
      return stagedProjectEditor.saveOnNavigation(parsedDraft.data);
    return false;
  }
</script>

{#snippet orderControls(
  name: string,
  index: number,
  length: number,
  change: (offset: number) => void,
)}
  <div class="flex items-center justify-end gap-1">
    <Button
      variant="quiet"
      size="icon"
      aria-label={m.authoring_move_statement_up({ name })}
      disabled={index === 0 || pending}
      onclick={() => {
        change(-1);
      }}
    >
      <span class="icon-[lucide--arrow-up] size-4" aria-hidden="true"></span>
    </Button>
    <Button
      variant="quiet"
      size="icon"
      aria-label={m.authoring_move_statement_down({ name })}
      disabled={index === length - 1 || pending}
      onclick={() => {
        change(1);
      }}
    >
      <span class="icon-[lucide--arrow-down] size-4" aria-hidden="true"></span>
    </Button>
  </div>
{/snippet}

{#snippet fieldError(errorId: string, message: string)}
  <p id={errorId} class="text-sm text-red-darkest">{message}</p>
{/snippet}

{#if editor.action === "view" && !survey}
  <p class="text-ink-light">{m.survey_empty()}</p>
{:else if editor.action === "view"}
  <Button
    id={`${id}-trigger`}
    variant="neutral"
    size="control"
    class="justify-self-start"
    aria-haspopup="dialog"
    {disabled}
    onclick={startPreview}
  >
    <Icon name="eye" size={18} />{m.survey_view()}
  </Button>
{:else}
  <div
    class="
      flex min-w-0 items-center gap-1 rounded-lg border border-sky-lighter
      bg-sky-white
    "
  >
    <Button
      id={`${id}-trigger`}
      variant="neutral"
      size="control"
      class="min-h-[54px] min-w-0 flex-1 justify-start border-0 text-start"
      {disabled}
      {...editor.action === "link"
        ? { href: editor.href }
        : {
            "aria-haspopup": "dialog",
            onclick: startEdit,
          }}
    >
      <Icon name="list" size={18} />
      <span class="min-w-0 flex-1 wrap-anywhere whitespace-normal">
        {#if questionCount}
          {questionCount === 1
            ? m.project_survey_one_question({ count: formatExactAmount(1) })
            : m.project_survey_many_questions({
                count: formatExactAmount(questionCount),
              })}
          · {editor.action === "link"
            ? m.survey_view()
            : m.survey_edit_questions()}
        {:else if editor.action === "link"}
          {m.survey_empty()}
        {:else}
          {m.survey_add()}
        {/if}
      </span>
      {#if !questionCount && editor.action === "edit"}
        <Icon name="plus" size={16} />
      {/if}
    </Button>
    {#if questionCount}
      <Button
        variant="quiet"
        size="icon"
        class="me-2"
        aria-haspopup="dialog"
        aria-label={m.authoring_preview()}
        title={m.authoring_preview()}
        {disabled}
        onclick={startPreview}><Icon name="eye" size={18} /></Button
      >
    {/if}
  </div>
{/if}

<EditorDialog
  internal
  reopen={baseline ? startEdit : startPreview}
  variant={view?.kind === "preview" ? "survey-question" : undefined}
  headingRole={confirmation
    ? "confirmation"
    : view?.kind === "preview" && view.page > 0
      ? "hidden"
      : undefined}
  dirty={!!baseline &&
    (JSON.stringify({ questions, choices }) !== baseline.openingQuestions ||
      (!!stagedProjectEditor && view?.kind === "remove"))}
  busy={pending}
  saveConfirmation={stagedProjectEditor?.saveConfirmation}
  onNavigationDiscard={stagedProjectEditor?.discardOnNavigation}
  saveOnExit={stagedProjectEditor
    ? {
        save: saveOnExit,
        validate: () => view?.kind === "remove" || parsedDraft.success,
        focusInvalid: () => {
          if (view?.kind === "preview") back();
          void focusInvalidField();
        },
        disabled: saveDisabled,
        description: stagedProjectEditor.saveDescription,
        getErrorMessage: stagedProjectEditor.navigationError,
        navigationOnly: true,
      }
    : view?.kind === "edit" &&
        baseline &&
        (baseline.editor.scope === "activity" || baseline.editor.survey) &&
        !projectImpact
      ? {
          save: saveOnExit,
          validate: () => parsedDraft.success,
          focusInvalid: focusInvalidField,
          disabled: saveDisabled,
        }
      : undefined}
  backAction={canGoBack
    ? {
        label: surveyTitle,
        dismiss: back,
        reopen: view?.kind === "preview" ? preview : undefined,
      }
    : undefined}
  {dir}
  title={view?.kind === "preview"
    ? m.authoring_preview()
    : view?.kind === "remove"
      ? m.survey_remove()
      : surveyTitle}
  description={view?.kind === "preview"
    ? view.page === 0
      ? m.project_survey_preview_help()
      : undefined
    : view?.kind === "edit"
      ? scope === "activity"
        ? displays
          ? m.activity_survey_stage_help({
              done: m.authoring_done(),
              save: activitySaveLabel ?? m.activity_survey_save(),
            })
          : m.activity_survey_edit_help()
        : stagesProjectSurvey
          ? m.project_survey_stage_help()
          : m.activity_survey_project_help()
      : undefined}
  closeLabel={m.workspace_dialog_close()}
  footerInset="action"
  wide={!confirmation}
  bind:open={
    () => view !== undefined,
    (value: boolean) => {
      if (!value) close();
    }
  }
  contentProps={{
    onOpenAutoFocus: (event: Event) => {
      if (
        focusQuestion &&
        (view?.kind === "edit" || view?.kind === "preview")
      ) {
        const prompt = document.getElementById(
          view.kind === "preview"
            ? `${id}-page-${view.page}`
            : `${id}-${focusQuestion.id}`,
        );
        if (prompt) {
          event.preventDefault();
          prompt.focus();
        }
      }
    },
    class:
      view?.kind === "preview"
        ? undefined
        : confirmation
          ? "bg-sky-white"
          : "h-[min(880px,calc(var(--viewport-height)-32px))] rounded-xl bg-sky-white md:px-8 [&>header]:border-b [&>header]:border-sky-lighter [&>header]:pb-4 [&_[data-dialog-scroll-body]]:flex-1",
    onCloseAutoFocus: (event: Event) => {
      if (view) {
        event.preventDefault();
        return;
      }
      const target =
        opener?.isConnected && !opener.disabled
          ? opener
          : document.getElementById(`${id}-trigger`);
      if (
        (target instanceof HTMLButtonElement && !target.disabled) ||
        (target instanceof HTMLAnchorElement && target.hasAttribute("href"))
      ) {
        event.preventDefault();
        // A bookmark opens without a click and its trigger may be off screen.
        target.focus({ preventScroll: target === opener });
      }
    },
  }}
>
  {#if baseline}
    {#if lockMessage}<p role="status">{lockMessage}</p>{/if}
    {@render readFeedback?.()}
  {/if}
  <!-- Keep native number inputs mounted behind removal confirmation: browsers
       do not expose partial text such as "-" for reconstruction on Back. -->
  {#if view && baseline}
    <form
      id={`${id}-form`}
      hidden={view.kind !== "edit"}
      class={["min-w-0 grid-cols-1 gap-4", view.kind === "edit" && "grid"]}
      novalidate
      aria-busy={pending}
      aria-describedby={`${id}-requirements`}
      onsubmit={(event) => {
        event.preventDefault();
        void submit("edit");
      }}
    >
      <div class="grid gap-1">
        <p class="text-sm text-ink-base" id={`${id}-requirements`}>
          {m.survey_authoring_requirements()}
        </p>
        <RequiredFieldsNote />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium">{m.project_survey_suggestions()}</span>
        {#each examples as example (example.kind)}
          <Button
            variant="neutral"
            size="sm"
            class="rounded-full border-0 bg-sky-lightest"
            disabled={pending || readOnly}
            onclick={() => {
              addExample(example.kind);
            }}
          >
            {example.label}<Icon name="plus" size={14} />
          </Button>
        {/each}
      </div>
      {#each questions as question, qi (question.id)}
        {@const original = confirmedQuestions.get(question.id)}
        {@const confirmed = original?.question}
        {@const fieldId = `${id}-${question.id}`}
        {@const errors = attemptedFields?.has(question)
          ? questionErrors?.[qi]?.properties
          : undefined}
        {@const promptError = surveyTextError({
          field: "prompt",
          issue: errors?.prompt?.errors[0],
        })}
        {@const invalidMin = !!errors?.minSelections}
        {@const invalidMax = !!errors?.maxSelections}
        {@const name = m.project_survey_question({
          number: formatExactAmount(qi + 1),
        })}
        <fieldset
          aria-label={name}
          disabled={pending || readOnly}
          class="
            grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-sky-lighter
            bg-sky-lightest p-4
            md:gap-4 md:p-6
          "
        >
          {#if scope === "activity" && questions.length > 1}
            {@render orderControls(name, qi, questions.length, (offset) => {
              move({
                items: questions,
                index: qi,
                offset,
                fieldId: question.id,
              });
            })}
          {/if}
          <div class="relative">
            <Field
              label={name}
              error={promptError}
              bind:value={
                () => question.prompt,
                (prompt: string) => {
                  question.prompt = prompt;
                  if (prompt.trim() === confirmed?.prompt.trim())
                    delete question.textChangeIsSemantic;
                }
              }
              inputProps={{
                id: fieldId,
                maxlength: MAX_LENGTH_SURVEY_QUESTION,
                required: true,
              }}
            />
            {#if questions.length > 1}
              <Button
                variant="quiet"
                size="icon"
                class="absolute inset-e-0 -top-2"
                aria-label={m.project_survey_remove_question({
                  number: formatExactAmount(qi + 1),
                })}
                onclick={() => {
                  removeItem({ items: questions, index: qi });
                }}
                ><span class="icon-[lucide--trash-2] size-4" aria-hidden="true"
                ></span></Button
              >
            {/if}
          </div>
          {#if confirmed && question.prompt.trim() !== confirmed.prompt.trim()}
            <SurveyMeaningChangeField
              label={m.survey_invalidate_question()}
              hint={m.survey_invalidate_question_hint()}
              disabled={pending}
              bind:textChangeIsSemantic={question.textChangeIsSemantic}
            />
          {/if}
          <div class="flex flex-wrap items-end gap-x-4 gap-y-1">
            <div class="w-60 max-w-full min-w-0">
              <Select
                type="single"
                variant="field"
                {dir}
                disabled={pending || readOnly}
                items={formats}
                label={m.gathering_format_preset()}
                placeholder={m.gathering_format_preset()}
                value={question.geography
                  ? "geography"
                  : question.multiple
                    ? "multiple"
                    : "single"}
                onValueChange={(value: Format | undefined) => {
                  changeFormat({ question, value });
                }}
              />
            </div>
            {#if displays && !question.geography}
              <Select
                type="single"
                variant="field"
                {dir}
                disabled={pending || readOnly}
                label={m.activity_survey_display()}
                placeholder={m.activity_survey_auto()}
                items={[
                  { value: "auto", label: m.activity_survey_auto() },
                  { value: "list", label: m.collection_list() },
                  { value: "dropdown", label: m.activity_survey_dropdown() },
                ]}
                value={choices[question.id] ?? "auto"}
                onValueChange={(value: string | undefined) => {
                  if (
                    value === "list" ||
                    value === "dropdown" ||
                    value === "auto"
                  )
                    choices[question.id] = value;
                }}
              />
            {/if}
            <CheckboxField
              label={m.survey_participant_answer_required()}
              disabled={pending}
              bind:checked={question.required}
            />
          </div>
          {#if question.multiple && !question.geography}
            <fieldset
              class="
                w-full max-w-xs min-w-0 rounded-lg border border-sky-lighter
                px-3 pb-3
              "
            >
              <legend class="px-1 text-sm font-medium text-ink-dark">
                {m.project_survey_selection_limits()}
              </legend>
              <div
                class="
                  grid grid-cols-2 items-end gap-3 pt-2 text-sm wrap-anywhere
                  text-ink-base
                  [&_input]:px-2.5
                "
              >
                <NumberField
                  label={m.project_survey_limit_min()}
                  class="
                    min-h-11 w-full min-w-0 text-base
                    aria-invalid:border-red-darkest
                  "
                  required
                  min={1}
                  max={question.options.length}
                  step={1}
                  aria-invalid={invalidMin || undefined}
                  aria-describedby={invalidMin
                    ? `${fieldId}-limits-error`
                    : undefined}
                  value={displayLimit(question.minSelections)}
                  oninput={(event: LimitInputEvent) => {
                    question.minSelections = event.currentTarget.valueAsNumber;
                  }}
                />
                <NumberField
                  label={m.project_survey_limit_max()}
                  class="
                    min-h-11 w-full min-w-0 text-base
                    aria-invalid:border-red-darkest
                  "
                  placeholder={m.project_survey_no_limit()}
                  min={displayLimit(question.minSelections) ?? 1}
                  max={question.options.length}
                  step={1}
                  aria-invalid={invalidMax || undefined}
                  aria-describedby={`${fieldId}-max-hint${invalidMax ? ` ${fieldId}-limits-error` : ""}`}
                  value={displayLimit(question.maxSelections)}
                  oninput={(event: LimitInputEvent) => {
                    question.maxSelections = readMaximum(event.currentTarget);
                  }}
                />
              </div>
              <p class="mt-1 text-sm text-ink-light" id={`${fieldId}-max-hint`}>
                {m.project_survey_max_hint()}
              </p>
              {#if invalidMin || invalidMax}
                {@render fieldError(
                  `${fieldId}-limits-error`,
                  m.project_survey_limits_invalid(),
                )}
              {/if}
            </fieldset>
          {/if}
          <ProjectSurveyPrivacyField
            {dir}
            disabled={pending ||
              readOnly ||
              confirmed?.isPublicAggregateSuppressionEnabled === true}
            bind:enabled={question.isPublicAggregateSuppressionEnabled}
          />
          {#if question.geography}
            <SurveyGeographyEditor
              {dir}
              disabled={pending || readOnly}
              geography={question.geography}
              invalid={!!errors?.geography || !!errors?.options}
              onapply={(configuration: SurveyGeography) => {
                question.geography = configuration;
                question.options = [];
              }}
            />
          {:else}
            <FieldLabel
              text={m.project_survey_answer_options()}
              size="base"
              required
            />
            {#each question.options as option, oi (option.id)}
              {@const confirmedOption = original?.optionsById.get(option.id)}
              {@const optionName = m.project_survey_option({
                number: formatExactAmount(oi + 1),
              })}
              {@const optionId = `${fieldId}-${option.id}`}
              {@const clearWarningId =
                confirmedOption?.allowsText && !option.allowsText
                  ? `${optionId}-clear-warning`
                  : undefined}
              {@const optionError = surveyTextError({
                field: "label",
                issue: attemptedFields?.has(option)
                  ? errors?.options?.items?.[oi]?.properties?.label?.errors[0]
                  : undefined,
              })}
              <div class="flex items-center gap-1">
                <div
                  class="
                    relative min-w-0 flex-1
                    [&_label]:sr-only
                  "
                >
                  <Field
                    label={optionName}
                    placeholder={optionName}
                    bind:value={
                      () => option.label,
                      (label: string) => {
                        option.label = label;
                        if (label.trim() === confirmedOption?.label.trim())
                          delete option.textChangeIsSemantic;
                      }
                    }
                    inputProps={{
                      id: optionId,
                      "aria-invalid": optionError ? true : undefined,
                      "aria-describedby": optionError
                        ? `${optionId}-error`
                        : undefined,
                      class: "ps-11 pe-12",
                      maxlength: MAX_LENGTH_SURVEY_OPTION,
                      onpaste: (event: ClipboardEvent) => {
                        if (!canFillOption({ question, option })) return;
                        const text = event.clipboardData?.getData("text/plain");
                        if (!text || !/[\r\n]/.test(text.trim())) return;
                        event.preventDefault();
                        pasteText = text;
                        pasteTarget = question;
                      },
                      required: true,
                    }}
                  />
                  <span
                    aria-hidden="true"
                    class={[
                      `
                        pointer-events-none absolute inset-s-4 top-1/2 size-5
                        -translate-y-1/2 border border-sky-base
                      `,
                      question.multiple ? `rounded-sm` : `rounded-full`,
                    ]}
                  ></span>
                  {#if question.options.length > 2}
                    <Button
                      variant="quiet"
                      size="icon"
                      class="absolute inset-e-1 top-1/2 -translate-y-1/2"
                      aria-label={m.project_survey_remove_option({
                        number: formatExactAmount(oi + 1),
                      })}
                      onclick={() => {
                        removeItem({
                          items: question.options,
                          index: oi,
                          questionId: question.id,
                        });
                      }}
                      ><span
                        class="icon-[lucide--trash-2] size-4"
                        aria-hidden="true"
                      ></span></Button
                    >
                  {/if}
                </div>
                {#if scope === "activity"}
                  {@render orderControls(
                    optionName,
                    oi,
                    question.options.length,
                    (offset) => {
                      move({
                        items: question.options,
                        index: oi,
                        offset,
                        fieldId: `${question.id}-${option.id}`,
                      });
                    },
                  )}
                {/if}
              </div>
              {#if optionError}
                {@render fieldError(`${optionId}-error`, optionError)}
              {/if}
              <div class="-mt-2 min-w-0 ps-4 text-sm wrap-anywhere">
                <CheckboxField
                  label={m.survey_allow_option_text()}
                  aria-label={`${m.survey_allow_option_text()} · ${optionName}`}
                  aria-describedby={clearWarningId}
                  disabled={pending}
                  bind:checked={
                    () => option.allowsText ?? false,
                    (checked: boolean) => {
                      // Dirty tracking distinguishes an omitted flag from false.
                      if (!checked && confirmedOption?.allowsText === undefined)
                        delete option.allowsText;
                      else option.allowsText = checked;
                    }
                  }
                />
                {#if clearWarningId}
                  <p
                    id={clearWarningId}
                    role="status"
                    class="ps-7 text-red-darkest"
                  >
                    {m.survey_option_text_clear_warning()}
                  </p>
                {/if}
              </div>
              {#if confirmedOption && option.label.trim() !== confirmedOption.label.trim()}
                <SurveyMeaningChangeField
                  label={m.survey_invalidate_option()}
                  hint={m.survey_invalidate_option_hint()}
                  disabled={pending}
                  bind:textChangeIsSemantic={option.textChangeIsSemantic}
                />
              {/if}
            {/each}
            <div class="flex flex-wrap gap-2">
              <Button
                variant="neutral"
                size="control"
                onclick={() => {
                  addOption(question);
                }}
              >
                <Icon name="plus" size={16} />{m.project_survey_add_option()}
              </Button>
              <Button
                variant="neutral"
                size="control"
                onclick={() => {
                  addOther(question);
                }}
              >
                <Icon name="plus" size={16} />{m.survey_add_other()}
              </Button>
              <Button
                variant="neutral"
                size="control"
                aria-haspopup="dialog"
                onclick={() => {
                  pasteTarget = question;
                }}
              >
                {m.survey_paste_options()}
              </Button>
            </div>
          {/if}
        </fieldset>
      {/each}
      <div class="flex flex-wrap gap-2">
        <Button
          variant="neutral"
          size="control"
          disabled={pending || readOnly}
          onclick={addQuestion}
        >
          <Icon name="plus" size={16} />{m.project_survey_add_question()}
        </Button>
        <Button
          id={`${id}-open-preview`}
          variant="neutral"
          size="control"
          disabled={pending}
          onclick={preview}
        >
          {m.authoring_preview()}
        </Button>
        {#if baseline.editor.survey}
          <Button
            id={`${id}-open-remove`}
            variant="danger"
            size="control"
            disabled={pending || readOnly}
            onclick={() => {
              view = { kind: "remove" };
              saveFailed = false;
              void focusField("remove");
            }}>{m.survey_remove()}</Button
          >
        {/if}
      </div>
    </form>
  {/if}
  {#if view?.kind === "preview"}
    {#if view.page === 0}
      <h3 class="text-lg font-semibold">
        {m.participant_survey_welcome_title()}
      </h3>
      <p class="mt-1 text-ink-light">{m.participant_survey_welcome_intro()}</p>
    {/if}
    <ProjectSurveyProgress
      completed={view.page}
      total={view.survey.questions.length}
    />
    <div class="pt-2">
      <ProjectSurveyPreview
        bind:this={previewForm}
        displays={view.fromEditor ? choices : displays}
        question={view.survey.questions.at(view.page)}
        page={view.page}
        {id}
        {dir}
        onadvance={advancePreview}
      />
    </div>
  {:else if view?.kind === "remove"}
    <p id={`${id}-remove`} tabindex="-1" class="mt-4"
      >{scope === "activity"
        ? m.activity_survey_remove_confirm()
        : m.project_survey_remove_confirm()}</p
    >
  {/if}
  <Dialog
    internal
    {dir}
    title={m.survey_paste_options()}
    bind:open={
      () => !!pasteTarget,
      (open) => {
        if (!open) cancelPaste();
      }
    }
    contentProps={{
      onOpenAutoFocus(event: Event) {
        const textarea = document.getElementById(`${id}-paste`);
        if (textarea) {
          event.preventDefault();
          textarea.focus();
        }
      },
    }}
  >
    <Field
      multiline
      label={m.project_survey_answer_options()}
      hint={m.survey_paste_options_hint()}
      error={pasteError}
      textareaProps={{ id: `${id}-paste`, rows: 8 }}
      bind:value={pasteText}
    />
    {#snippet footer()}
      <Button variant="neutral" size="control" onclick={cancelPaste}>
        {m.project_create_cancel()}
      </Button>
      <Button
        variant="solid"
        size="control"
        disabled={pending || readOnly || !!pasteError || !pastedLabels.length}
        onclick={addPastedOptions}
      >
        {m.survey_add_options({ count: pastedLabels.length })}
      </Button>
    {/snippet}
  </Dialog>
  <SurveyImpactDialog
    scope="project"
    impact={review?.impact}
    {pending}
    disabled={saveDisabled}
    error={saveFailed ? m.project_survey_save_error() : undefined}
    oncancel={() => {
      review = undefined;
      saveFailed = false;
    }}
    onconfirm={() => submit("review")}
  />
  {#if saveFailed && !review}
    <p
      id={`${id}-error`}
      tabindex="-1"
      role="alert"
      class="mt-3 text-red-darkest"
    >
      {m.project_survey_save_error()}
    </p>
  {/if}
  {#snippet footer(requestClose)}
    {#if view?.kind === "edit"}
      <Button
        variant="neutral"
        size="control"
        disabled={pending}
        onclick={requestClose}>{m.project_create_cancel()}</Button
      >
      <Button
        type="submit"
        id={`${id}-save`}
        form={`${id}-form`}
        disabled={saveDisabled}
        variant="solid"
        size="control"
        loading={pending}
        >{stagesProjectSurvey
          ? m.project_survey_apply()
          : scope === "activity"
            ? m.authoring_done()
            : baseline?.editor.survey
              ? m.project_survey_save()
              : m.project_survey_create()}</Button
      >
    {:else if view?.kind === "preview"}
      {@const current = view}
      <ProjectSurveyNavigation
        backDisabled={current.page === 0}
        disabled={!previewForm?.canAdvance()}
        form={`${id}-preview-form`}
        nextLabel={current.page + 1 === current.survey.questions.length
          ? m.project_survey_finish_preview()
          : m.authoring_next()}
        onprevious={() => {
          goToPage(current.page - 1);
        }}
      />
    {:else if view?.kind === "remove"}
      <Button variant="neutral" size="control" disabled={pending} onclick={back}
        >{m.project_survey_back()}</Button
      >
      <Button
        variant="danger"
        size="control"
        loading={pending}
        onclick={() => submit("remove")}
        disabled={saveDisabled}
        >{stagesProjectSurvey
          ? m.project_survey_apply()
          : m.survey_remove()}</Button
      >
    {/if}
  {/snippet}
</EditorDialog>
